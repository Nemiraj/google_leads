'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import dayjs from 'dayjs';
import { GoogleAdsPerformanceCharts } from '@/components/dashboard/PerformanceCharts';
import { useDashboard } from '@/components/layout/DashboardContext';
import {
  IconAlertTriangle,
  IconCalendar,
  IconClock,
  IconGoogle,
  IconLeads,
  IconRefresh,
  IconSparkles,
} from '@/components/ui/Icons';
import {
  formatCurrency,
  formatNumber,
} from '@/lib/format';
import type {
  DailyPerformancePoint,
  DashboardSummaryReport,
  DateRangePreset,
  SpendingOverviewReport,
} from '@/types/ads';

const QUICK_DATE_FILTERS: Array<{ value: DateRangePreset; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'this_week', label: 'This Week' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'custom', label: 'Custom Date Range' },
];

function formatPresetHeading(preset: DateRangePreset): string {
  switch (preset) {
    case 'today':
      return "Today's";
    case 'yesterday':
      return "Yesterday's";
    case 'this_week':
      return 'This Week';
    case 'this_month':
      return 'Monthly';
    case 'last_month':
      return 'Last Month';
    case 'last_7_days':
      return 'Last 7 Days';
    case 'last_30_days':
      return 'Last 30 Days';
    case 'custom':
      return 'Custom Period';
    default:
      return 'Monthly';
  }
}

