'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CombinedDailySpendChart,
  GoogleAdsPerformanceCharts,
} from '@/components/dashboard/PerformanceCharts';
import { useDashboard } from '@/components/layout/DashboardContext';
import {
  IconAlertTriangle,
  IconCheckCircle,
  IconClick,
  IconClock,
  IconDollar,
  IconEye,
  IconGoogle,
  IconLayers,
  IconLeads,
  IconMeta,
  IconPhoneCall,
  IconTarget,
  IconTrendUp,
} from '@/components/ui/Icons';
import {
  formatCurrency,
  formatNumber,
  formatPercent,
} from '@/lib/format';
import type {
  AdPlatform,
  CombinedPlatformReport,
  DailyPerformancePoint,
  DashboardSummaryReport,
  SpendingOverviewReport,
} from '@/types/ads';

export default function DashboardOverviewPage() {
  const {
    user,
    dealers,
    buildFilterQueryString,
    refreshVersion,
  } = useDashboard();

  const isSuperAdmin = user.role === 'super_admin';
  const singleDealer = !isSuperAdmin && dealers.length === 1 ? dealers[0] : null;

  const [platform, setPlatform] = useState<AdPlatform>('google_ads');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedOnceRef = useRef<boolean>(false);

  const [summary, setSummary] = useState<DashboardSummaryReport | null>(null);
  const [dailySeries, setDailySeries] = useState<DailyPerformancePoint[]>([]);
  const [spending, setSpending] = useState<SpendingOverviewReport | null>(null);
  const [combined, setCombined] = useState<CombinedPlatformReport | null>(null);

  useEffect(() => {
    let active = true;
    async function loadDashboard() {
      if (!hasLoadedOnceRef.current) {
        setLoading(true);
      }
      setError(null);

      try {
        if (platform === 'google_ads') {
          const qs = buildFilterQueryString();
          const [sumRes, dailyRes, spendRes] = await Promise.all([
            fetch(`/api/google-ads/reports/summary?${qs}`, { cache: 'no-store' }),
            fetch(`/api/google-ads/reports/daily?${qs}`, { cache: 'no-store' }),
            fetch(`/api/google-ads/reports/spending?${qs}`, { cache: 'no-store' }),
          ]);

          const [sumJson, dailyJson, spendJson] = await Promise.all([
            sumRes.json(),
            dailyRes.json(),
            spendRes.json(),
          ]);

          if (!active) return;

          if (!sumRes.ok || !sumJson.success) {
            throw new Error(
              sumJson?.error?.message || 'Failed to load summary report.'
            );
          }

          setSummary(sumJson.report);
          setDailySeries(dailyJson.series || []);
          setSpending(spendJson.spending || null);
          hasLoadedOnceRef.current = true;
        } else {
          const qs = buildFilterQueryString({ platform });
          const combRes = await fetch(`/api/analytics/combined?${qs}`, {
            cache: 'no-store',
          });
          const combJson = await combRes.json();
          if (!active) return;

          if (!combRes.ok || !combJson.success) {
            throw new Error(
              combJson?.error?.message ||
                'Failed to load combined platform analytics.'
            );
          }
          setCombined(combJson.report);
          hasLoadedOnceRef.current = true;
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to fetch analytics data.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadDashboard();
    return () => {
      active = false;
    };
  }, [platform, buildFilterQueryString, refreshVersion]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Executive Page Header & Segmented Platform Switcher */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Live MySQL Analytics
            </span>
            {platform === 'google_ads' && summary && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                <IconClock className="h-3 w-3 text-slate-400" />
                {summary.dateRange.startDate} → {summary.dateRange.endDate} ·{' '}
                {summary.dateRange.timezone}
              </span>
            )}
            {platform !== 'google_ads' && combined && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                <IconClock className="h-3 w-3 text-slate-400" />
                {combined.dateRange.startDate} → {combined.dateRange.endDate}
              </span>
            )}
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            {singleDealer
              ? `${singleDealer.dealerName} — Performance Overview`
              : 'Advertising & Lead Intelligence'}
          </h1>
        </div>

        {/* Platform Switcher: All Platforms | Google Ads | Meta Ads */}
        <div className="inline-flex items-center rounded-2xl border border-slate-200/90 bg-white p-1 shadow-card">
          {(
            [
              {
                id: 'all',
                label: 'All Platforms',
                icon: <IconLayers className="h-3.5 w-3.5" />,
              },
              {
                id: 'google_ads',
                label: 'Google Ads',
                icon: <IconGoogle className="h-3.5 w-3.5" />,
              },
              {
                id: 'meta_ads',
                label: 'Meta Ads',
                icon: <IconMeta className="h-3.5 w-3.5" />,
              },
            ] as const
          ).map((tab) => {
            const active = platform === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPlatform(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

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
      ) : platform === 'google_ads' && summary ? (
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

          {/* 7 Required Summary KPI Bento Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <BentoKpiCard
              label="Total Ad Spend"
              value={formatCurrency(summary.totalSpend, summary.primaryCurrency)}
              badge={summary.primaryCurrency}
              subtitle="Verified Google Ads expenditure"
              icon={<IconDollar className="h-4 w-4" />}
              tone="blue"
            />
            <BentoKpiCard
              label="Total Impressions"
              value={formatNumber(summary.totalImpressions)}
              badge={`CTR ${formatPercent(summary.ctr)}`}
              subtitle="Ad views across Google networks"
              icon={<IconEye className="h-4 w-4" />}
              tone="indigo"
            />
            <BentoKpiCard
              label="Total Clicks"
              value={formatNumber(summary.totalClicks)}
              badge={`${formatPercent(summary.ctr)} CTR`}
              subtitle="High-intent user ad interactions"
              icon={<IconClick className="h-4 w-4" />}
              tone="sky"
            />
            <BentoKpiCard
              label="Total Conversions"
              value={formatNumber(summary.totalConversions, 2)}
              badge={`${formatPercent(summary.conversionRate)} CVR`}
              subtitle={`Conv. Value: ${formatCurrency(summary.conversionValue, summary.primaryCurrency)}`}
              icon={<IconTarget className="h-4 w-4" />}
              tone="emerald"
            />
            <BentoKpiCard
              label="Average CPC"
              value={formatCurrency(summary.averageCpc, summary.primaryCurrency)}
              badge="Spend / Click"
              subtitle="Blended cost per ad click"
              icon={<IconTrendUp className="h-4 w-4" />}
              tone="slate"
            />
            <BentoKpiCard
              label="Cost Per Conversion"
              value={formatCurrency(
                summary.costPerConversion,
                summary.primaryCurrency
              )}
              badge="CPA"
              subtitle="Spend / Google Ads conversion"
              icon={<IconCheckCircle className="h-4 w-4" />}
              tone="rose"
            />

            {/* Featured Wide Lead Intelligence Card */}
            <div className="relative overflow-hidden rounded-2xl border border-amber-200/80 bg-gradient-to-br from-white via-white to-amber-50/60 p-5 shadow-card transition hover:shadow-card-hover sm:col-span-2">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Verified CRM Leads
                    </span>
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                      CPL {formatCurrency(summary.costPerLead, summary.primaryCurrency)}
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline gap-3">
                    <span className="text-3xl font-extrabold tracking-tight text-slate-900 tabular-nums">
                      {formatNumber(summary.totalLeads)}
                    </span>
                    <span className="text-xs font-medium text-slate-500">
                      actual stored MySQL lead records
                    </span>
                  </div>
                </div>

                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 ring-1 ring-amber-500/20">
                  <IconPhoneCall className="h-5 w-5" />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/50 pt-3 text-xs">
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    <span className="h-2 w-2 rounded-full bg-blue-600" />
                    {summary.googleFormLeads} Google Call / Form Leads
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    {summary.websiteLeads} Website GCLID Leads
                  </span>
                </div>
                <Link
                  href="/dashboard/leads"
                  className="font-bold text-blue-600 hover:text-blue-700 hover:underline"
                >
                  Open Leads CRM →
                </Link>
              </div>
            </div>
          </div>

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
                    Real-time ad spend velocity across standard financial windows ({spending.primaryCurrency})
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

          {/* 6 Interactive Recharts Studio Visualizations */}
          <GoogleAdsPerformanceCharts
            series={dailySeries}
            campaignSpending={spending?.campaignSpending || []}
            currencyCode={summary.primaryCurrency}
          />
        </>
      ) : combined ? (
        /* Combined Google Ads + Meta Ads View */
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <BentoKpiCard
              label="Combined Ad Spend"
              value={formatCurrency(
                combined.totals.spend,
                combined.primaryCurrency
              )}
              badge={combined.primaryCurrency}
              subtitle={`Google ${formatCurrency(combined.platformBreakdown.googleAds.spend, combined.primaryCurrency)} · Meta ${formatCurrency(combined.platformBreakdown.metaAds.spend, combined.primaryCurrency)}`}
              icon={<IconDollar className="h-4 w-4" />}
              tone="blue"
            />
            <BentoKpiCard
              label="Total Impressions"
              value={formatNumber(combined.totals.impressions)}
              badge={`CTR ${formatPercent(combined.totals.ctr)}`}
              subtitle="Cross-platform visibility"
              icon={<IconEye className="h-4 w-4" />}
              tone="indigo"
            />
            <BentoKpiCard
              label="Total Clicks"
              value={formatNumber(combined.totals.clicks)}
              badge={`${formatPercent(combined.totals.ctr)} CTR`}
              subtitle={`Google ${formatNumber(combined.platformBreakdown.googleAds.clicks)} · Meta ${formatNumber(combined.platformBreakdown.metaAds.clicks)}`}
              icon={<IconClick className="h-4 w-4" />}
              tone="sky"
            />
            <BentoKpiCard
              label="Total Verified Leads"
              value={formatNumber(combined.totals.leads)}
              badge="CRM Records"
              subtitle={`Google ${combined.platformBreakdown.googleAds.leads} · Meta ${combined.platformBreakdown.metaAds.leads}`}
              icon={<IconLeads className="h-4 w-4" />}
              tone="amber"
            />
            <BentoKpiCard
              label="Blended Cost / Lead"
              value={formatCurrency(
                combined.totals.costPerLead,
                combined.primaryCurrency
              )}
              badge="CPL"
              subtitle="Total Spend / Stored Leads"
              icon={<IconCheckCircle className="h-4 w-4" />}
              tone="emerald"
            />
          </div>

          {/* Platform-Specific Conversion Cards (Strictly Separated) */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-blue-200/80 bg-white p-6 shadow-card">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50">
                    <IconGoogle className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-xs font-extrabold uppercase tracking-wider text-blue-700">
                      Google Ads — Platform Attribution
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Kept separate from Meta objective results
                    </div>
                  </div>
                </div>
                <span className="rounded-lg bg-blue-50 px-2.5 py-1 font-mono text-xs font-bold text-blue-700 tabular-nums">
                  {formatCurrency(
                    combined.platformBreakdown.googleAds.spend,
                    combined.primaryCurrency
                  )}
                </span>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4">
                <div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    Google Conversions
                  </div>
                  <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                    {formatNumber(
                      combined.platformBreakdown.googleAds
                        .platformReportedConversions,
                      2
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    CPA:{' '}
                    {formatCurrency(
                      combined.platformBreakdown.googleAds
                        .costPerPlatformConversion,
                      combined.primaryCurrency
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    Verified CRM Leads
                  </div>
                  <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                    {combined.platformBreakdown.googleAds.leads}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    CPL:{' '}
                    {formatCurrency(
                      combined.platformBreakdown.googleAds.costPerLead,
                      combined.primaryCurrency
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-purple-200/80 bg-white p-6 shadow-card">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
                    <IconMeta className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-xs font-extrabold uppercase tracking-wider text-purple-700">
                      Meta Ads — Platform Attribution
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Kept separate from Google conversion actions
                    </div>
                  </div>
                </div>
                <span className="rounded-lg bg-purple-50 px-2.5 py-1 font-mono text-xs font-bold text-purple-700 tabular-nums">
                  {formatCurrency(
                    combined.platformBreakdown.metaAds.spend,
                    combined.primaryCurrency
                  )}
                </span>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4">
                <div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    Meta Objective Results
                  </div>
                  <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                    {formatNumber(
                      combined.platformBreakdown.metaAds.platformReportedResults,
                      2
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    Cost / Result:{' '}
                    {formatCurrency(
                      combined.platformBreakdown.metaAds.costPerPlatformResult,
                      combined.primaryCurrency
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    Verified CRM Leads
                  </div>
                  <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                    {combined.platformBreakdown.metaAds.leads}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    CPL:{' '}
                    {formatCurrency(
                      combined.platformBreakdown.metaAds.costPerLead,
                      combined.primaryCurrency
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <CombinedDailySpendChart
            data={combined.dailySpend}
            currencyCode={combined.primaryCurrency}
          />

          {/* Dealership-wise Performance Breakdown */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Dealership-wise Advertising Performance
                </h3>
                <p className="text-xs text-slate-500">
                  Side-by-side expenditure and verified lead generation per account
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-6 py-3.5">Dealership / Account</th>
                    <th className="px-4 py-3.5 text-right">Google Spend</th>
                    <th className="px-4 py-3.5 text-right">Meta Spend</th>
                    <th className="px-4 py-3.5 text-right">Total Spend</th>
                    <th className="px-4 py-3.5 text-right">Impressions</th>
                    <th className="px-4 py-3.5 text-right">Clicks</th>
                    <th className="px-4 py-3.5 text-right">Google Leads</th>
                    <th className="px-4 py-3.5 text-right">Meta Leads</th>
                    <th className="px-4 py-3.5 text-right">Total Leads</th>
                    <th className="px-6 py-3.5 text-right">Cost / Lead</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {combined.dealershipPerformance.length === 0 ? (
                    <tr>
                      <td
                        colSpan={10}
                        className="px-6 py-10 text-center text-slate-400"
                      >
                        No dealerships configured yet.
                      </td>
                    </tr>
                  ) : (
                    combined.dealershipPerformance.map((d) => (
                      <tr
                        key={d.dealerId}
                        className="transition hover:bg-slate-50/80"
                      >
                        <td className="px-6 py-3.5 font-bold text-slate-900">
                          {d.dealerName}
                        </td>
                        <td className="px-4 py-3.5 text-right text-slate-600">
                          {formatCurrency(d.googleSpend, d.currencyCode)}
                        </td>
                        <td className="px-4 py-3.5 text-right text-slate-600">
                          {formatCurrency(d.metaSpend, d.currencyCode)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold text-slate-900">
                          {formatCurrency(d.totalSpend, d.currencyCode)}
                        </td>
                        <td className="px-4 py-3.5 text-right text-slate-600">
                          {formatNumber(d.impressions)}
                        </td>
                        <td className="px-4 py-3.5 text-right text-slate-600">
                          {formatNumber(d.clicks)}
                        </td>
                        <td className="px-4 py-3.5 text-right text-slate-700">
                          {d.googleLeads}
                        </td>
                        <td className="px-4 py-3.5 text-right text-slate-700">
                          {d.metaLeads}
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold text-emerald-700">
                          {d.totalLeads}
                        </td>
                        <td className="px-6 py-3.5 text-right font-semibold text-slate-800">
                          {formatCurrency(d.costPerLead, d.currencyCode)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Cross-Platform Campaign Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
            <div className="border-b border-slate-100 px-6 py-4">
              <h3 className="text-sm font-bold text-slate-900">
                Cross-Platform Campaign Breakdown
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-6 py-3.5">Platform</th>
                    <th className="px-4 py-3.5">Dealership</th>
                    <th className="px-4 py-3.5">Campaign</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5 text-right">Impressions</th>
                    <th className="px-4 py-3.5 text-right">Clicks</th>
                    <th className="px-4 py-3.5 text-right">Spend</th>
                    <th className="px-4 py-3.5 text-right">CRM Leads</th>
                    <th className="px-4 py-3.5 text-right">Cost / Lead</th>
                    <th className="px-6 py-3.5 text-right">
                      Platform Metric
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {combined.campaigns.length === 0 ? (
                    <tr>
                      <td
                        colSpan={10}
                        className="px-6 py-10 text-center text-slate-400"
                      >
                        No campaigns recorded for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    combined.campaigns.map((c, idx) => (
                      <tr
                        key={`${c.platform}-${c.campaignId}-${idx}`}
                        className="transition hover:bg-slate-50/80"
                      >
                        <td className="px-6 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              c.platform === 'google_ads'
                                ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/60'
                                : 'bg-purple-50 text-purple-700 ring-1 ring-purple-200/60'
                            }`}
                          >
                            {c.platform === 'google_ads' ? (
                              <IconGoogle className="h-3 w-3" />
                            ) : (
                              <IconMeta className="h-3 w-3" />
                            )}
                            {c.platform === 'google_ads'
                              ? 'Google Ads'
                              : 'Meta Ads'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-medium text-slate-700">
                          {c.dealerName}
                        </td>
                        <td className="px-4 py-3.5 font-bold text-slate-900">
                          {c.campaignName}
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700">
                            {c.status}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-right text-slate-600">
                          {formatNumber(c.impressions)}
                        </td>
                        <td className="px-4 py-3.5 text-right text-slate-600">
                          {formatNumber(c.clicks)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold text-slate-900">
                          {formatCurrency(c.spend, c.currencyCode)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold text-amber-700">
                          {c.leads}
                        </td>
                        <td className="px-4 py-3.5 text-right text-slate-700">
                          {formatCurrency(c.costPerLead, c.currencyCode)}
                        </td>
                        <td className="px-6 py-3.5 text-right text-slate-700">
                          <span className="font-bold">
                            {formatNumber(c.platformSpecificConversions, 2)}
                          </span>{' '}
                          <span className="text-[10px] text-slate-400">
                            {c.platform === 'google_ads' ? 'conv.' : 'results'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function BentoKpiCard({
  label,
  value,
  badge,
  subtitle,
  icon,
  tone,
}: {
  label: string;
  value: string;
  badge: string;
  subtitle: string;
  icon: React.ReactNode;
  tone: 'blue' | 'indigo' | 'sky' | 'emerald' | 'slate' | 'rose' | 'amber';
}) {
  const toneStyles: Record<
    typeof tone,
    { iconBg: string; badgeBg: string; topBar: string }
  > = {
    blue: {
      iconBg: 'bg-blue-50 text-blue-600 ring-blue-200/60',
      badgeBg: 'bg-blue-50 text-blue-700',
      topBar: 'from-blue-600 to-indigo-500',
    },
    indigo: {
      iconBg: 'bg-indigo-50 text-indigo-600 ring-indigo-200/60',
      badgeBg: 'bg-indigo-50 text-indigo-700',
      topBar: 'from-indigo-500 to-purple-500',
    },
    sky: {
      iconBg: 'bg-sky-50 text-sky-600 ring-sky-200/60',
      badgeBg: 'bg-sky-50 text-sky-700',
      topBar: 'from-sky-500 to-blue-500',
    },
    emerald: {
      iconBg: 'bg-emerald-50 text-emerald-600 ring-emerald-200/60',
      badgeBg: 'bg-emerald-50 text-emerald-700',
      topBar: 'from-emerald-500 to-teal-500',
    },
    slate: {
      iconBg: 'bg-slate-100 text-slate-700 ring-slate-200/80',
      badgeBg: 'bg-slate-100 text-slate-700',
      topBar: 'from-slate-600 to-slate-800',
    },
    rose: {
      iconBg: 'bg-rose-50 text-rose-600 ring-rose-200/60',
      badgeBg: 'bg-rose-50 text-rose-700',
      topBar: 'from-rose-500 to-pink-500',
    },
    amber: {
      iconBg: 'bg-amber-50 text-amber-600 ring-amber-200/60',
      badgeBg: 'bg-amber-50 text-amber-800',
      topBar: 'from-amber-500 to-orange-500',
    },
  };

  const st = toneStyles[tone];

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card transition hover:-translate-y-0.5 hover:shadow-card-hover">
      <div
        className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${st.topBar} opacity-80`}
      />
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
          {label}
        </span>
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ${st.iconBg}`}
        >
          {icon}
        </div>
      </div>

      <div className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums">
        {value}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-medium text-slate-500">
          {subtitle}
        </span>
        <span
          className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${st.badgeBg}`}
        >
          {badge}
        </span>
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
      className={`rounded-xl p-3.5 transition ${
        highlighted
          ? 'bg-gradient-to-br from-blue-600 to-indigo-600 shadow-glow-blue ring-1 ring-white/20'
          : 'border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.07]'
      }`}
    >
      <div
        className={`text-[11px] font-semibold ${
          highlighted ? 'text-blue-100' : 'text-slate-400'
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
