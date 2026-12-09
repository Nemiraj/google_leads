'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useDashboard } from '@/components/layout/DashboardContext';
import {
  IconAlertTriangle,
  IconBuilding,
  IconCheckCircle,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconClose,
  IconDownload,
  IconGoogle,
  IconKey,
  IconLeads,
  IconMail,
  IconPhoneCall,
  IconPlus,
  IconSearch,
} from '@/components/ui/Icons';
import { formatNumber } from '@/lib/format';
import type {
  CampaignPerformanceRow,
  GoogleAdsLeadRow,
  LeadStatus,
} from '@/types/ads';

const LEAD_STATUSES: LeadStatus[] = [
  'New',
  'Contacted',
  'Qualified',
  'Converted',
  'Lost',
];

const STATUS_STYLE_MAP: Record<
  LeadStatus,
  { pill: string; select: string; dot: string }
> = {
  New: {
    pill: 'border-blue-200 bg-blue-50 text-blue-700',
    select: 'border-blue-200 bg-blue-50/90 text-blue-800 focus:border-blue-500',
    dot: 'bg-blue-500',
  },
  Contacted: {
    pill: 'border-amber-200 bg-amber-50 text-amber-700',
    select:
      'border-amber-200 bg-amber-50/90 text-amber-800 focus:border-amber-500',
    dot: 'bg-amber-500',
  },
  Qualified: {
    pill: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    select:
      'border-indigo-200 bg-indigo-50/90 text-indigo-800 focus:border-indigo-500',
    dot: 'bg-indigo-500',
  },
  Converted: {
    pill: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    select:
      'border-emerald-200 bg-emerald-50/90 text-emerald-800 focus:border-emerald-500',
    dot: 'bg-emerald-500',
  },
  Lost: {
    pill: 'border-slate-200 bg-slate-100 text-slate-600',
    select:
      'border-slate-200 bg-slate-100/90 text-slate-700 focus:border-slate-400',
    dot: 'bg-slate-400',
  },
};