export default function DashboardOverviewPage() {
  const {
    user,
    dealers,
    datePreset,
    setDatePreset,
    customStartDate,
    setCustomStartDate,
    customEndDate,
    setCustomEndDate,
    buildFilterQueryString,
    refreshVersion,
  } = useDashboard();

  const isSuperAdmin = user.role === 'super_admin';
  const showLeadQualification = !isSuperAdmin;
  const singleDealer = !isSuperAdmin && dealers.length === 1 ? dealers[0] : null;

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedOnceRef = useRef<boolean>(false);

  const [summary, setSummary] = useState<DashboardSummaryReport | null>(null);
  const [dailySeries, setDailySeries] = useState<DailyPerformancePoint[]>([]);
  const [spending, setSpending] = useState<SpendingOverviewReport | null>(null);

  const fetchDashboardData = useCallback(
    async (isManualRefresh = false) => {
      if (!hasLoadedOnceRef.current) {
        setLoading(true);
      } else if (isManualRefresh) {
        setRefreshing(true);
      }
      setError(null);

      try {
        const qs = buildFilterQueryString();
        const [sumRes, dailyRes, spendRes] = await Promise.all([
          fetch(`/api/google-ads/reports/summary?${qs}`, { cache: 'no-store' }),
          isSuperAdmin
            ? fetch(`/api/google-ads/reports/daily?${qs}`, { cache: 'no-store' })
            : Promise.resolve(null),
          fetch(`/api/google-ads/reports/spending?${qs}`, { cache: 'no-store' }),
        ]);

        const [sumJson, dailyJson, spendJson] = await Promise.all([
          sumRes.json(),
          dailyRes ? dailyRes.json() : Promise.resolve({ series: [] }),
          spendRes.json(),
        ]);

        if (!sumRes.ok || !sumJson.success) {
          throw new Error(
            sumJson?.error?.message || 'Failed to load summary report.'
          );
        }

        setSummary(sumJson.report);
        setDailySeries(dailyJson.series || []);
        setSpending(spendJson.spending || null);
        hasLoadedOnceRef.current = true;
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to fetch Google Ads analytics data.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [buildFilterQueryString, isSuperAdmin]
  );

  useEffect(() => {
    void fetchDashboardData(false);
  }, [fetchDashboardData, refreshVersion]);

  // Calm 5-minute silent data refresh so latest team lead remarks stay fresh without burning MySQL connections
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchDashboardData(false);
      }
    }, 5 * 60_000);
    return () => window.clearInterval(timer);
  }, [fetchDashboardData]);

  const formattedLastSync =
    summary?.lastSyncedAt && dayjs(summary.lastSyncedAt).isValid()
      ? dayjs(summary.lastSyncedAt).format('DD MMM YYYY, hh:mm A')
      : null;

  const periodLabel = formatPresetHeading(datePreset);

  return (
    <div className="space-y-7 animate-fade-in">
      {/* Executive Page Header */}
      {isSuperAdmin ? (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Live Google Leads &amp; Ads
              </span>
              {summary && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
                  <IconClock className="h-3 w-3 text-slate-400" />
                  {summary.dateRange.startDate} → {summary.dateRange.endDate} ·{' '}
                  {summary.dateRange.timezone}
                </span>
              )}
              {formattedLastSync && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200/80 bg-blue-50/70 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                  Last Sync: {formattedLastSync}
                </span>
              )}
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              Google Ads &amp; Lead Intelligence
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">


            {datePreset === 'custom' && (
              <div className="flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 shadow-card">
                <IconCalendar className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none"
                />
                <span className="text-xs text-slate-400">→</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none"
                />
              </div>
            )}

            <div className="inline-flex h-9 items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3.5 text-xs font-bold text-slate-800 shadow-card">
              <IconGoogle className="h-4 w-4" />
              <span>Google Ads &amp; Leads</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Live Ads &amp; Lead Qualification
              </span>
              {summary && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
                  <IconClock className="h-3 w-3 text-slate-400" />
                  {summary.dateRange.startDate} → {summary.dateRange.endDate} ·{' '}
                  {summary.dateRange.timezone}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200/80 bg-blue-50/70 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                Last Sync:{' '}
                {formattedLastSync ? formattedLastSync : 'Awaiting first sync'}
              </span>
            </div>
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
              {singleDealer
                ? `${singleDealer.dealerName} — ${periodLabel} Ads & Lead Qualification`
                : `${periodLabel} Ads Performance & Lead Qualification Analytics`}
            </h1>
          </div>

          {/* Dealership Date Filters + Instant Refresh */}
          <div className="flex flex-wrap items-center gap-2">

            {datePreset === 'custom' && (
              <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                <IconCalendar className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none"
                />
                <span className="text-xs text-slate-400">→</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => void fetchDashboardData(true)}
              disabled={refreshing || loading}
              title="Refresh latest lead remarks and advertising metrics"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
            >
              <IconRefresh
                className={`h-3.5 w-3.5 text-blue-600 ${refreshing ? 'animate-spin' : ''
                  }`}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-700">
          <IconAlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="h-32 animate-pulse rounded-2xl border border-slate-200/70 bg-white p-5"
              />
            ))}
          </div>
          <div className="h-28 animate-pulse rounded-2xl bg-slate-900/10" />
        </div>
      ) : summary ? (
        <>
          {/* Multi-Currency Alert */}
          {summary.isMultiCurrency && (
            <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900">
              <IconAlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <strong>Multi-Currency Accounts Selected:</strong> (
                {summary.currencyBreakdowns
                  .map(
                    (b) =>
                      `${b.currencyCode}: ${formatCurrency(b.spend, b.currencyCode)}`
                  )
                  .join(' · ')}
                ). Primary cards reflect <strong>{summary.primaryCurrency}</strong>; select an individual account above for single-currency totals.
              </div>
            </div>
          )}

          {showLeadQualification ? (
            <>
              {/* ============================================================= */}
              {/* DEALERSHIP / CLINIC VIEW: SECTIONS A, B & C                   */}
              {/* ============================================================= */}
              <section className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">

                    <h2 className="text-base font-extrabold tracking-tight text-slate-900">
                      {periodLabel} Ads Performance Summary
                    </h2>
                  </div>
                  <span className="text-xs font-medium text-slate-500">
                    Currency:{' '}
                    <strong className="text-slate-700">
                      {summary.primaryCurrency}
                    </strong>{' '}
                    · Avg CPC{' '}
                    <strong className="text-slate-700">
                      {formatCurrency(
                        summary.averageCpc,
                        summary.primaryCurrency
                      )}
                    </strong>
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <BentoKpiCard
                    label="Total Ad Spend"
                    value={formatCurrency(
                      summary.totalSpend,
                      summary.primaryCurrency
                    )}
                    tone="blue"
                  />
                  <BentoKpiCard
                    label="Total Impressions"
                    value={formatNumber(summary.totalImpressions)}
                    tone="indigo"
                  />
                  <BentoKpiCard
                    label="Total Clicks"
                    value={formatNumber(summary.totalClicks)}
                    tone="sky"
                  />
                  <BentoKpiCard
                    label="Total Conversions"
                    value={formatNumber(summary.activeCampaignConversions, 2)}
                    tone="emerald"
                  />
                  <BentoKpiCard
                    label="Total Leads"
                    value={formatNumber(summary.totalLeads)}
                    tone="amber"
                  />
                  <BentoKpiCard
                    label="Qualified Leads"
                    value={formatNumber(summary.qualifiedLeads)}
                    tone="emerald"
                  />
                </div>
              </section>

              {/* SECTION B – LEAD STATUS OVERVIEW */}
              <section className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2.5">

                      <h2 className="text-base font-extrabold tracking-tight text-slate-900">
                        Lead Status Overview
                      </h2>
                    </div>

                  </div>
                  <Link
                    href="/dashboard/leads"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/80 px-3.5 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-100/80"
                  >
                    <IconLeads className="h-3.5 w-3.5" />
                    <span>Manage Lead Remarks →</span>
                  </Link>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <LeadClassificationCard
                    category="Patient Classification"
                    title="New Patients (YES)"
                    count={summary.leadStatusOverview.newPatientsYes}
                    totalLeads={summary.totalLeads}
                    tone="blue"
                  />
                  <LeadClassificationCard
                    category="Patient Classification"
                    title="Old Patients (NO)"
                    count={summary.leadStatusOverview.oldPatientsNo}
                    totalLeads={summary.totalLeads}
                    tone="slate"
                  />
                  <LeadClassificationCard
                    category="Appointment Classification"
                    title="Scheduled (YES)"
                    count={summary.leadStatusOverview.scheduledYes}
                    totalLeads={summary.totalLeads}
                    tone="emerald"
                  />
                  <LeadClassificationCard
                    category="Appointment Classification"
                    title="Not Scheduled (NO)"
                    count={summary.leadStatusOverview.notScheduledNo}
                    totalLeads={summary.totalLeads}
                    tone="rose"
                  />
                  <LeadClassificationCard
                    category="Unclassified / Queue"
                    title="Pending / Not Updated"
                    count={summary.leadStatusOverview.pendingNotUpdated}
                    totalLeads={summary.totalLeads}
                    tone="amber"
                  />
                </div>
              </section>

              {/* SECTION C – LEAD QUALIFICATION PERCENTAGE */}
              <section className="space-y-3.5">
                <div className="flex items-center gap-2.5">

                  <h2 className="text-base font-extrabold tracking-tight text-slate-900">
                    Lead Qualification Analytics
                  </h2>
                </div>

                <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card">
                  <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-500 via-blue-600 to-indigo-600" />

                  <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
                    <div className="lg:col-span-5">
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-700 ring-1 ring-emerald-200/80">
                        <IconSparkles className="h-3.5 w-3.5" />
                        Lead Qualification Percentage
                      </div>

                      <div className="mt-3 flex items-baseline gap-3">
                        <span className="text-4xl font-extrabold tracking-tight text-slate-900 tabular-nums sm:text-5xl">
                          {summary.qualificationPercentage.toFixed(2)}%
                        </span>

                      </div>


                    </div>

                    <div className="space-y-4 lg:col-span-7">



                    </div>
                  </div>
                </div>
              </section>
            </>
          ) : (
            /* =============================================================== */
            /* SUPER ADMIN VIEW: GOOGLE ADS & LEADS EXECUTIVE OVERVIEW         */
            /* =============================================================== */
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <BentoKpiCard
                label="Total Ad Spend"
                value={formatCurrency(
                  summary.totalSpend,
                  summary.primaryCurrency
                )}
                tone="blue"
              />
              <BentoKpiCard
                label="Total Impressions"
                value={formatNumber(summary.totalImpressions)}
                tone="indigo"
              />
              <BentoKpiCard
                label="Total Clicks"
                value={formatNumber(summary.totalClicks)}
                tone="sky"
              />
              <BentoKpiCard
                label="Total Conversions"
                value={formatNumber(summary.totalConversions, 2)}
                tone="emerald"
              />
              <BentoKpiCard
                label="Average CPC"
                value={formatCurrency(
                  summary.averageCpc,
                  summary.primaryCurrency
                )}
                tone="slate"
              />
              <BentoKpiCard
                label="Cost Per Conversion"
                value={formatCurrency(
                  summary.costPerConversion,
                  summary.primaryCurrency
                )}
                tone="rose"
              />

              {/* Featured Wide Lead Intelligence Card */}
              <div className="relative overflow-hidden rounded-2xl border border-amber-200/80 bg-gradient-to-br from-white via-white to-amber-50/60 p-5 shadow-card transition hover:shadow-card-hover sm:col-span-2">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Verified Google Leads
                    </span>
                    <div className="mt-3 flex items-baseline gap-3">
                      <span className="text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums">
                        {formatNumber(summary.totalLeads)}
                      </span>
                    </div>
                  </div>

                  <Link
                    href="/dashboard/leads"
                    className="text-xs font-bold text-blue-600 hover:text-blue-700 hover:underline"
                  >
                    Open Leads CRM →
                  </Link>
                </div>
              </div>
            </div>
          )}

          {/* Financial Expenditure Horizon Strip (Dark Obsidian Studio Ledger) */}
          {spending && (
            <div className="relative overflow-hidden rounded-2xl bg-[#0B1120] p-6 text-white shadow-elevated">
              <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-blue-600/20 blur-3xl" />
              <div className="relative z-10 mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Expenditure Horizons (Account Timezone Calibrated)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Real-time Google Ads spend velocity across standard financial windows ({spending.primaryCurrency})
                  </p>
                </div>
                <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[11px] font-semibold text-blue-300">
                  Currency · {spending.primaryCurrency}
                </span>
              </div>

              <div className="relative z-10 grid grid-cols-2 gap-3 sm:grid-cols-5">
                <DarkSpendTile
                  label="Today"
                  amount={formatCurrency(
                    spending.todaySpend,
                    spending.primaryCurrency
                  )}
                />
                <DarkSpendTile
                  label="Yesterday"
                  amount={formatCurrency(
                    spending.yesterdaySpend,
                    spending.primaryCurrency
                  )}
                />
                <DarkSpendTile
                  label="Current Month"
                  amount={formatCurrency(
                    spending.currentMonthSpend,
                    spending.primaryCurrency
                  )}
                />
                <DarkSpendTile
                  label="Previous Month"
                  amount={formatCurrency(
                    spending.previousMonthSpend,
                    spending.primaryCurrency
                  )}
                />
                <DarkSpendTile
                  label="Selected Window"
                  amount={formatCurrency(
                    spending.selectedRangeSpend,
                    spending.primaryCurrency
                  )}
                  highlighted
                />
              </div>
            </div>
          )}

          {/* 6 Interactive Recharts Studio Visualizations (Super Admin Only) */}
          {isSuperAdmin && (
            <GoogleAdsPerformanceCharts
              series={dailySeries}
              campaignSpending={spending?.campaignSpending || []}
              currencyCode={summary.primaryCurrency}
            />
          )}
        </>
      ) : null}
    </div>
  );
}

function BentoKpiCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: 'blue' | 'indigo' | 'sky' | 'emerald' | 'slate' | 'rose' | 'amber';
}) {
  const topBars: Record<typeof tone, string> = {
    blue: 'from-blue-600 to-indigo-500',
    indigo: 'from-indigo-500 to-purple-500',
    sky: 'from-sky-500 to-blue-500',
    emerald: 'from-emerald-500 to-teal-500',
    slate: 'from-slate-600 to-slate-800',
    rose: 'from-rose-500 to-pink-500',
    amber: 'from-amber-500 to-orange-500',
  };

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card transition hover:-translate-y-0.5 hover:shadow-card-hover">
      <div
        className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${topBars[tone]} opacity-80`}
      />
      <div className="text-[11px] font-bold uppercase leading-tight tracking-wider text-slate-500">
        {label}
      </div>

      <div className="mt-3 text-xl font-extrabold tracking-tight text-slate-900 tabular-nums xl:text-2xl">
        {value}
      </div>
    </div>
  );
}

function LeadClassificationCard({
  category,
  title,
  count,
  totalLeads,
  tone,
}: {
  category: string;
  title: string;
  count: number;
  totalLeads: number;
  tone: 'blue' | 'slate' | 'emerald' | 'rose' | 'amber';
}) {
  const share =
    totalLeads > 0 ? ((count / totalLeads) * 100).toFixed(1) : '0.0';

  const styles: Record<
    typeof tone,
    { border: string; pill: string; bar: string; dot: string }
  > = {
    blue: {
      border: 'border-blue-200/80',
      pill: 'bg-blue-50 text-blue-700',
      bar: 'bg-blue-600',
      dot: 'bg-blue-500',
    },
    slate: {
      border: 'border-slate-200/90',
      pill: 'bg-slate-100 text-slate-700',
      bar: 'bg-slate-600',
      dot: 'bg-slate-500',
    },
    emerald: {
      border: 'border-emerald-200/80',
      pill: 'bg-emerald-50 text-emerald-700',
      bar: 'bg-emerald-500',
      dot: 'bg-emerald-500',
    },
    rose: {
      border: 'border-rose-200/80',
      pill: 'bg-rose-50 text-rose-700',
      bar: 'bg-rose-500',
      dot: 'bg-rose-500',
    },
    amber: {
      border: 'border-amber-200/80',
      pill: 'bg-amber-50 text-amber-800',
      bar: 'bg-amber-500',
      dot: 'bg-amber-500',
    },
  };

  const st = styles[tone];

  return (
    <div
      className={`flex flex-col justify-between rounded-2xl border ${st.border} bg-white p-4 shadow-card transition hover:-translate-y-0.5 hover:shadow-card-hover`}
    >
      <div>
        <div className="flex items-center justify-between gap-1.5">
          <span className="truncate text-[10px] font-bold uppercase tracking-wider text-slate-400">

          </span>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${st.pill}`}
          >

          </span>
        </div>

        <div className="mt-2 flex items-center gap-2">
          <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
          <h3 className="text-xs font-extrabold text-slate-800">{title}</h3>
        </div>

        <div className="mt-2.5 text-3xl font-extrabold tracking-tight text-slate-900 tabular-nums">
          {formatNumber(count)}
        </div>
      </div>

      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full ${st.bar} transition-all duration-500`}
          style={{
            width: `${totalLeads > 0
              ? Math.min(100, Math.max(0, (count / totalLeads) * 100))
              : 0
              }%`,
          }}
        />
      </div>
    </div>
  );
}

function DarkSpendTile({
  label,
  amount,
  highlighted = false,
}: {
  label: string;
  amount: string;
  highlighted?: boolean;
}) {
  return (
    <div
      className={`rounded-xl p-3.5 transition ${highlighted
        ? 'bg-gradient-to-br from-blue-600 to-indigo-600 shadow-glow-blue ring-1 ring-white/20'
        : 'border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.07]'
        }`}
    >
      <div
        className={`text-[11px] font-semibold ${highlighted ? 'text-blue-100' : 'text-slate-400'
          }`}
      >
        {label}
      </div>
      <div className="mt-1.5 text-lg font-extrabold tracking-tight text-white tabular-nums">
        {amount}
      </div>
    </div>
  );
}
