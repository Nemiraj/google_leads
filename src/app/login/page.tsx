'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  IconAlertTriangle,
  IconCheckCircle,
  IconEye,
  IconEyeOff,
  IconGoogle,
  IconLock,
  IconShieldUsers,
  IconSparkles,
  IconUser,
} from '@/components/ui/Icons';

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/auth/session', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (data?.authenticated) {
          router.replace('/dashboard');
        }
      })
      .catch(() => {});
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });

      const payload = await response.json();
      if (!response.ok || !payload.success) {
        setErrorMessage(
          payload?.error?.message || 'Unable to sign in. Check your credentials.'
        );
        return;
      }

      router.push('/dashboard');
      router.refresh();
    } catch {
      setErrorMessage('Network or server error while signing in.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-white">
      {/* Left Architectural Brand Showcase (Desktop) */}
      <div className="relative hidden w-[52%] flex-col justify-between overflow-hidden bg-[#070D19] p-12 text-white lg:flex xl:p-16">
        {/* Ambient Mesh Glows */}
        <div className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-blue-600/25 blur-[110px]" />
        <div className="pointer-events-none absolute bottom-0 right-0 h-[28rem] w-[28rem] rounded-full bg-indigo-600/20 blur-[120px]" />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
            backgroundSize: '44px 44px',
          }}
        />

        {/* Brand Emblem */}
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 shadow-glow-blue">
            <IconSparkles className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="text-lg font-extrabold tracking-tight text-white">
              AdPulse <span className="text-blue-400">Intelligence</span>
            </div>
            <div className="text-xs font-medium text-slate-400">
              Google Ads &amp; Lead CRM Cloud
            </div>
          </div>
        </div>

        {/* Center Hero Value Proposition */}
        <div className="relative z-10 my-auto max-w-lg space-y-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-400/25 bg-blue-500/10 px-3.5 py-1.5 text-xs font-semibold text-blue-300">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
            Google Ads REST API v26 · Live Auto-Sync
          </div>

          <h1 className="text-4xl font-extrabold leading-[1.15] tracking-tight text-white xl:text-[2.65rem]">
            Every ad dollar, campaign &amp; inbound lead in one command center.
          </h1>

          <p className="text-base leading-relaxed text-slate-300/90">
            Monitor real-time Google Ads expenditure, track verified call and website leads, and deliver isolated white-labeled portals for every clinic or dealership.
          </p>

          {/* Feature Pillars */}
          <div className="space-y-3.5 pt-2">
            {[
              'Automatic 15-minute call & lead form synchronization into MySQL',
              'Native account currency & reporting timezone precision',
              'Strict row-level Dealership Portal isolation & Super Admin RBAC',
            ].map((item) => (
              <div key={item} className="flex items-center gap-3 text-sm text-slate-200">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
                  <IconCheckCircle className="h-3.5 w-3.5" />
                </span>
                <span>{item}</span>
              </div>
            ))}
          </div>

          {/* Floating Glass Preview Card */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-md">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10">
                  <IconGoogle className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-white">
                    Google Ads &amp; Leads Telemetry
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Google Ads API v26 · MySQL Lead CRM
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-400/20">
                <IconCheckCircle className="h-3.5 w-3.5" />
                Google Leads Live
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="relative z-10 flex items-center justify-between text-xs text-slate-500">
          <span>Enterprise Reporting Architecture</span>
          <span>Zero Client-Side Credential Exposure</span>
        </div>
      </div>

      {/* Right Authentication Form Panel */}
      <div className="flex flex-1 flex-col justify-center px-6 py-12 sm:px-12 lg:px-16 xl:px-24">
        <div className="mx-auto w-full max-w-[420px] animate-fade-in">
          {/* Mobile Brand Header */}
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-md">
              <IconSparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-extrabold text-slate-900">
                AdPulse Intelligence
              </div>
              <div className="text-xs text-slate-500">
                Google Ads &amp; Lead CRM
              </div>
            </div>
          </div>

          <div className="mb-8">
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              Welcome back
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              Sign in to access your advertising performance, expenditure trends, and verified leads.
            </p>
          </div>

          {errorMessage && (
            <div className="mb-6 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-3.5 text-sm text-rose-700">
              <IconAlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="username"
                className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600"
              >
                Username
              </label>
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                  <IconUser className="h-4 w-4" />
                </div>
                <input
                  id="username"
                  type="text"
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-3 pl-10 pr-4 text-sm font-medium text-slate-900 transition placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-600/10"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600"
              >
                Password
              </label>
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                  <IconLock className="h-4 w-4" />
                </div>
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-3 pl-10 pr-11 text-sm font-medium text-slate-900 transition placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-600/10"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <IconEyeOff className="h-4 w-4" />
                  ) : (
                    <IconEye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="group relative flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/25 transition hover:from-blue-700 hover:to-indigo-700 focus:outline-none focus:ring-4 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  Authenticating...
                </>
              ) : (
                'Sign In to Portal'
              )}
            </button>
          </form>

          <div className="mt-8 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100/80 text-blue-700">
                <IconShieldUsers className="h-4 w-4" />
              </div>
              <div className="text-xs leading-relaxed text-slate-600">
                <span className="font-bold text-slate-800">
                  Role-Scoped Portal Access:
                </span>{' '}
                Sign in as <strong>Super Admin</strong> to manage all accounts &amp; user permissions, or sign in with a <strong>Dealership Login</strong> to access only that account&apos;s dedicated analytics.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
