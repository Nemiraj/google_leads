/**
 * Google Ads Query Language (GAQL) builders.
 * Adapts automatically across Google Ads API versions (v23–v26+ use campaign.start_date_time/end_date_time).
 */

function parseApiMajorVersion(versionStr: string): number {
  const match = versionStr.match(/^v(\d+)/i);
  return match ? Number(match[1]) : 26;
}

function assertSafeIsoDate(dateStr: string, label: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error(`Invalid GAQL ${label}: expected YYYY-MM-DD.`);
  }
  return dateStr;
}

function assertSafeDateTimeFloor(dateTimeStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateTimeStr)) {
    throw new Error('Invalid GAQL datetime filter format.');
  }
  return dateTimeStr;
}

export function buildCustomerProfileGaql(): string {
  return `
    SELECT
      customer.id,
      customer.descriptive_name,
      customer.currency_code,
      customer.time_zone,
      customer.manager,
      customer.status
    FROM customer
    LIMIT 1
  `.trim();
}

export function buildManagerChildCustomersGaql(): string {
  return `
    SELECT
      customer_client.id,
      customer_client.descriptive_name,
      customer_client.currency_code,
      customer_client.time_zone,
      customer_client.level,
      customer_client.manager,
      customer_client.status
    FROM customer_client
    WHERE customer_client.status = 'ENABLED'
  `.trim();
}

export function buildCampaignMetadataGaql(apiVersion: string = 'v26'): string {
  const major = parseApiMajorVersion(apiVersion);
  const dateColumns =
    major >= 23
      ? 'campaign.start_date_time, campaign.end_date_time'
      : 'campaign.start_date, campaign.end_date';

  return `
    SELECT
      campaign.id,
      campaign.name,
      campaign.status,
      campaign.advertising_channel_type,
      campaign.advertising_channel_sub_type,
      campaign.bidding_strategy_type,
      ${dateColumns},
      campaign_budget.amount_micros
    FROM campaign
    WHERE campaign.status != 'UNKNOWN'
  `.trim();
}

export function buildDailyCampaignPerformanceGaql(
  startDate: string,
  endDate: string
): string {
  const safeStart = assertSafeIsoDate(startDate, 'startDate');
  const safeEnd = assertSafeIsoDate(endDate, 'endDate');

  return `
    SELECT
      campaign.id,
      campaign.name,
      campaign.status,
      campaign.advertising_channel_type,
      segments.date,
      metrics.impressions,
      metrics.clicks,
      metrics.ctr,
      metrics.cost_micros,
      metrics.conversions,
      metrics.conversions_value
    FROM campaign
    WHERE segments.date BETWEEN '${safeStart}' AND '${safeEnd}'
    ORDER BY segments.date ASC
  `.trim();
}

export function buildLeadFormSubmissionsGaql(
  startDateTime: string,
  endDateTime: string
): string {
  const safeStart = assertSafeDateTimeFloor(startDateTime);
  const safeEnd = assertSafeDateTimeFloor(endDateTime);

  return `
    SELECT
      lead_form_submission_data.id,
      lead_form_submission_data.resource_name,
      lead_form_submission_data.asset,
      lead_form_submission_data.campaign,
      lead_form_submission_data.gclid,
      lead_form_submission_data.submission_date_time,
      lead_form_submission_data.lead_form_submission_fields,
      lead_form_submission_data.custom_lead_form_submission_fields
    FROM lead_form_submission_data
    WHERE lead_form_submission_data.submission_date_time >= '${safeStart}'
      AND lead_form_submission_data.submission_date_time <= '${safeEnd}'
    ORDER BY lead_form_submission_data.submission_date_time DESC
  `.trim();
}

/**
 * Retrieves inbound phone call leads tracked by Google Ads Call Extensions & Call-Only Ads (`call_view`).
 */
export function buildCallViewLeadsGaql(
  startDateTime: string,
  endDateTime: string
): string {
  const safeStart = assertSafeDateTimeFloor(startDateTime);
  const safeEnd = assertSafeDateTimeFloor(endDateTime);

  return `
    SELECT
      call_view.resource_name,
      call_view.start_call_date_time,
      call_view.end_call_date_time,
      call_view.call_duration_seconds,
      call_view.call_status,
      call_view.caller_country_code,
      call_view.caller_area_code,
      call_view.type,
      call_view.call_tracking_display_location,
      campaign.id,
      campaign.name,
      ad_group.id,
      ad_group.name
    FROM call_view
    WHERE call_view.start_call_date_time >= '${safeStart}'
      AND call_view.start_call_date_time <= '${safeEnd}'
    ORDER BY call_view.start_call_date_time DESC
  `.trim();
}
