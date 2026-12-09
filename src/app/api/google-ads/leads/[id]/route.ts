import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { executeStatement, queryOne } from '@/lib/db';
import { canAccessDealer, requireAuth } from '@/lib/security/auth';
import {
  ApiError,
  handleApiError,
  parsePositiveInt,
  sanitizeText,
} from '@/lib/security/validation';
import type { LeadStatus } from '@/types/ads';

const VALID_LEAD_STATUSES: LeadStatus[] = [
  'New',
  'Contacted',
  'Qualified',
  'Converted',
  'Lost',
];

/**
 * GET /api/google-ads/leads/[id]
 * Retrieves full lead record details including click attribution & custom form answers.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth();
    const { id } = await context.params;
    const leadId = parsePositiveInt(id, 'leadId');

    const row = await queryOne<RowDataPacket>(
      `SELECT
         l.*,
         d.dealer_name,
         ga.account_name,
         COALESCE(l.campaign_name, c.campaign_name) AS resolved_campaign_name
       FROM google_ads_leads l
       INNER JOIN dealers d ON d.id = l.dealer_id
       LEFT JOIN google_ads_accounts ga ON ga.id = l.account_id
       LEFT JOIN google_ads_campaigns c
         ON c.account_id = l.account_id AND c.campaign_id = l.campaign_id
       WHERE l.id = ?
       LIMIT 1`,
      [leadId]
    );

    if (!row) {
      throw new ApiError(404, 'LEAD_NOT_FOUND', 'Lead record was not found.');
    }

    if (!canAccessDealer(user, Number(row.dealer_id))) {
      throw new ApiError(
        403,
        'FORBIDDEN_DEALER',
        'You do not have permission to view this dealership lead.'
      );
    }

    let customFields: Record<string, string> | null = null;
    if (row.raw_custom_fields) {
      try {
        customFields =
          typeof row.raw_custom_fields === 'string'
            ? (JSON.parse(row.raw_custom_fields) as Record<string, string>)
            : (row.raw_custom_fields as Record<string, string>);
      } catch {
        customFields = null;
      }
    }

    return NextResponse.json({
      success: true,
      lead: {
        id: Number(row.id),
        accountId: row.account_id ? Number(row.account_id) : null,
        accountName: row.account_name ? String(row.account_name) : null,
        dealerId: Number(row.dealer_id),
        dealerName: String(row.dealer_name),
        campaignId: row.campaign_id ? String(row.campaign_id) : null,
        campaignName: row.resolved_campaign_name
          ? String(row.resolved_campaign_name)
          : null,
        externalLeadId: row.external_lead_id
          ? String(row.external_lead_id)
          : null,
        leadFormId: row.lead_form_id ? String(row.lead_form_id) : null,
        leadFormName: row.lead_form_name ? String(row.lead_form_name) : null,
        customerName: row.customer_name ? String(row.customer_name) : null,
        phone: row.phone ? String(row.phone) : null,
        email: row.email ? String(row.email) : null,
        vehicle: row.vehicle ? String(row.vehicle) : null,
        gclid: row.gclid ? String(row.gclid) : null,
        gbraid: row.gbraid ? String(row.gbraid) : null,
        wbraid: row.wbraid ? String(row.wbraid) : null,
        campaignSource: row.campaign_source
          ? String(row.campaign_source)
          : null,
        landingPage: row.landing_page ? String(row.landing_page) : null,
        leadSource: String(row.lead_source),
        leadStatus: String(row.lead_status),
        consentGranted: Boolean(row.consent_granted),
        adTrackingConsent: Boolean(row.ad_tracking_consent),
        notes: row.notes ? String(row.notes) : null,
        customFields,
        submittedAt: String(row.submitted_at),
        createdAt: String(row.created_at),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * PATCH /api/google-ads/leads/[id]
 * Updates lead status (New, Contacted, Qualified, Converted, Lost), vehicle, or notes.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth({
      roles: ['super_admin', 'dealer_admin', 'analyst'],
    });
    const { id } = await context.params;
    const leadId = parsePositiveInt(id, 'leadId');

    const existing = await queryOne<RowDataPacket>(
      `SELECT id, dealer_id FROM google_ads_leads WHERE id = ? LIMIT 1`,
      [leadId]
    );

    if (!existing) {
      throw new ApiError(404, 'LEAD_NOT_FOUND', 'Lead record was not found.');
    }

    if (!canAccessDealer(user, Number(existing.dealer_id))) {
      throw new ApiError(
        403,
        'FORBIDDEN_DEALER',
        'You do not have permission to update this dealership lead.'
      );
    }

    const body = (await request.json()) as {
      leadStatus?: LeadStatus;
      vehicle?: string | null;
      notes?: string | null;
    };

    const updates: string[] = [];
    const params: unknown[] = [];

    if (body.leadStatus !== undefined) {
      if (!VALID_LEAD_STATUSES.includes(body.leadStatus)) {
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          `Invalid leadStatus. Allowed values: ${VALID_LEAD_STATUSES.join(', ')}.`
        );
      }
      updates.push('lead_status = ?');
      params.push(body.leadStatus);
    }

    if (body.vehicle !== undefined) {
      updates.push('vehicle = ?');
      params.push(sanitizeText(body.vehicle, 191));
    }

    if (body.notes !== undefined) {
      updates.push('notes = ?');
      params.push(sanitizeText(body.notes, 2000));
    }

    if (updates.length === 0) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Provide at least one field to update (leadStatus, vehicle, or notes).'
      );
    }

    params.push(leadId);
    await executeStatement(
      `UPDATE google_ads_leads SET ${updates.join(', ')} WHERE id = ?`,
      params
    );

    return NextResponse.json({
      success: true,
      leadId,
      message: 'Lead updated successfully.',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
