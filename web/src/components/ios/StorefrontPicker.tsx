'use client';

import { useCallback, useState } from 'react';
import { Segmented, type DropdownLink } from '@/components/ui';
import { Sheet } from '@/components/catnav/Sheet';

/**
 * Country and chart, at the right of the App Store title (design v2). From
 * md up two segmented rows; on a phone one button, 「美国 · 免费」, that opens
 * a sheet with both. Every choice is a link.
 */
export function StorefrontPicker({
  countries,
  charts,
  countryLabel,
  chartLabel,
  close,
}: {
  countries: DropdownLink[];
  charts: DropdownLink[];
  countryLabel: string;
  chartLabel: string;
  close: string;
}) {
  const [open, setOpen] = useState(false);
  const onClose = useCallback(() => setOpen(false), []);
  const now = [countries.find((c) => c.active)?.label, charts.find((c) => c.active)?.label].filter(Boolean).join(' · ');
  return (
    <>
      <div className="hidden shrink-0 flex-wrap items-center justify-end gap-2 md:flex">
        <Segmented label={countryLabel} items={countries} />
        <Segmented label={chartLabel} items={charts} />
      </div>
      <button
        type="button"
        data-sheet-trigger
        onClick={() => setOpen(true)}
        aria-expanded={open}
        className="flex h-10 items-center gap-1.5 rounded border border-ink px-3 text-sr-small font-semibold md:hidden"
      >
        {now}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <Sheet open={open} onClose={onClose} closeLabel={close} mobileOnly title={<b className="text-[16px] font-semibold">{now}</b>}>
        <div className="flex flex-col gap-5 pt-4">
          {[
            { label: countryLabel, items: countries },
            { label: chartLabel, items: charts },
          ].map((g) => (
            <div key={g.label} className="flex flex-col gap-2">
              <p className="text-sr-caption text-ink-3">{g.label}</p>
              <Segmented label={g.label} items={g.items} />
            </div>
          ))}
        </div>
      </Sheet>
    </>
  );
}
