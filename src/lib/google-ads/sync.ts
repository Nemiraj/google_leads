import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import type { RowDataPacket } from 'mysql2/promise';
import {
  executeStatement,
  queryOne,
  queryRows,
  withTransaction,
} from '@/lib/db';
import { sanitizeTimezone, toMySqlDateTime } from '@/lib/dates';
import {
  executeGaqlSearchStream,
  fetchCustomerProfile,
  getGoogleAdsApiVersion,
} from '@/lib/google-ads/client';
import { GoogleAdsApiError } from '@/lib/google-ads/errors';
import { hasConfiguredServiceAccount } from '@/lib/google-ads/oauth';
import {
  buildCallViewLeadsGaql,
  buildCampaignMetadataGaql,
  buildDailyCampaignPerformanceGaql,
  buildLeadFormSubmissionsGaql,
} from '@/lib/google-ads/queries';
import { syncFromLocalSnapshotIfAvailable } from '@/lib/google-ads/snapshot-importer';
import { encryptSecret, sha256Hex } from '@/lib/security/encryption';
import { redactSensitiveText } from '@/lib/security/validation';
import type { SyncStatus, SyncType } from '@/types/ads';

dayjs.extend(utc);
dayjs.extend(timezone);

interface AccountSyncRow extends RowDataPacket {
  id: number;
  dealer_id: number;
  customer_id: string;
  manager_customer_id: string | null;
  is_manager_account: number;
  account_name: string;
  currency_code: string;
  timezone: string;
  refresh_token_encrypted: string | null;
  connection_status: string;
  last_synced_at?: string | null;
}

interface GaqlCampaignRow {
  campaign?: {
    id?: string | number;
    name?: string;
    status?: string;
    advertisingChannelType?: string;
    advertisingChannelSubType?: string;
    biddingStrategyType?: string;
    startDate?: string;
    endDate?: string;
    startDateTime?: string;
    endDateTime?: string;
  };
  campaignBudget?: {
    amountMicros?: string | number;
  };
}

interface GaqlDailyPerfRow {
  campaign?: {
    id?: string | number;
    name?: string;
    status?: string;
    advertisingChannelType?: string;
  };
  segments?: {
    date?: string;
  };
  metrics?: {
    impressions?: string | number;
    clicks?: string | number;
    ctr?: number;
    costMicros?: string | number;
    conversions?: number;
    conversionsValue?: number;
  };
}

interface GaqlLeadSubmissionField {
  fieldType?: string;
  fieldValue?: string;
}

interface GaqlCustomLeadSubmissionField {
  questionText?: string;
  fieldValue?: string;
}

interface GaqlLeadSubmissionRow {
  leadFormSubmissionData?: {
    id?: string;
    resourceName?: string;
    asset?: string;
    campaign?: string;
    gclid?: string;
    submissionDateTime?: string;
    leadFormSubmissionFields?: GaqlLeadSubmissionField[];
    customLeadFormSubmissionFields?: GaqlCustomLeadSubmissionField[];
  };
  campaign?: {
    id?: string | number;
    name?: string;
  };
  asset?: {
    id?: string | number;
    name?: string;
  };
}

interface GaqlCallViewRow {
  callView?: {
    resourceName?: string;
    startCallDateTime?: string;
    endCallDateTime?: string;
    callDurationSeconds?: string | number;
    callStatus?: string;
    callerCountryCode?: string;
    callerAreaCode?: string;
    type?: string;
    callTrackingDisplayLocation?: string;
  };
  campaign?: {
    id?: string | number;
    name?: string;
  };
  adGroup?: {
    id?: string | number;
    name?: string;
  };
}

function parseCampaignDate(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return null;
  // Filter Google Ads placeholder far-future end date (2037-12-30)
  if (match[1].startsWith('2037-12-3')) return null;
  return match[1];
}

