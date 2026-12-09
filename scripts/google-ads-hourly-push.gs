/**
 * ============================================================================
 * GOOGLE ADS MANAGER (MCC) HOURLY / DAILY AUTO-SYNC SCRIPT
 * Zero Email Login • Zero OAuth Token • Zero 2FA Required
 * ============================================================================
 * Runs automatically on Google's cloud servers inside Google Ads:
 *   1. Open Google Ads MCC (Ipopi Dental: 217-464-8007) -> Tools -> Bulk actions -> Scripts
 *   2. Click "+ New Script", paste this file, and replace WEBHOOK_URL & CRON_SECRET below
 *   3. Click "Authorize" once inside Google Ads, then set Frequency = "Hourly" (or "Daily")
 *
 * Every hour/day, Google's servers query all active child clinic accounts for
 * campaigns, daily spend/conversions, and call extension leads (`call_view`)
 * and push them straight into your Next.js MySQL database via `/api/google-ads/sync/import`.
 */

var WEBHOOK_URL = 'https://YOUR-DOMAIN.COM/api/google-ads/sync/import';
var CRON_SECRET = 'PASTE_YOUR_CRON_SECRET_FROM_ENV_LOCAL';
var MANAGER_CUSTOMER_ID = '2174648007';

function main() {
  var accountsPayload = [];
  var accountIterator = AdsManagerApp.accounts().get();

  while (accountIterator.hasNext()) {
    var account = accountIterator.next();
    AdsManagerApp.select(account);

    var rawCid = account.getCustomerId().replace(/-/g, '');
    var accountName = account.getName() || ('Account ' + rawCid);
    var currencyCode = account.getCurrencyCode() || 'USD';
    var timeZone = account.getTimeZone() || 'America/Chicago';

    var campaigns = fetchCampaigns();
    var dailyReports = fetchDailyReports();
    var leads = fetchCallLeads(rawCid);

    accountsPayload.push({
      customerId: rawCid,
      managerCustomerId: MANAGER_CUSTOMER_ID,
      dealerCode: 'DLR-' + rawCid,
      dealerName: accountName,
      accountName: accountName,
      currencyCode: currencyCode,
      timezone: timeZone,
      campaigns: campaigns,
      dailyReports: dailyReports,
      leads: leads
    });
  }

  if (accountsPayload.length === 0) {
    Logger.log('No child accounts found under MCC.');
    return;
  }

  var response = UrlFetchApp.fetch(WEBHOOK_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + CRON_SECRET
    },
    payload: JSON.stringify({ accounts: accountsPayload }),
    muteHttpExceptions: true
  });

  Logger.log('Sync HTTP ' + response.getResponseCode() + ': ' + response.getContentText());
}

function fetchCampaigns() {
  var list = [];
  var query =
    'SELECT campaign.id, campaign.name, campaign.status, ' +
    'campaign.advertising_channel_type, campaign.bidding_strategy_type, ' +
    'campaign_budget.amount_micros ' +
    "FROM campaign WHERE campaign.status != 'REMOVED'";

  var rows = AdsApp.search(query);
  while (rows.hasNext()) {
    var r = rows.next();
    var budgetMicros = r.campaignBudget && r.campaignBudget.amountMicros
      ? Number(r.campaignBudget.amountMicros)
      : 0;
    list.push({
      campaignId: String(r.campaign.id),
      campaignName: String(r.campaign.name),
      campaignType: String(r.campaign.advertisingChannelType || 'SEARCH'),
      advertisingChannel: String(r.campaign.advertisingChannelType || 'SEARCH'),
      campaignStatus: String(r.campaign.status || 'ENABLED'),
      biddingStrategy: String(r.campaign.biddingStrategyType || ''),
      dailyBudget: Number((budgetMicros / 1000000).toFixed(2))
    });
  }
  return list;
}

function fetchDailyReports() {
  var list = [];
  var query =
    'SELECT campaign.id, segments.date, metrics.impressions, metrics.clicks, ' +
    'metrics.cost_micros, metrics.conversions, metrics.conversions_value ' +
    'FROM campaign WHERE segments.date DURING LAST_7_DAYS';

  var rows = AdsApp.search(query);
  while (rows.hasNext()) {
    var r = rows.next();
    var costMicros = r.metrics && r.metrics.costMicros ? Number(r.metrics.costMicros) : 0;
    list.push({
      campaignId: String(r.campaign.id),
      reportDate: String(r.segments.date),
      impressions: Number(r.metrics.impressions || 0),
      clicks: Number(r.metrics.clicks || 0),
      spend: Number((costMicros / 1000000).toFixed(4)),
      conversions: Number(r.metrics.conversions || 0),
      conversionValue: Number(r.metrics.conversionsValue || 0)
    });
  }
  return list;
}

function fetchCallLeads(cleanCid) {
  var list = [];
  var query =
    'SELECT call_view.resource_name, call_view.start_call_date_time, ' +
    'call_view.call_duration_seconds, call_view.call_status, ' +
    'call_view.caller_country_code, call_view.caller_area_code, ' +
    'call_view.type, campaign.id, campaign.name ' +
    'FROM call_view WHERE segments.date DURING LAST_7_DAYS';

  try {
    var rows = AdsApp.search(query);
    while (rows.hasNext()) {
      var r = rows.next();
      var cv = r.callView;
      var rawId = cv.resourceName ? String(cv.resourceName).split('/').pop() : String(cv.startCallDateTime);
      var dur = Number(cv.callDurationSeconds || 0);
      var status = String(cv.callStatus || 'RECEIVED').toUpperCase();
      var area = cv.callerAreaCode ? String(cv.callerAreaCode) : '';
      var country = cv.callerCountryCode ? String(cv.callerCountryCode).replace(/^\+/, '') : '1';
      var phoneLabel = status === 'MISSED' && !area
        ? 'Missed'
        : area
          ? ('+' + country + ' (' + area + ') Call')
          : 'Restricted';
      var leadStatus = status === 'MISSED'
        ? 'New'
        : dur >= 180
          ? 'Converted'
          : dur >= 60
            ? 'Qualified'
            : 'New';

      list.push({
        externalLeadId: 'callview-' + cleanCid + '-' + rawId,
        campaignId: r.campaign ? String(r.campaign.id) : null,
        campaignName: r.campaign ? String(r.campaign.name) : null,
        leadFormName: 'Google Ads Call Extension',
        customerName: area ? ('Caller +' + country + ' Area ' + area) : 'Inbound Caller',
        phone: phoneLabel,
        vehicle: status === 'MISSED' ? 'Missed Call (0s)' : ('Inbound Call (' + dur + 's)'),
        campaignSource: 'Google Ads · Call Extension',
        leadSource: 'google_lead_form',
        leadStatus: leadStatus,
        submittedAt: String(cv.startCallDateTime),
        notes: status + ' call (' + dur + 's)' + (area ? (' · Area code ' + area) : '')
      });
    }
  } catch (e) {
    Logger.log('call_view query skipped for ' + cleanCid + ': ' + e.message);
  }
  return list;
}
