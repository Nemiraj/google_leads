import type { RowDataPacket } from 'mysql2/promise';
import { queryOne } from '@/lib/db';
import { hasConfiguredServiceAccount } from '@/lib/google-ads/oauth';
import { syncAllConnectedAccounts } from '@/lib/google-ads/sync';
import { redactSensitiveText } from '@/lib/security/validation';

interface SchedulerRuntimeState {
  started: boolean;
  startedAt: string | null;
  campaignSyncIntervalMinutes: number;
  leadSyncIntervalMinutes: number;
  lastCampaignRunAt: string | null;
  lastLeadRunAt: string | null;
  lastStaleCheckAtMs: number;
  isRunningJob: boolean;
  campaignTimer?: ReturnType<typeof setInterval>;
  leadTimer?: ReturnType<typeof setInterval>;
}

declare global {
  // eslint-disable-next-line no-var
  var __googleAdsServerScheduler: SchedulerRuntimeState | undefined;
}

function getSchedulerState(): SchedulerRuntimeState {
  const campaignInterval = Math.max(
    5,
    Number(process.env.GOOGLE_ADS_SYNC_INTERVAL_MINUTES || 30)
  );
  const leadInterval = Math.max(
    5,
    Number(process.env.GOOGLE_ADS_LEAD_SYNC_INTERVAL_MINUTES || 15)
  );

  if (!globalThis.__googleAdsServerScheduler) {
    globalThis.__googleAdsServerScheduler = {
      started: false,
      startedAt: null,
      campaignSyncIntervalMinutes: campaignInterval,
      leadSyncIntervalMinutes: leadInterval,
      lastCampaignRunAt: null,
      lastLeadRunAt: null,
      lastStaleCheckAtMs: 0,
      isRunningJob: false,
    };
  }
  return globalThis.__googleAdsServerScheduler;
}

/**
 * Checks whether any connected OAuth Google Ads account has not synced within
 * the configured lead sync interval (e.g. after server restart or morning wakeup)
 * and triggers a non-blocking background incremental sync immediately.
 */
export function triggerStaleAccountsSyncInBackground(): void {
  // Skip unawaited background timers during `next build` or inside Vercel serverless Lambdas
  // (Vercel freezes CPU after HTTP response; Vercel Cron + awaited `/api/google-ads/sync` handle syncs cleanly).
  if (
    process.env.NEXT_PHASE === 'phase-production-build' ||
    Boolean(process.env.VERCEL)
  ) {
    return;
  }

  const state = getSchedulerState();
  const now = Date.now();
  // Throttle stale checks to at most once every 2 minutes
  if (state.isRunningJob || now - state.lastStaleCheckAtMs < 120_000) {
    return;
  }
  state.lastStaleCheckAtMs = now;

  void (async () => {
    try {
      const tokenFilterSql = hasConfiguredServiceAccount()
        ? ''
        : 'AND refresh_token_encrypted IS NOT NULL';
      const staleRow = await queryOne<RowDataPacket>(
        `SELECT id
         FROM google_ads_accounts
         WHERE connection_status = 'connected'
           AND is_manager_account = 0
           ${tokenFilterSql}
           AND (
             last_synced_at IS NULL
             OR last_synced_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? MINUTE)
           )
         LIMIT 1`,
        [state.leadSyncIntervalMinutes]
      );

      if (!staleRow || state.isRunningJob) return;

      state.isRunningJob = true;
      state.lastCampaignRunAt = new Date().toISOString();
      state.lastLeadRunAt = state.lastCampaignRunAt;
      await syncAllConnectedAccounts({
        syncType: 'incremental',
        requireOAuthToken: true,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? redactSensitiveText(err.message) : 'Auto-sync error';
      console.error('[GoogleAdsScheduler] Background stale-account sync failed:', msg);
    } finally {
      state.isRunningJob = false;
    }
  })();
}

/**
 * Starts the server-side Node.js background synchronization scheduler:
 * - Every 30 minutes: incremental campaigns + daily spending + performance + leads
 * - Every 15 minutes: near-real-time Google Lead Forms & Call Leads (`call_view`)
 * - Immediate background catch-up whenever any OAuth-connected account is stale
 */
export function startServerSideGoogleAdsScheduler(): void {
  if (
    process.env.ENABLE_INTERNAL_SCHEDULER === 'false' ||
    process.env.NEXT_PHASE === 'phase-production-build' ||
    Boolean(process.env.VERCEL)
  ) {
    return;
  }

  const state = getSchedulerState();
  if (!state.started) {
    state.started = true;
    state.startedAt = new Date().toISOString();

    const runCampaignAndSpendSync = async () => {
      if (state.isRunningJob) return;
      state.isRunningJob = true;
      try {
        state.lastCampaignRunAt = new Date().toISOString();
        await syncAllConnectedAccounts({
          syncType: 'incremental',
          requireOAuthToken: true,
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? redactSensitiveText(err.message)
            : 'Sync error';
        console.error(
          '[GoogleAdsScheduler] Scheduled incremental sync failed:',
          msg
        );
      } finally {
        state.isRunningJob = false;
      }
    };

    const runLeadsSync = async () => {
      if (state.isRunningJob) return;
      state.isRunningJob = true;
      try {
        state.lastLeadRunAt = new Date().toISOString();
        await syncAllConnectedAccounts({
          syncType: 'lead_forms',
          requireOAuthToken: true,
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? redactSensitiveText(err.message)
            : 'Lead sync error';
        console.error('[GoogleAdsScheduler] Scheduled lead sync failed:', msg);
      } finally {
        state.isRunningJob = false;
      }
    };

    state.campaignTimer = setInterval(
      () => {
        void runCampaignAndSpendSync();
      },
      state.campaignSyncIntervalMinutes * 60 * 1000
    );

    state.leadTimer = setInterval(
      () => {
        void runLeadsSync();
      },
      state.leadSyncIntervalMinutes * 60 * 1000
    );

    if (typeof state.campaignTimer.unref === 'function') {
      state.campaignTimer.unref();
    }
    if (typeof state.leadTimer.unref === 'function') {
      state.leadTimer.unref();
    }
  }

  triggerStaleAccountsSyncInBackground();
}

export function getServerSchedulerStatus() {
  const state = getSchedulerState();
  const isVercel = Boolean(process.env.VERCEL);
  return {
    enabled: isVercel ? true : process.env.ENABLE_INTERNAL_SCHEDULER !== 'false',
    mode: isVercel ? 'vercel_cron' : 'node_interval',
    started: isVercel ? true : state.started,
    startedAt: state.startedAt,
    campaignSyncIntervalMinutes: state.campaignSyncIntervalMinutes,
    leadSyncIntervalMinutes: state.leadSyncIntervalMinutes,
    lastCampaignRunAt: state.lastCampaignRunAt,
    lastLeadRunAt: state.lastLeadRunAt,
    isRunningJob: state.isRunningJob,
  };
}