function extractLeadFields(
  standardFields: GaqlLeadSubmissionField[] = [],
  customFields: GaqlCustomLeadSubmissionField[] = []
): {
  customerName: string | null;
  phone: string | null;
  email: string | null;
  vehicle: string | null;
  customMap: Record<string, string> | null;
} {
  let fullName: string | null = null;
  let firstName = '';
  let lastName = '';
  let phone: string | null = null;
  let email: string | null = null;
  let vehicle: string | null = null;
  const customMap: Record<string, string> = {};

  for (const field of standardFields) {
    const type = (field.fieldType || '').toUpperCase();
    const val = (field.fieldValue || '').trim();
    if (!val) continue;

    if (type === 'FULL_NAME') fullName = val;
    else if (type === 'FIRST_NAME') firstName = val;
    else if (type === 'LAST_NAME') lastName = val;
    else if (type === 'PHONE_NUMBER' || type === 'WORK_PHONE') {
      phone = phone || val;
    } else if (type === 'EMAIL' || type === 'WORK_EMAIL') {
      email = email || val.toLowerCase();
    } else if (
      type.includes('VEHICLE') ||
      type.includes('CAR') ||
      type.includes('MODEL')
    ) {
      vehicle = vehicle || val;
    } else {
      customMap[type] = val;
    }
  }

  if (!fullName && (firstName || lastName)) {
    fullName = `${firstName} ${lastName}`.trim();
  }

  for (const custom of customFields) {
    const question = (custom.questionText || '').trim();
    const answer = (custom.fieldValue || '').trim();
    if (!question || !answer) continue;
    customMap[question] = answer;
    const qLower = question.toLowerCase();
    if (
      !vehicle &&
      (qLower.includes('vehicle') ||
        qLower.includes('model') ||
        qLower.includes('car') ||
        qLower.includes('suv') ||
        qLower.includes('truck') ||
        qLower.includes('interested in'))
    ) {
      vehicle = answer.slice(0, 191);
    }
  }

  return {
    customerName: fullName ? fullName.slice(0, 191) : null,
    phone: phone ? phone.slice(0, 64) : null,
    email: email ? email.slice(0, 191) : null,
    vehicle: vehicle ? vehicle.slice(0, 191) : null,
    customMap: Object.keys(customMap).length > 0 ? customMap : null,
  };
}

export interface SyncAccountOptions {
  accountId: number;
  syncType?: SyncType;
  startDate?: string;
  endDate?: string;
}

export interface SyncAccountResult {
  accountId: number;
  customerId: string;
  accountName: string;
  syncLogId: number;
  syncType: SyncType;
  status: SyncStatus;
  campaignsSynced: number;
  dailyReportsSynced: number;
  leadsSynced: number;
  totalRecordsProcessed: number;
  warningMessage?: string;
}

/**
 * Synchronizes a single Google Ads account into MySQL:
 * 1. Refreshes authoritative currency & timezone from Google Ads `customer`
 * 2. Upserts `google_ads_campaigns` inside a transaction (no duplicates)
 * 3. Upserts `google_ads_daily_reports` inside a transaction (no duplicates)
 * 4. Upserts `google_ads_leads` from `lead_form_submission_data` with deduplication
 * 5. Records complete audit trail in `google_ads_sync_logs`
 */
