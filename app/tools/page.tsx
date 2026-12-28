'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Search, ArrowRight } from 'lucide-react';
import { CATEGORIES, TOOLS, searchTools, getToolsByCategory } from '@/lib/tools/registry';
import { AdSlot } from '@/components/ads/AdSlot';

export default function ToolsHubPage() {
  const [q, setQ] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('q') || '';
  });
  const results = q.trim() ? searchTools(q) : [];

  return (
    <div className="space-y-10 py-4">
      <header className="max-w-3xl space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-brand-600">Tools hub</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          Find the right tool fast
        </h1>
        <p className="text-slate-600 dark:text-slate-400 text-sm sm:text-base">
          Browse {TOOLS.length}+ free ToolVerse utilities by category — PDF compress/merge, images, calculators (tip, VAT/GST, paycheck estimators), SEO, writing, and jobs. Most file tools process locally in your browser with no signup.
        </p>
        <p className="text-xs text-slate-500">
          Regional hubs:{' '}
          <Link href="/us" className="text-brand-600 hover:underline font-semibold">US</Link>
          {' · '}
          <Link href="/uk" className="text-brand-600 hover:underline font-semibold">UK</Link>
          {' · '}
          <Link href="/ca" className="text-brand-600 hover:underline font-semibold">Canada</Link>
          {' · '}
          <Link href="/au" className="text-brand-600 hover:underline font-semibold">Australia</Link>
          {' · '}
          <Link href="/passport-photos" className="text-brand-600 hover:underline font-semibold">Passport sizes</Link>
        </p>
        <div className="relative max-w-lg">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              const value = e.target.value;
              setQ(value);
              if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                if (value.trim()) url.searchParams.set('q', value);
                else url.searchParams.delete('q');
                window.history.replaceState({}, '', url.pathname + url.search);
              }
            }}
            placeholder="Search tools..."
            className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm outline-none focus:border-brand-500"
            aria-label="Search tools"
          />
          {results.length > 0 && (
            <div className="absolute z-20 mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl max-h-72 overflow-y-auto py-1">
              {results.slice(0, 12).map((t) => (
                <Link key={t.id} href={`/tools/${t.slug}`} className="block px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium">
                  {t.canonicalName}
                </Link>
              ))}
            </div>
          )}
        </div>
      </header>

      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {CATEGORIES.map((cat, idx) => {
          const count = getToolsByCategory(cat.slug).length;
          return (
            <React.Fragment key={cat.id}>
              <Link
                href={`/category/${cat.slug}`}
                className="group p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-brand-500/60 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-bold text-slate-900 dark:text-white group-hover:text-brand-600">{cat.name}</h2>
                  <span className="text-[10px] font-bold uppercase text-slate-400 shrink-0">{count} tools</span>
                </div>
                <p className="text-xs text-slate-500 mt-2 line-clamp-2">{cat.description}</p>
                <span className="inline-flex items-center gap-1 mt-4 text-xs font-semibold text-brand-600">
                  Browse <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                </span>
              </Link>
              {(idx + 1) % 3 === 0 && (
                <div
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center justify-center min-h-[260px]"
                  data-ad-region="incontent"
                  aria-label="Advertisement"
                >
                  <AdSlot slot="in-content" bare />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      <AdSlot slot="native" bare />
    </div>
  );
}