function getInitials(name: string | null | undefined): string {
  const clean = (name || '').trim();
  if (!clean) return 'CL';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function isCallExtensionLead(lead: GoogleAdsLeadRow): boolean {
  return (
    lead.leadSource === 'google_lead_form' &&
    Boolean(
      lead.leadFormName?.toLowerCase().includes('call') ||
        lead.vehicle?.toLowerCase().includes('phone call')
    )
  );
}

export default function GoogleAdsLeadsPage() {
  const {
    user,
    dealers,
    accounts,
    selectedDealerId,
    buildFilterQueryString,
    refreshVersion,
  } = useDashboard();

  const canEditLeads = ['super_admin', 'dealer_admin', 'analyst'].includes(
    user.role
  );

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [leadSource, setLeadSource] = useState('all');
  const [leadStatus, setLeadStatus] = useState('all');
  const [campaignFilter, setCampaignFilter] = useState('all');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [campaignsList, setCampaignsList] = useState<CampaignPerformanceRow[]>(
    []
  );
  const [leads, setLeads] = useState<GoogleAdsLeadRow[]>([]);
  const [resolvedRange, setResolvedRange] = useState<{
    startDate: string;
    endDate: string;
    timezone: string;
  } | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedOnceRef = useRef(false);

  const [selectedLead, setSelectedLead] = useState<GoogleAdsLeadRow | null>(
    null
  );
  const [notesDraft, setNotesDraft] = useState('');
  const [savingLeadId, setSavingLeadId] = useState<number | null>(null);
  const [notesSavedToast, setNotesSavedToast] = useState(false);

  // Modals: New Website Lead + Website/Webhook Setup Guide
  const [showAddModal, setShowAddModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [formDealerId, setFormDealerId] = useState('');
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formVehicle, setFormVehicle] = useState('');
  const [formCampaignId, setFormCampaignId] = useState('');
  const [formCampaignSource, setFormCampaignSource] = useState('google_cpc');
  const [formLandingPage, setFormLandingPage] = useState('');
  const [formGclid, setFormGclid] = useState('');
  const [formGbraid, setFormGbraid] = useState('');
  const [formWbraid, setFormWbraid] = useState('');
  const [formConsent, setFormConsent] = useState(true);
  const [formAdConsent, setFormAdConsent] = useState(true);
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [localReloadTick, setLocalReloadTick] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // Load campaigns dropdown for campaign filtering
  useEffect(() => {
    async function fetchCampaignOptions() {
      try {
        const qs = buildFilterQueryString({ pageSize: 100 });
        const res = await fetch(`/api/google-ads/campaigns?${qs}`, {
          cache: 'no-store',
        });
        const json = await res.json();
        if (res.ok && json.success) {
          setCampaignsList(json.campaigns || []);
        }
      } catch {
        // Ignore dropdown load errors
      }
    }
    void fetchCampaignOptions();
  }, [buildFilterQueryString, refreshVersion]);

  useEffect(() => {
    let active = true;
    async function loadLeads() {
      if (!hasLoadedOnceRef.current) {
        setLoading(true);
      }
      setError(null);
      try {
        const qs = buildFilterQueryString({
          search: debouncedSearch || undefined,
          leadSource: leadSource !== 'all' ? leadSource : undefined,
          leadStatus: leadStatus !== 'all' ? leadStatus : undefined,
          campaignId: campaignFilter !== 'all' ? campaignFilter : undefined,
          page,
          pageSize,
        });

        const res = await fetch(`/api/google-ads/leads?${qs}`, {
          cache: 'no-store',
        });
        const json = await res.json();
        if (!active) return;

        if (!res.ok || !json.success) {
          throw new Error(json?.error?.message || 'Failed to fetch leads.');
        }

        setLeads(json.leads || []);
        setResolvedRange(json.dateRange || null);
        setTotalCount(json.pagination?.total || 0);
        setTotalPages(json.pagination?.totalPages || 1);
        hasLoadedOnceRef.current = true;
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Error loading leads.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadLeads();
    return () => {
      active = false;
    };
  }, [
    buildFilterQueryString,
    debouncedSearch,
    leadSource,
    leadStatus,
    campaignFilter,
    page,
    refreshVersion,
    localReloadTick,
  ]);

  async function handleStatusChange(leadId: number, newStatus: LeadStatus) {
    setSavingLeadId(leadId);
    try {
      const res = await fetch(`/api/google-ads/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadStatus: newStatus }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setLeads((prev) =>
          prev.map((l) =>
            l.id === leadId ? { ...l, leadStatus: newStatus } : l
          )
        );
        if (selectedLead?.id === leadId) {
          setSelectedLead({ ...selectedLead, leadStatus: newStatus });
        }
      }
    } finally {
      setSavingLeadId(null);
    }
  }

  async function handleSaveNotes() {
    if (!selectedLead) return;
    setSavingLeadId(selectedLead.id);
    setNotesSavedToast(false);
    try {
      const res = await fetch(`/api/google-ads/leads/${selectedLead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: notesDraft }),
      });
      if (res.ok) {
        setLeads((prev) =>
          prev.map((l) =>
            l.id === selectedLead.id ? { ...l, notes: notesDraft } : l
          )
        );
        setSelectedLead({ ...selectedLead, notes: notesDraft });
        setNotesSavedToast(true);
        setTimeout(() => setNotesSavedToast(false), 2500);
      }
    } finally {
      setSavingLeadId(null);
    }
  }

  function handleExportCsv() {
    const qs = buildFilterQueryString({
      search: debouncedSearch || undefined,
      leadSource: leadSource !== 'all' ? leadSource : undefined,
      leadStatus: leadStatus !== 'all' ? leadStatus : undefined,
      campaignId: campaignFilter !== 'all' ? campaignFilter : undefined,
      format: 'csv',
    });
    window.location.href = `/api/google-ads/leads?${qs}`;
  }

  async function handleCreateWebsiteLead(e: React.FormEvent) {
    e.preventDefault();
    setFormSubmitting(true);
    setFormMessage(null);

    try {
      const targetDealer =
        formDealerId ||
        (selectedDealerId !== 'all'
          ? selectedDealerId
          : dealers[0]
            ? String(dealers[0].id)
            : '');

      const res = await fetch('/api/google-ads/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dealerId: Number(targetDealer),
          customerName: formName,
          phone: formPhone,
          email: formEmail || null,
          vehicle: formVehicle || null,
          campaignId: formCampaignId || null,
          campaignSource: formCampaignSource || 'google_cpc',
          landingPage: formLandingPage || null,
          gclid: formGclid || null,
          gbraid: formGbraid || null,
          wbraid: formWbraid || null,
          consentGranted: formConsent,
          adTrackingConsent: formAdConsent,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        setFormMessage(json?.error?.message || 'Failed to save lead.');
        return;
      }

      setShowAddModal(false);
      setFormName('');
      setFormPhone('');
      setFormEmail('');
      setFormVehicle('');
      setFormGclid('');
      setFormGbraid('');
      setFormWbraid('');
      setLocalReloadTick((t) => t + 1);
    } catch {
      setFormMessage('Network error submitting website lead.');
    } finally {
      setFormSubmitting(false);
    }
  }

  const statusCountsOnPage = useMemo(() => {
    const map: Record<string, number> = {
      New: 0,
      Contacted: 0,
      Qualified: 0,
      Converted: 0,
      Lost: 0,
    };
    let googleCount = 0;
    let webCount = 0;
    for (const l of leads) {
      map[l.leadStatus] = (map[l.leadStatus] || 0) + 1;
      if (l.leadSource === 'google_lead_form') googleCount += 1;
      else webCount += 1;
    }
    return { map, googleCount, webCount };
  }, [leads]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Executive Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md">
            <IconLeads className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                Lead Attribution &amp; CRM Pipeline
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 tabular-nums">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {formatNumber(totalCount)} Verified Leads
              </span>
              {resolvedRange && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
                  <IconClock className="h-3 w-3 text-slate-400" />
                  {resolvedRange.startDate === resolvedRange.endDate
                    ? resolvedRange.startDate
                    : `${resolvedRange.startDate} → ${resolvedRange.endDate}`}{' '}
                  · {resolvedRange.timezone}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500 sm:text-sm">
              Deduplicated Google Ads Call Extensions, Lead Form Assets, and website GCLID / GBRAID / WBRAID inquiries.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {user.role === 'super_admin' && (
            <button
              type="button"
              onClick={() => setShowGuideModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
            >
              <IconKey className="h-3.5 w-3.5 text-slate-500" />
              Webhook &amp; Intake API
            </button>
          )}
          {canEditLeads && dealers.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setFormDealerId(
                  selectedDealerId !== 'all'
                    ? selectedDealerId
                    : String(dealers[0]?.id || '')
                );
                setFormMessage(null);
                setShowAddModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-glow-blue transition hover:from-blue-500 hover:to-indigo-500 active:scale-[0.99]"
            >
              <IconPlus className="h-3.5 w-3.5" />
              Record Website Lead
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
          >
            <IconDownload className="h-3.5 w-3.5 text-slate-500" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Pipeline Stage Pills + Filter Command Bar */}
      <div className="space-y-3.5 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
        {/* Pipeline Status Pills */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setLeadStatus('all');
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                leadStatus === 'all'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'border border-slate-200/80 bg-slate-50 text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              All Stages
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  leadStatus === 'all'
                    ? 'bg-white/15 text-white'
                    : 'bg-slate-200/70 text-slate-700'
                }`}
              >
                {formatNumber(totalCount)}
              </span>
            </button>

            {LEAD_STATUSES.map((st) => {
              const active = leadStatus === st;
              const style = STATUS_STYLE_MAP[st];
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setLeadStatus(st);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? `${style.pill} ring-2 ring-slate-900/5 shadow-sm`
                      : 'border-slate-200/80 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${style.dot}`} />
                  {st}
                  {leadStatus === 'all' && leads.length > 0 && (
                    <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                      {statusCountsOnPage.map[st] || 0}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-blue-500" />
              {statusCountsOnPage.googleCount} Google Ads
            </span>
            <span>•</span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              {statusCountsOnPage.webCount} Website
            </span>
          </div>
        </div>

        {/* Search & Attribute Filters */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:max-w-sm">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search caller, phone, email, inquiry..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-9 pr-8 text-xs font-medium text-slate-900 placeholder:text-slate-400 transition focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-600"
                aria-label="Clear search"
              >
                <IconClose className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={leadSource}
            onChange={(e) => {
              setLeadSource(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-700 transition focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
          >
            <option value="all">All Lead Sources</option>
            <option value="google_lead_form">Google Ads (Calls &amp; Forms)</option>
            <option value="website_form">Dealership Website Form</option>
          </select>

          <select
            value={campaignFilter}
            onChange={(e) => {
              setCampaignFilter(e.target.value);
              setPage(1);
            }}
            className="max-w-xs rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-700 transition focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
          >
            <option value="all">All Campaigns</option>
            {campaignsList.map((c) => (
              <option key={`${c.accountId}-${c.campaignId}`} value={c.campaignId}>
                {c.campaignName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-rose-200 bg-rose-50/90 px-4 py-3 text-xs font-medium text-rose-800">
          <IconAlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* CRM Leads Data Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-5 py-3.5">Customer / Caller</th>
                <th className="px-3 py-3.5">Contact</th>
                <th className="px-3 py-3.5">Inquiry &amp; Location</th>
                <th className="px-3 py-3.5">Source &amp; Attribution</th>
                <th className="px-3 py-3.5">Campaign</th>
                <th className="px-3 py-3.5">Submitted</th>
                <th className="px-5 py-3.5">Pipeline Stage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 rounded-full bg-slate-200/80" />
                        <div>
                          <div className="h-3.5 w-32 rounded bg-slate-200/80" />
                          <div className="mt-1.5 h-2.5 w-20 rounded bg-slate-100" />
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-4">
                      <div className="h-3.5 w-28 rounded bg-slate-100" />
                      <div className="mt-1.5 h-2.5 w-24 rounded bg-slate-100" />
                    </td>
                    <td className="px-3 py-4">
                      <div className="h-3.5 w-32 rounded bg-slate-100" />
                      <div className="mt-1.5 h-2.5 w-24 rounded bg-slate-100" />
                    </td>
                    <td className="px-3 py-4">
                      <div className="h-5 w-28 rounded-full bg-slate-100" />
                    </td>
                    <td className="px-3 py-4">
                      <div className="h-3.5 w-36 rounded bg-slate-100" />
                    </td>
                    <td className="px-3 py-4">
                      <div className="h-3.5 w-28 rounded bg-slate-100" />
                    </td>
                    <td className="px-5 py-4">
                      <div className="h-7 w-24 rounded-lg bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-16 text-center">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                      <IconLeads className="h-5 w-5" />
                    </div>
                    <div className="mt-3 text-sm font-semibold text-slate-700">
                      No lead records match your filters
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Try clearing the stage or search filter, or widen the reporting date range above.
                    </p>
                  </td>
                </tr>
              ) : (
                leads.map((lead) => {
                  const callLead = isCallExtensionLead(lead);
                  const statusStyle = STATUS_STYLE_MAP[lead.leadStatus];

                  return (
                    <tr
                      key={lead.id}
                      onClick={() => {
                        setSelectedLead(lead);
                        setNotesDraft(lead.notes || '');
                        setNotesSavedToast(false);
                      }}
                      className="group cursor-pointer transition-colors hover:bg-blue-50/35"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                              callLead
                                ? 'bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200/80'
                                : lead.leadSource === 'google_lead_form'
                                  ? 'bg-blue-50 text-blue-600 ring-1 ring-blue-200/80'
                                  : 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/80'
                            }`}
                          >
                            {callLead ? (
                              <IconPhoneCall className="h-4 w-4" />
                            ) : (
                              getInitials(lead.customerName)
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900 transition-colors group-hover:text-blue-600">
                              {lead.customerName || 'Unnamed Lead'}
                            </div>
                            <div className="font-mono text-[10px] text-slate-400">
                              #{lead.externalLeadId?.slice(0, 14) || lead.id}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td
                        className="px-3 py-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {lead.phone ? (
                          <a
                            href={`tel:${lead.phone}`}
                            className="inline-flex items-center gap-1.5 font-semibold text-slate-800 tabular-nums hover:text-blue-600"
                          >
                            <IconPhoneCall className="h-3.5 w-3.5 text-slate-400" />
                            {lead.phone}
                          </a>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {lead.email ? (
                            <a
                              href={`mailto:${lead.email}`}
                              className="inline-flex items-center gap-1 hover:text-blue-600"
                            >
                              <IconMail className="h-3 w-3 text-slate-400" />
                              <span className="max-w-[170px] truncate">
                                {lead.email}
                              </span>
                            </a>
                          ) : (
                            <span className="text-slate-400">No email</span>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-3.5">
                        <div className="font-semibold text-slate-900">
                          {lead.vehicle || 'General Inquiry'}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                          <IconBuilding className="h-3 w-3 shrink-0 text-slate-400" />
                          <span className="max-w-[190px] truncate">
                            {lead.accountName
                              ? `${lead.dealerName}`
                              : lead.dealerName}
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-3.5">
                        {callLead ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200/80 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                            <IconPhoneCall className="h-3 w-3" />
                            Google Call Lead
                          </span>
                        ) : lead.leadSource === 'google_lead_form' ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200/80 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                            <IconGoogle className="h-3 w-3" />
                            Google Lead Form
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Website Form
                          </span>
                        )}

                        {(lead.gclid || lead.gbraid || lead.wbraid) && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {lead.gclid && (
                              <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-600">
                                GCLID
                              </span>
                            )}
                            {lead.gbraid && (
                              <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-600">
                                GBRAID
                              </span>
                            )}
                            {lead.wbraid && (
                              <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-600">
                                WBRAID
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3.5 text-slate-700">
                        <div className="max-w-[190px] truncate font-medium text-slate-800">
                          {lead.campaignName || lead.campaignSource || '—'}
                        </div>
                        {lead.leadFormName && (
                          <div className="mt-0.5 max-w-[190px] truncate text-[11px] text-slate-400">
                            {lead.leadFormName}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3.5 text-slate-600 tabular-nums">
                        <div className="inline-flex items-center gap-1 font-medium text-slate-700">
                          <IconClock className="h-3 w-3 text-slate-400" />
                          {lead.submittedAt.slice(0, 10)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {lead.submittedAt.slice(11, 16)}
                        </div>
                      </td>

                      <td
                        className="px-5 py-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canEditLeads ? (
                          <select
                            disabled={savingLeadId === lead.id}
                            value={lead.leadStatus}
                            onChange={(e) =>
                              void handleStatusChange(
                                lead.id,
                                e.target.value as LeadStatus
                              )
                            }
                            className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold shadow-sm transition focus:outline-none focus:ring-2 focus:ring-blue-500/15 disabled:opacity-50 ${statusStyle.select}`}
                          >
                            {LEAD_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${statusStyle.pill}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${statusStyle.dot}`}
                            />
                            {lead.leadStatus}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 text-xs text-slate-600">
          <div>
            Showing page{' '}
            <strong className="font-semibold text-slate-900 tabular-nums">
              {page}
            </strong>{' '}
            of{' '}
            <strong className="font-semibold text-slate-900 tabular-nums">
              {totalPages}
            </strong>{' '}
            <span className="text-slate-400">•</span>{' '}
            <span className="tabular-nums">{formatNumber(totalCount)}</span> leads
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <IconChevronLeft className="h-3.5 w-3.5" />
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
              <IconChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Right Slide-Over Lead CRM Detail Drawer */}
      {selectedLead && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-sm animate-fade-in"
          onClick={() => setSelectedLead(null)}
        >
          <div
            className="relative flex h-full w-full max-w-xl flex-col overflow-hidden bg-white shadow-2xl animate-slide-in-right"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Dark Obsidian Drawer Header */}
            <div className="border-b border-slate-200/80 bg-slate-950 px-6 py-5 text-white">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-sm font-extrabold text-blue-300 ring-1 ring-white/15">
                    {isCallExtensionLead(selectedLead) ? (
                      <IconPhoneCall className="h-5 w-5" />
                    ) : (
                      getInitials(selectedLead.customerName)
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-lg font-extrabold tracking-tight text-white">
                        {selectedLead.customerName || 'Lead Details'}
                      </h2>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                          STATUS_STYLE_MAP[selectedLead.leadStatus].pill
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            STATUS_STYLE_MAP[selectedLead.leadStatus].dot
                          }`}
                        />
                        {selectedLead.leadStatus}
                      </span>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                      <IconBuilding className="h-3.5 w-3.5 text-blue-400" />
                      <span className="font-medium text-slate-200">
                        {selectedLead.dealerName}
                      </span>
                      <span>•</span>
                      <span className="tabular-nums">
                        {selectedLead.submittedAt} UTC
                      </span>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedLead(null)}
                  className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:bg-white/10 hover:text-white"
                  aria-label="Close lead drawer"
                >
                  <IconClose className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              {/* Quick Pipeline Stage Bar */}
              {canEditLeads && (
                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                  <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Pipeline Stage Progression
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {LEAD_STATUSES.map((st) => {
                      const active = selectedLead.leadStatus === st;
                      const style = STATUS_STYLE_MAP[st];
                      return (
                        <button
                          key={st}
                          type="button"
                          disabled={savingLeadId === selectedLead.id}
                          onClick={() =>
                            void handleStatusChange(selectedLead.id, st)
                          }
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                            active
                              ? `${style.pill} shadow-sm`
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${style.dot}`}
                          />
                          {st}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Contact & Inquiry Grid */}
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
                    <IconPhoneCall className="h-3.5 w-3.5" />
                    Phone Number
                  </div>
                  <div className="mt-1 font-bold text-slate-900 tabular-nums">
                    {selectedLead.phone || '—'}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
                    <IconMail className="h-3.5 w-3.5" />
                    Email Address
                  </div>
                  <div className="mt-1 truncate font-bold text-slate-900">
                    {selectedLead.email || '—'}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm">
                  <div className="text-[11px] font-semibold text-slate-400">
                    Inquiry / Service / Vehicle
                  </div>
                  <div className="mt-1 font-bold text-slate-900">
                    {selectedLead.vehicle || 'General Inquiry'}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm">
                  <div className="text-[11px] font-semibold text-slate-400">
                    Attributed Campaign
                  </div>
                  <div className="mt-1 truncate font-bold text-slate-900">
                    {selectedLead.campaignName || selectedLead.campaignId || '—'}
                  </div>
                </div>
              </div>

              {/* Attribution & Privacy Consent Audit */}
              <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Attribution &amp; Privacy Consent Audit
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    ID #{selectedLead.externalLeadId || selectedLead.id}
                  </span>
                </div>

                <div className="flex flex-wrap gap-3 pt-0.5">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                    <IconCheckCircle
                      className={`h-3.5 w-3.5 ${
                        selectedLead.consentGranted
                          ? 'text-emerald-500'
                          : 'text-slate-300'
                      }`}
                    />
                    PII Consent:{' '}
                    <strong>{selectedLead.consentGranted ? 'Granted' : 'No'}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                    <IconCheckCircle
                      className={`h-3.5 w-3.5 ${
                        selectedLead.adTrackingConsent
                          ? 'text-emerald-500'
                          : 'text-slate-300'
                      }`}
                    />
                    Ad Click ID:{' '}
                    <strong>
                      {selectedLead.adTrackingConsent ? 'Granted' : 'No'}
                    </strong>
                  </span>
                </div>

                {selectedLead.gclid && (
                  <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 break-all font-mono text-[11px] text-slate-600">
                    <span className="font-bold text-slate-800">GCLID:</span>{' '}
                    {selectedLead.gclid}
                  </div>
                )}
                {selectedLead.gbraid && (
                  <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 break-all font-mono text-[11px] text-slate-600">
                    <span className="font-bold text-slate-800">GBRAID:</span>{' '}
                    {selectedLead.gbraid}
                  </div>
                )}
                {selectedLead.wbraid && (
                  <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 break-all font-mono text-[11px] text-slate-600">
                    <span className="font-bold text-slate-800">WBRAID:</span>{' '}
                    {selectedLead.wbraid}
                  </div>
                )}
                {selectedLead.landingPage && (
                  <div className="break-all text-[11px] text-slate-600">
                    <span className="font-semibold text-slate-700">
                      Landing Page:
                    </span>{' '}
                    {selectedLead.landingPage}
                  </div>
                )}
              </div>

              {/* Qualifying Answers / Call View Telemetry */}
              {selectedLead.customFields &&
                Object.keys(selectedLead.customFields).length > 0 && (
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-4 text-xs shadow-sm">
                    <div className="mb-2.5 text-xs font-bold text-slate-800">
                      Lead Form &amp; Call Telemetry Details
                    </div>
                    <div className="divide-y divide-slate-100">
                      {Object.entries(selectedLead.customFields).map(
                        ([q, a]) => (
                          <div
                            key={q}
                            className="flex items-center justify-between gap-4 py-2"
                          >
                            <span className="text-slate-500">{q}</span>
                            <span className="text-right font-semibold text-slate-900">
                              {a}
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  </div>
                )}

              {/* Follow-up Notes Editor */}
              {canEditLeads && (
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                  <div className="mb-2 flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">
                      Follow-up &amp; Disposition Notes
                    </label>
                    {notesSavedToast && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                        <IconCheckCircle className="h-3.5 w-3.5" />
                        Saved
                      </span>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Record call outcome, appointment date, or follow-up steps..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs text-slate-900 placeholder:text-slate-400 transition focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                  <div className="mt-2.5 flex justify-end">
                    <button
                      type="button"
                      disabled={savingLeadId === selectedLead.id}
                      onClick={() => void handleSaveNotes()}
                      className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50"
                    >
                      {savingLeadId === selectedLead.id
                        ? 'Saving...'
                        : 'Save Notes'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Drawer Footer */}
            <div className="flex items-center justify-between border-t border-slate-200/80 bg-slate-50 px-6 py-3.5 text-xs text-slate-500">
              <span>
                Source:{' '}
                <strong className="text-slate-700">
                  {isCallExtensionLead(selectedLead)
                    ? 'Google Ads Call Extension'
                    : selectedLead.leadSource === 'google_lead_form'
                      ? 'Google Lead Form Asset'
                      : 'Website Direct Intake'}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setSelectedLead(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-1.5 font-semibold text-slate-700 shadow-sm transition hover:bg-slate-100"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Record Website Lead Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm animate-fade-in"
          onClick={() => setShowAddModal(false)}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xl animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Record Website Lead Submission
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Log a first-party inquiry with Google click-ID attribution.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-xl border border-slate-200 p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <IconClose className="h-4 w-4" />
              </button>
            </div>

            {formMessage && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                <IconAlertTriangle className="h-4 w-4 shrink-0" />
                <span>{formMessage}</span>
              </div>
            )}

            <form
              onSubmit={handleCreateWebsiteLead}
              className="space-y-3.5 text-xs"
            >
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Dealership / Location *
                </label>
                <select
                  required
                  value={formDealerId}
                  onChange={(e) => setFormDealerId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 font-medium text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                >
                  {dealers.map((d) => (
                    <option key={d.id} value={String(d.id)}>
                      {d.dealerName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Customer Name *
                  </label>
                  <input
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="Full name"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Mobile Number *
                  </label>
                  <input
                    required
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="+15550123456"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-slate-900 tabular-nums focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="customer@example.com"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Interested Vehicle / Service
                  </label>
                  <input
                    value={formVehicle}
                    onChange={(e) => setFormVehicle(e.target.value)}
                    placeholder="e.g. Dental Implant / SUV Hybrid"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Campaign ID (Optional)
                  </label>
                  <input
                    value={formCampaignId}
                    onChange={(e) => setFormCampaignId(e.target.value)}
                    placeholder="Google Campaign ID"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 font-mono text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Campaign Source
                  </label>
                  <input
                    value={formCampaignSource}
                    onChange={(e) => setFormCampaignSource(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Landing Page URL
                </label>
                <input
                  value={formLandingPage}
                  onChange={(e) => setFormLandingPage(e.target.value)}
                  placeholder="https://example.com/offers?gclid=..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    GCLID
                  </label>
                  <input
                    value={formGclid}
                    onChange={(e) => setFormGclid(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2 font-mono text-[11px] focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    GBRAID
                  </label>
                  <input
                    value={formGbraid}
                    onChange={(e) => setFormGbraid(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2 font-mono text-[11px] focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    WBRAID
                  </label>
                  <input
                    value={formWbraid}
                    onChange={(e) => setFormWbraid(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2 font-mono text-[11px] focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50 p-3.5">
                <label className="flex cursor-pointer items-center gap-2.5 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={formConsent}
                    onChange={(e) => setFormConsent(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    Customer granted personal contact consent (Required)
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={formAdConsent}
                    onChange={(e) => setFormAdConsent(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    Ad tracking consent granted (persists GCLID / GBRAID / WBRAID)
                  </span>
                </label>
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-5 py-2 font-semibold text-white shadow-glow-blue transition hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50"
                >
                  {formSubmitting ? 'Saving...' : 'Save Lead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Webhook & Website Lead Intake Setup Guide Modal */}
      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm animate-fade-in"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-6 text-xs shadow-2xl animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Real-Time Lead Intake Endpoints
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Connect Google Ads Lead Form Webhooks and first-party website forms directly to MySQL.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="rounded-xl border border-slate-200 p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <IconClose className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                A. Google Ads Lead Form Webhook (Near-Real-Time + 15m GAQL Backup)
              </h3>
              <p className="text-slate-600">
                In <strong>Google Ads → Lead Form Asset → Webhook Integration</strong>, paste the account URL below and set the matching secret key under{' '}
                <strong>Accounts &amp; Sync → Webhook Key</strong>:
              </p>
              <div className="space-y-2 rounded-xl bg-slate-950 p-4 font-mono text-[11px] text-slate-200">
                {accounts
                  .filter((a) => !a.isManagerAccount)
                  .map((a) => (
                    <div key={a.id} className="leading-relaxed">
                      <span className="text-slate-400">
                        # {a.accountName} ({a.formattedCustomerId})
                      </span>
                      <br />
                      <span className="text-emerald-400">POST</span>{' '}
                      {typeof window !== 'undefined'
                        ? window.location.origin
                        : ''}
                      /api/google-ads/leads/webhook?accountId={a.id}
                    </div>
                  ))}
                {accounts.filter((a) => !a.isManagerAccount).length === 0 && (
                  <div>
                    <span className="text-emerald-400">POST</span>{' '}
                    /api/google-ads/leads/webhook?accountId=&lt;ACCOUNT_ID&gt;
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                B. First-Party Website Form Intake API
              </h3>
              <p className="text-slate-600">
                When a visitor clicks a Google Ad (<code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">?gclid=...</code>) and submits an inquiry form on a dealership website, send an HTTP POST with your dealership&apos;s{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">X-Dealer-Api-Key</code>:
              </p>
              <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-200">
{`POST /api/google-ads/leads
Headers:
  Content-Type: application/json
  X-Dealer-Api-Key: dlr_<YOUR_DEALERSHIP_KEY>

Body:
{
  "dealerId": 1,
  "customerName": "Alex Rivera",
  "phone": "+15550192834",
  "email": "alex@example.com",
  "vehicle": "New Patient Consultation",
  "gclid": "EAIaIQobChMI...",
  "gbraid": null,
  "wbraid": null,
  "campaignId": "20948172635",
  "campaignSource": "google_cpc",
  "landingPage": "https://clinic.example.com/book?gclid=...",
  "consentGranted": true,
  "adTrackingConsent": true
}`}
              </pre>
            </div>

            <div className="flex justify-end border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white transition hover:bg-slate-800"
              >
                Close Guide
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