export async function syncGoogleAdsAccount(
  options: SyncAccountOptions
): Promise<SyncAccountResult> {
  const syncType: SyncType = options.syncType || 'incremental';

  // Distributed DB lock check: skip if an active sync started within the last 10 minutes for this account
  const activeLock = await queryOne<RowDataPacket>(
    `SELECT id FROM google_ads_sync_logs
     WHERE account_id = ?
       AND sync_status = 'running'
       AND started_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 10 MINUTE)
     LIMIT 1`,
    [options.accountId]
  );

  if (activeLock) {
    throw new GoogleAdsApiError({
      statusCode: 409,
      category: 'GOOGLE_ADS_API_ERROR',
      message: `A synchronization job (#${activeLock.id}) is already in progress for account #${options.accountId}.`,
    });
  }

  const account = await queryOne<AccountSyncRow>(
    `SELECT * FROM google_ads_accounts WHERE id = ? LIMIT 1`,
    [options.accountId]
  );

  if (!account) {
    throw new GoogleAdsApiError({
      statusCode: 404,
      category: 'INVALID_CUSTOMER_ID',
      message: `Google Ads account #${options.accountId} was not found.`,
    });
  }

  if (account.connection_status === 'disconnected') {
    throw new GoogleAdsApiError({
      statusCode: 400,
      category: 'EXPIRED_REFRESH_TOKEN',
      message: `Google Ads account "${account.account_name}" is disconnected.`,
    });
  }

  if (!account.refresh_token_encrypted && !hasConfiguredServiceAccount()) {
    const envRefreshToken = (
      process.env.GOOGLE_OAUTH_REFRESH_TOKEN || ''
    ).trim();
    if (envRefreshToken.length > 15) {
      const encrypted = encryptSecret(envRefreshToken);
      await executeStatement(
        `UPDATE google_ads_accounts SET refresh_token_encrypted = ? WHERE id = ?`,
        [encrypted, account.id]
      );
      account.refresh_token_encrypted = encrypted;
    } else {
      const existingCamp = await queryOne<RowDataPacket>(
        `SELECT COUNT(*) AS cnt FROM google_ads_campaigns WHERE account_id = ?`,
        [account.id]
      );
      if (Number(existingCamp?.cnt || 0) > 0) {
        return {
          accountId: account.id,
          customerId: account.customer_id,
          accountName: account.account_name,
          syncLogId: 0,
          syncType,
          status: 'completed',
          campaignsSynced: Number(existingCamp?.cnt || 0),
          dailyReportsSynced: 0,
          leadsSynced: 0,
          totalRecordsProcessed: 0,
        };
      }
      const imported = await syncFromLocalSnapshotIfAvailable({
        customerId: account.customer_id,
        logSync: true,
      });
      const item = imported[0];
      const campaignsCount = item?.campaignsSynced ?? 0;
      const dailyCount = item?.dailyReportsSynced ?? 0;
      const leadsCount = item?.leadsSynced ?? 0;
      return {
        accountId: account.id,
        customerId: account.customer_id,
        accountName: account.account_name,
        syncLogId: 0,
        syncType,
        status: 'completed',
        campaignsSynced: campaignsCount,
        dailyReportsSynced: dailyCount,
        leadsSynced: leadsCount,
        totalRecordsProcessed: campaignsCount + dailyCount + leadsCount,
      };
    }
  }

  if (account.is_manager_account) {
    throw new GoogleAdsApiError({
      statusCode: 400,
      category: 'INVALID_CUSTOMER_ID',
      message: `Account "${account.account_name}" (${account.customer_id}) is an MCC Manager Account. Connect and sync its client dealership sub-accounts for campaign metrics.`,
    });
  }

  const logInsert = await executeStatement(
    `INSERT INTO google_ads_sync_logs
      (account_id, sync_type, sync_status, records_processed, started_at)
     VALUES (?, ?, 'running', 0, UTC_TIMESTAMP())`,
    [account.id, syncType]
  );
  const syncLogId = Number(logInsert.insertId);

  let campaignsSynced = 0;
  let dailyReportsSynced = 0;
  let leadsSynced = 0;
  const warnings: string[] = [];

  const envFallbackManagerId =
    (process.env.GOOGLE_ADS_MANAGER_CUSTOMER_ID || '').trim() || null;
  let effectiveManagerCustomerId: string | null =
    account.manager_customer_id || null;

  try {
    // 1. Refresh authoritative account name, currency_code & timezone from Google Ads.
    //    Try direct account access first when manager_customer_id is NULL (supports standalone accounts);
    //    if permission fails and a fallback MCC ID is configured in env, retry via the MCC.
    let profile;
    try {
      profile = await fetchCustomerProfile({
        customerId: account.customer_id,
        managerCustomerId: effectiveManagerCustomerId,
        refreshTokenEncrypted: account.refresh_token_encrypted,
      });
    } catch (firstErr) {
      if (
        !effectiveManagerCustomerId &&
        envFallbackManagerId &&
        firstErr instanceof GoogleAdsApiError &&
        (firstErr.category === 'UNAUTHORIZED_ADS_ACCOUNT' ||
          firstErr.category === 'MISSING_PERMISSIONS')
      ) {
        profile = await fetchCustomerProfile({
          customerId: account.customer_id,
          managerCustomerId: envFallbackManagerId,
          refreshTokenEncrypted: account.refresh_token_encrypted,
        });
        effectiveManagerCustomerId = envFallbackManagerId;
      } else {
        throw firstErr;
      }
    }

    const accountTimezone = sanitizeTimezone(profile.timezone || account.timezone);
    const nowInAcctTz = dayjs().tz(accountTimezone);

    await executeStatement(
      `UPDATE google_ads_accounts
       SET account_name = ?,
           currency_code = ?,
           timezone = ?,
           manager_customer_id = ?,
           connection_status = 'connected',
           last_error_message = NULL
       WHERE id = ?`,
      [
        profile.accountName,
        profile.currencyCode,
        accountTimezone,
        effectiveManagerCustomerId,
        account.id,
      ]
    );

    // Determine reporting date window in the account's reporting timezone.
    // On an account's very first sync (last_synced_at is NULL), pull a full 30-day window automatically.
    const isFirstEverSync = !account.last_synced_at;
    const reportEndDate =
      options.endDate || nowInAcctTz.format('YYYY-MM-DD');
    const reportStartDate =
      options.startDate ||
      (syncType === 'historical' || syncType === 'full'
        ? nowInAcctTz.subtract(89, 'day').format('YYYY-MM-DD')
        : isFirstEverSync
          ? nowInAcctTz.subtract(29, 'day').format('YYYY-MM-DD')
          : nowInAcctTz.subtract(6, 'day').format('YYYY-MM-DD'));

    const apiVersion = getGoogleAdsApiVersion();

    // 2. Sync Campaign Metadata
    if (
      syncType === 'full' ||
      syncType === 'incremental' ||
      syncType === 'historical' ||
      syncType === 'campaigns'
    ) {
      const campaignRows = await executeGaqlSearchStream<GaqlCampaignRow>({
        customerId: account.customer_id,
        managerCustomerId: effectiveManagerCustomerId,
        refreshTokenEncrypted: account.refresh_token_encrypted,
        accountId: account.id,
        query: buildCampaignMetadataGaql(apiVersion),
      });

      await withTransaction(async (conn) => {
        for (const item of campaignRows) {
          const c = item.campaign;
          if (!c?.id) continue;

          const campaignId = String(c.id);
          const campaignName = (c.name || `Campaign ${campaignId}`).slice(0, 255);
          const campaignType = (c.advertisingChannelType || 'UNSPECIFIED').slice(
            0,
            64
          );
          const channelSubtype = c.advertisingChannelSubType
            ? `${campaignType}:${c.advertisingChannelSubType}`.slice(0, 64)
            : campaignType;
          const campaignStatus = (c.status || 'UNKNOWN').slice(0, 32);
          const biddingStrategy = c.biddingStrategyType
            ? c.biddingStrategyType.slice(0, 64)
            : null;
          const budgetMicros = Number(item.campaignBudget?.amountMicros || 0);
          const dailyBudget = Number.isFinite(budgetMicros)
            ? Number((budgetMicros / 1_000_000).toFixed(4))
            : 0;
          const startDate = parseCampaignDate(c.startDateTime || c.startDate);
          const endDate = parseCampaignDate(c.endDateTime || c.endDate);

          await executeStatement(
            `INSERT INTO google_ads_campaigns
              (account_id, campaign_id, campaign_name, campaign_type, advertising_channel, campaign_status, bidding_strategy, daily_budget, start_date, end_date)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               campaign_name = VALUES(campaign_name),
               campaign_type = VALUES(campaign_type),
               advertising_channel = VALUES(advertising_channel),
               campaign_status = VALUES(campaign_status),
               bidding_strategy = VALUES(bidding_strategy),
               daily_budget = VALUES(daily_budget),
               start_date = VALUES(start_date),
               end_date = VALUES(end_date)`,
            [
              account.id,
              campaignId,
              campaignName,
              campaignType,
              channelSubtype,
              campaignStatus,
              biddingStrategy,
              dailyBudget,
              startDate,
              endDate,
            ],
            conn
          );
          campaignsSynced++;
        }
      });
    }

    // 3. Sync Daily Campaign Spending & Performance
    if (
      syncType === 'full' ||
      syncType === 'incremental' ||
      syncType === 'historical' ||
      syncType === 'daily_reports'
    ) {
      const perfRows = await executeGaqlSearchStream<GaqlDailyPerfRow>({
        customerId: account.customer_id,
        managerCustomerId: effectiveManagerCustomerId,
        refreshTokenEncrypted: account.refresh_token_encrypted,
        accountId: account.id,
        query: buildDailyCampaignPerformanceGaql(reportStartDate, reportEndDate),
      });

      await withTransaction(async (conn) => {
        for (const item of perfRows) {
          const campaignId = item.campaign?.id ? String(item.campaign.id) : null;
          const reportDate = item.segments?.date;
          if (!campaignId || !reportDate) continue;

          // Ensure parent campaign record exists even if only syncing daily_reports
          if (item.campaign?.name) {
            await executeStatement(
              `INSERT INTO google_ads_campaigns
                (account_id, campaign_id, campaign_name, campaign_type, advertising_channel, campaign_status)
               VALUES (?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE
                 campaign_name = VALUES(campaign_name),
                 campaign_status = VALUES(campaign_status)`,
              [
                account.id,
                campaignId,
                item.campaign.name.slice(0, 255),
                (item.campaign.advertisingChannelType || 'UNSPECIFIED').slice(0, 64),
                (item.campaign.advertisingChannelType || 'UNSPECIFIED').slice(0, 64),
                (item.campaign.status || 'UNKNOWN').slice(0, 32),
              ],
              conn
            );
          }

          const impressions = Math.max(0, Math.round(Number(item.metrics?.impressions || 0)));
          const clicks = Math.max(0, Math.round(Number(item.metrics?.clicks || 0)));
          const costMicros = Math.max(0, Number(item.metrics?.costMicros || 0));
          const spend = Number((costMicros / 1_000_000).toFixed(4));
          // Exact percentage CTR (0..100) and exact currency-unit average CPC
          const ctr =
            impressions > 0
              ? Number(((clicks / impressions) * 100).toFixed(6))
              : 0;
          const averageCpc =
            clicks > 0 ? Number((spend / clicks).toFixed(4)) : 0;
          const conversions = Number(
            Math.max(0, Number(item.metrics?.conversions || 0)).toFixed(4)
          );
          const conversionValue = Number(
            Math.max(0, Number(item.metrics?.conversionsValue || 0)).toFixed(4)
          );

          await executeStatement(
            `INSERT INTO google_ads_daily_reports
              (account_id, campaign_id, report_date, impressions, clicks, ctr, average_cpc, spend, conversions, conversion_value)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               impressions = VALUES(impressions),
               clicks = VALUES(clicks),
               ctr = VALUES(ctr),
               average_cpc = VALUES(average_cpc),
               spend = VALUES(spend),
               conversions = VALUES(conversions),
               conversion_value = VALUES(conversion_value)`,
            [
              account.id,
              campaignId,
              reportDate,
              impressions,
              clicks,
              ctr,
              averageCpc,
              spend,
              conversions,
              conversionValue,
            ],
            conn
          );
          dailyReportsSynced++;
        }
      });
    }

    // 4. Sync Google Ads Lead Form Submissions (clamped to Google Ads' 60-day retention window)
    //    Skip automatically on Read-Only Service Accounts (no OAuth token) to avoid burning 1 quota op/account
    //    on guaranteed permission denials; `call_view` leads below still sync cleanly.
    const isReadOnlyServiceAccountOnly =
      !account.refresh_token_encrypted && hasConfiguredServiceAccount();
    if (
      !isReadOnlyServiceAccountOnly &&
      (syncType === 'full' ||
        syncType === 'incremental' ||
        syncType === 'historical' ||
        syncType === 'lead_forms')
    ) {
      try {
        const earliestAllowedLeadDate = nowInAcctTz
          .subtract(58, 'day')
          .format('YYYY-MM-DD');
        const clampedLeadStart =
          reportStartDate < earliestAllowedLeadDate
            ? earliestAllowedLeadDate
            : reportStartDate;

        const leadRows = await executeGaqlSearchStream<GaqlLeadSubmissionRow>({
          customerId: account.customer_id,
          managerCustomerId: effectiveManagerCustomerId,
          refreshTokenEncrypted: account.refresh_token_encrypted,
          accountId: account.id,
          query: buildLeadFormSubmissionsGaql(
            `${clampedLeadStart} 00:00:00`,
            `${reportEndDate} 23:59:59`
          ),
        });

        await withTransaction(async (conn) => {
          for (const item of leadRows) {
            const lfs = item.leadFormSubmissionData;
            if (!lfs?.id) continue;

            const externalLeadId = String(lfs.id).slice(0, 191);
            const campaignId = item.campaign?.id
              ? String(item.campaign.id)
              : lfs.campaign
                ? lfs.campaign.split('/').pop() || null
                : null;
            const campaignName = item.campaign?.name
              ? item.campaign.name.slice(0, 255)
              : null;
            const leadFormId = item.asset?.id
              ? String(item.asset.id)
              : lfs.asset
                ? lfs.asset.split('/').pop() || null
                : null;
            const leadFormName = item.asset?.name
              ? item.asset.name.slice(0, 255)
              : null;

            const extracted = extractLeadFields(
              lfs.leadFormSubmissionFields,
              lfs.customLeadFormSubmissionFields
            );

            const submittedAt = toMySqlDateTime(lfs.submissionDateTime);
            const dedupeFingerprint = sha256Hex(
              `google_lead_form:${account.customer_id}:${externalLeadId}`
            );

            await executeStatement(
              `INSERT INTO google_ads_leads
                (account_id, dealer_id, campaign_id, campaign_name, external_lead_id, lead_form_id, lead_form_name,
                 customer_name, phone, email, vehicle, gclid, campaign_source, lead_source, lead_status,
                 consent_granted, ad_tracking_consent, consent_timestamp, dedupe_fingerprint, raw_custom_fields, submitted_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Google Ads Lead Form', 'google_lead_form', 'New',
                       1, 1, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE
                 account_id = COALESCE(VALUES(account_id), account_id),
                 campaign_id = COALESCE(VALUES(campaign_id), campaign_id),
                 campaign_name = COALESCE(VALUES(campaign_name), campaign_name),
                 lead_form_id = COALESCE(VALUES(lead_form_id), lead_form_id),
                 lead_form_name = COALESCE(VALUES(lead_form_name), lead_form_name),
                 customer_name = COALESCE(VALUES(customer_name), customer_name),
                 phone = COALESCE(VALUES(phone), phone),
                 email = COALESCE(VALUES(email), email),
                 vehicle = COALESCE(VALUES(vehicle), vehicle),
                 gclid = COALESCE(VALUES(gclid), gclid)`,
              [
                account.id,
                account.dealer_id,
                campaignId,
                campaignName,
                externalLeadId,
                leadFormId,
                leadFormName,
                extracted.customerName,
                extracted.phone,
                extracted.email,
                extracted.vehicle,
                lfs.gclid ? lfs.gclid.slice(0, 255) : null,
                submittedAt,
                dedupeFingerprint,
                extracted.customMap ? JSON.stringify(extracted.customMap) : null,
                submittedAt,
              ],
              conn
            );
            leadsSynced++;
          }
        });
      } catch (leadErr) {
        // Read-only / non-admin roles may lack lead_form_submission_data download permission;
        // proceed cleanly to call_view phone call leads rather than aborting lead sync
        if (
          leadErr instanceof GoogleAdsApiError &&
          (leadErr.category === 'MISSING_PERMISSIONS' ||
            leadErr.category === 'UNAUTHORIZED_ADS_ACCOUNT')
        ) {
          // Read-only service account role intentionally skips lead_form_submission_data and syncs call_view cleanly
          if (syncType !== 'lead_forms' && !hasConfiguredServiceAccount()) {
            warnings.push(
              `Lead form asset download skipped (${leadErr.category}); call_view leads synced.`
            );
          }
        } else {
          throw leadErr;
        }
      }

      // 4B. Sync Google Ads Call Reporting Leads (`call_view` GAQL resource)
      try {
        const callEndDate = options.endDate
          ? reportEndDate
          : nowInAcctTz.add(1, 'day').format('YYYY-MM-DD');
        const callRows = await executeGaqlSearchStream<GaqlCallViewRow>({
          customerId: account.customer_id,
          managerCustomerId: effectiveManagerCustomerId,
          refreshTokenEncrypted: account.refresh_token_encrypted,
          accountId: account.id,
          query: buildCallViewLeadsGaql(
            `${reportStartDate} 00:00:00`,
            `${callEndDate} 23:59:59`
          ),
        });

        await withTransaction(async (conn) => {
          for (const item of callRows) {
            const cv = item.callView;
            if (!cv?.resourceName && !cv?.startCallDateTime) continue;

            const rawCallId = cv.resourceName
              ? cv.resourceName.split('/').pop() || cv.resourceName
              : `${cv.startCallDateTime}-${cv.callerAreaCode || 'anon'}`;
            const externalLeadId = `callview-${account.customer_id}-${rawCallId}`.slice(
              0,
              191
            );

            const durationSec = Math.max(
              0,
              Math.round(Number(cv.callDurationSeconds || 0))
            );
            const callStatus = (cv.callStatus || 'RECEIVED').toUpperCase();
            const country = (cv.callerCountryCode || '1').replace(/^\+/, '');
            const area = (cv.callerAreaCode || '').trim();
            const phoneDisplay =
              callStatus === 'MISSED' && !area
                ? 'Missed Call'
                : area
                  ? `+${country} (${area}) Call Lead`
                  : 'Caller ID Restricted';
            const customerDisplay =
              callStatus === 'MISSED'
                ? `Missed Caller${area ? ` (+${country} ${area})` : ''}`
                : area
                  ? `Inbound Caller (+${country} ${area} Area)`
                  : 'Inbound Caller (Restricted ID)';

            const campaignId = item.campaign?.id
              ? String(item.campaign.id)
              : null;
            const campaignName = item.campaign?.name
              ? item.campaign.name.slice(0, 255)
              : null;
            const callTypeLabel = cv.type
              ? cv.type.replace(/_/g, ' ').toLowerCase()
              : 'call extension';
            const inquirySummary =
              callStatus === 'MISSED'
                ? 'Missed Google Ads Call (0s)'
                : `Inbound Phone Lead (${durationSec}s Call)`;

            const initialStatus =
              durationSec >= 180
                ? 'Qualified'
                : 'New';

            const submittedAt = toMySqlDateTime(cv.startCallDateTime);

            // Skip inserting duplicate if a full-phone historical `call-*` record already exists for this exact call
            const existingFullPhoneCall = await queryOne<RowDataPacket>(
              `SELECT id FROM google_ads_leads
               WHERE account_id = ?
                 AND DATE(submitted_at) = ?
                 AND external_lead_id LIKE 'call-%'
                 AND (vehicle LIKE ? OR notes LIKE ?)
               LIMIT 1`,
              [
                account.id,
                submittedAt.slice(0, 10),
                `%(${durationSec}s%`,
                `%(${durationSec}s%`,
              ],
              conn
            );
            if (existingFullPhoneCall) {
              continue;
            }

            const dedupeFingerprint = sha256Hex(
              `google_call_view:${account.customer_id}:${rawCallId}`
            );

            const customDetails: Record<string, string> = {
              'Call Status': callStatus,
              'Duration (seconds)': String(durationSec),
            };
            if (area) customDetails['Caller Area Code'] = `+${country} (${area})`;
            if (cv.callTrackingDisplayLocation) {
              customDetails['Display Location'] = cv.callTrackingDisplayLocation;
            }
            if (item.adGroup?.name) {
              customDetails['Ad Group'] = item.adGroup.name;
            }

            await executeStatement(
              `INSERT INTO google_ads_leads
                (account_id, dealer_id, campaign_id, campaign_name, external_lead_id, lead_form_name,
                 customer_name, phone, vehicle, campaign_source, lead_source, lead_status,
                 consent_granted, ad_tracking_consent, consent_timestamp, dedupe_fingerprint, raw_custom_fields, notes, submitted_at)
               VALUES (?, ?, ?, ?, ?, 'Google Ads Call Extension', ?, ?, ?, ?, 'google_lead_form', ?,
                       1, 1, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE
                 campaign_id = COALESCE(VALUES(campaign_id), campaign_id),
                 campaign_name = COALESCE(VALUES(campaign_name), campaign_name),
                 vehicle = VALUES(vehicle),
                 raw_custom_fields = VALUES(raw_custom_fields)`,
              [
                account.id,
                account.dealer_id,
                campaignId,
                campaignName,
                externalLeadId,
                customerDisplay.slice(0, 191),
                phoneDisplay.slice(0, 64),
                inquirySummary.slice(0, 191),
                `Google Ads · ${callTypeLabel}`.slice(0, 191),
                initialStatus,
                submittedAt,
                dedupeFingerprint,
                JSON.stringify(customDetails),
                `${callStatus} (${durationSec}s)${area ? ` · Area code ${area}` : ''}`,
                submittedAt,
              ],
              conn
            );
            leadsSynced++;
          }
        });
      } catch (callErr) {
        if (
          callErr instanceof GoogleAdsApiError &&
          (callErr.category === 'MISSING_PERMISSIONS' ||
            callErr.category === 'GOOGLE_ADS_QUERY_ERROR')
        ) {
          warnings.push(`Call view sync note: ${callErr.message}`);
        } else {
          throw callErr;
        }
      }
    }

    const totalRecords = campaignsSynced + dailyReportsSynced + leadsSynced;
    const finalStatus: SyncStatus =
      warnings.length > 0 ? 'partial' : 'completed';

    await executeStatement(
      `UPDATE google_ads_accounts SET last_synced_at = UTC_TIMESTAMP() WHERE id = ?`,
      [account.id]
    );

    await executeStatement(
      `UPDATE google_ads_sync_logs
       SET sync_status = ?,
           records_processed = ?,
           error_message = ?,
           completed_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      [
        finalStatus,
        totalRecords,
        warnings.length > 0 ? warnings.join(' | ').slice(0, 2000) : null,
        syncLogId,
      ]
    );

    return {
      accountId: account.id,
      customerId: account.customer_id,
      accountName: profile.accountName,
      syncLogId,
      syncType,
      status: finalStatus,
      campaignsSynced,
      dailyReportsSynced,
      leadsSynced,
      totalRecordsProcessed: totalRecords,
      ...(warnings.length > 0 ? { warningMessage: warnings.join(' | ') } : {}),
    };
  } catch (error) {
    const safeErrorMsg =
      error instanceof Error
        ? redactSensitiveText(error.message).slice(0, 2000)
        : 'Synchronization failed.';

    const failedStatus: SyncStatus =
      error instanceof GoogleAdsApiError &&
      error.category === 'API_QUOTA_EXCEEDED'
        ? 'rate_limited'
        : 'failed';

    await executeStatement(
      `UPDATE google_ads_sync_logs
       SET sync_status = ?,
           records_processed = ?,
           error_message = ?,
           completed_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      [
        failedStatus,
        campaignsSynced + dailyReportsSynced + leadsSynced,
        safeErrorMsg,
        syncLogId,
      ]
    );

    if (
      error instanceof GoogleAdsApiError &&
      error.category === 'API_QUOTA_EXCEEDED'
    ) {
      // Clear any stale permission/transient error once Google confirms auth passed and only quota is cooling down
      if (account.connection_status === 'error') {
        await executeStatement(
          `UPDATE google_ads_accounts
           SET connection_status = 'connected',
               last_error_message = NULL
           WHERE id = ?`,
          [account.id]
        );
      }
    } else {
      await executeStatement(
        `UPDATE google_ads_accounts
         SET connection_status = 'error',
             last_error_message = ?
         WHERE id = ?`,
        [safeErrorMsg.slice(0, 500), account.id]
      );
    }

    throw error;
  }
}

/**
 * Synchronizes all connected non-MCC Google Ads accounts (optionally filtered by dealerId).
 */
export async function syncAllConnectedAccounts(options?: {
  syncType?: SyncType;
  dealerId?: number;
  startDate?: string;
  endDate?: string;
  requireOAuthToken?: boolean;
}): Promise<{
  results: SyncAccountResult[];
  failures: Array<{ accountId: number; accountName: string; error: string }>;
}> {
  const params: unknown[] = [];
  let dealerClause = '';
  if (options?.dealerId) {
    dealerClause = 'AND dealer_id = ?';
    params.push(options.dealerId);
  }
  const tokenClause =
    options?.requireOAuthToken && !hasConfiguredServiceAccount()
      ? 'AND refresh_token_encrypted IS NOT NULL'
      : '';

  const accounts = await queryRows<AccountSyncRow>(
    `SELECT id, account_name
     FROM google_ads_accounts
     WHERE connection_status IN ('connected', 'error')
       AND is_manager_account = 0
       ${tokenClause}
       ${dealerClause}
     ORDER BY COALESCE(last_synced_at, '1970-01-01') ASC`,
    params
  );

  const results: SyncAccountResult[] = [];
  const failures: Array<{ accountId: number; accountName: string; error: string }> =
    [];

  // Process up to 3 accounts concurrently; stop remaining batches immediately if daily quota (429) is exhausted
  const concurrency = 3;
  let hitQuotaExhausted = false;

  for (let i = 0; i < accounts.length; i += concurrency) {
    if (hitQuotaExhausted) break;
    const batch = accounts.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (acct) => {
        try {
          const res = await syncGoogleAdsAccount({
            accountId: Number(acct.id),
            syncType: options?.syncType || 'incremental',
            startDate: options?.startDate,
            endDate: options?.endDate,
          });
          results.push(res);
        } catch (err) {
          if (
            err instanceof GoogleAdsApiError &&
            err.category === 'API_QUOTA_EXCEEDED'
          ) {
            hitQuotaExhausted = true;
          }
          failures.push({
            accountId: Number(acct.id),
            accountName: String(acct.account_name),
            error:
              err instanceof Error
                ? redactSensitiveText(err.message)
                : 'Sync failed',
          });
        }
      })
    );
  }

  return { results, failures };
}
