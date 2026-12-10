'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import { Dropdown, Segmented, fmtInt, type DropdownLink } from '@/components/ui';
import { Sheet } from './Sheet';

/** One category as a link. A count of undefined shows none (App Store). */
export interface NavChip {
  key: string;
  label: string;
  href: string;
  count?: number;
  active?: boolean;
}

/** A secondary filter: a text dropdown, or a small segmented row (apps' 系统). */
export interface NavGroup {
  key: string;
  label: string;
  items: DropdownLink[];
  segmented?: boolean;
}

export interface OverviewCard extends NavChip {
  desc?: string;
  /** Names of the fastest risers of the last 7 days, at most 3. */
  top?: string[];
}

export interface CategoryNavText {
  /** The aria label of the category row. */
  label: string;
  /** "全部 {n} 类": opens the overview; {n} is every category. */
  moreAll: string;
  /** "更多 {n}": the subcategories that did not fit. */
  moreSub: string;
  filters: string;
  browse: string;
  close: string;
  /** "排序". */
  sort: string;
  /** "本周最快". */
  fastest: string;
  /** Text of the folded secondary filters next to subcategories: "语言 · 形态 · 许可证". */
  filtersFolded?: string;
}

/**
 * The category navigation the GitHub, open-source apps and App Store boards
 * share (design v2, 2026-11-27). At most two rows:
 *
 *   row 1  全部 · categories by count · [全部 N 类] · [cross-page link]
 *   row 2  subcategories of the chosen one, else the secondary filters;
 *          sort always at its right end
 *
 * From md up row 1 never wraps: what does not fit goes behind 「全部 N 类」,
 * which also opens the overview panel; the chosen category always stays in
 * the row. On a phone row 1 scrolls sideways with 「筛选」 pinned at its end,
 * and filters and sort move into that sheet. Every chip is a plain link.
 */
export function CategoryNav({
  text,
  all,
  chips,
  link,
  sub,
  groups = [],
  toggle,
  sort,
  overview,
  summary,
  aside,
}: {
  text: CategoryNavText;
  all: NavChip;
  chips: NavChip[];
  /** Another page's entry (GitHub's 开源应用): dashed, always last. */
  link?: NavChip;
  /** The chosen category's subcategories; omitted when it has fewer than two. */
  sub?: { label: string; all: NavChip; chips: NavChip[] };
  groups?: NavGroup[];
  toggle?: { label: string; count?: number; on: boolean; href: string };
  sort?: { label: string; items: DropdownLink[] };
  overview?: { title: string; hint: string; cards: OverviewCard[]; footer?: ReactNode };
  /** The phone's line under the row: "star 总量 · 已隐藏清单与教程". */
  summary?: string;
  /** Extra content at the row-2 right end, before sort. */
  aside?: ReactNode;
}) {
  const [panel, setPanel] = useState(false);
  const [sheet, setSheet] = useState(false);
  const closePanel = useCallback(() => setPanel(false), []);
  const closeSheet = useCallback(() => setSheet(false), []);

  const chosen = groups.filter((g) => g.items.some((it) => it.active && it.key !== 'all')).length + (toggle?.on ? 1 : 0);
  const hasSheet = groups.length > 0 || !!toggle || !!sort;
  const total = chips.length + (link ? 1 : 0);
  const moreAll = text.moreAll.replace('{n}', String(overview ? overview.cards.length : total));
  const sortActive = sort?.items.find((s) => s.active);

  const toggleEl = toggle && <Toggle {...toggle} />;
  // The text dropdowns folded into one button that opens the filter panel:
  // next to subcategories always, and below xl where a row of them would wrap.
  const folded = text.filtersFolded && groups.some((g) => !g.segmented) && (
    <button
      type="button"
      data-sheet-trigger
      onClick={() => setSheet((v) => !v)}
      aria-expanded={sheet}
      className="flex h-8 shrink-0 items-center gap-1 whitespace-nowrap text-[13px] text-ink-3 hover:text-ink"
    >
      {text.filters}{' '}
      <span className={`font-medium ${chosen - (toggle?.on ? 1 : 0) > 0 ? 'text-ink' : 'text-ink-2'}`}>{text.filtersFolded}</span>
      <Chevron up={sheet} />
    </button>
  );
  const groupDropdowns = groups.map((g) =>
    g.segmented ? (
      <SmallSegments key={g.key} group={g} />
    ) : (
      <Dropdown
        key={g.key}
        prefix={g.label}
        label={g.items.find((it) => it.active)?.label ?? g.items[0]?.label ?? ''}
        active={g.items.some((it) => it.active && it.key !== 'all')}
        items={g.items}
      />
    ),
  );

  return (
    <div className="relative flex flex-col gap-2 border-y border-rule py-2.5 md:gap-2.5 md:py-3">
      {/* Row 1 */}
      <div className="flex min-w-0 items-center gap-2 md:gap-3">
        <FitRow
          label={text.label}
          items={[all, ...chips]}
          size="lg"
          trailing={link && <Chip chip={link} dashed />}
          more={(hidden, items) =>
            overview ? (
              <button
                type="button"
                data-sheet-trigger
                onClick={() => setPanel((v) => !v)}
                aria-expanded={panel}
                className={`flex h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded border px-3 text-sr-small font-medium transition-colors ${
                  panel ? 'border-ink text-ink' : 'border-rule text-ink-3 hover:border-ink-3 hover:text-ink'
                }`}
              >
                {moreAll}
                {hidden > 0 && <span className="font-mono text-[12px] text-ink-3">+{hidden}</span>}
                <Chevron up={panel} />
              </button>
            ) : hidden > 0 ? (
              <Dropdown label={text.moreSub.replace('{n}', String(hidden))} items={items ?? []} />
            ) : null
          }
          moreItems={(hiddenChips) =>
            overview ? null : hiddenChips.map((c) => ({ key: c.key, label: c.label, href: c.href, active: c.active }))
          }
        />
        {hasSheet && (
          <button
            type="button"
            data-sheet-trigger
            onClick={() => setSheet(true)}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded border border-ink px-3 text-sr-small font-semibold md:hidden"
          >
            <FilterIcon />
            {text.filters}
            {chosen > 0 && <span className="rounded-full bg-ink px-1.5 font-mono text-[11px] leading-[18px] text-paper">{chosen}</span>}
          </button>
        )}
      </div>

      {/* Row 2 */}
      {sub ? (
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2 border-l-2 border-ink pl-2.5 md:pl-3.5">
            <span className="hidden shrink-0 whitespace-nowrap text-[13px] font-semibold md:inline">{sub.label} ›</span>
            <FitRow
              label={sub.label}
              items={[sub.all, ...sub.chips]}
              size="sm"
              more={(hidden, items) =>
                hidden > 0 ? <Dropdown label={text.moreSub.replace('{n}', String(hidden))} items={items ?? []} /> : null
              }
              moreItems={(hiddenChips) => hiddenChips.map((c) => ({ key: c.key, label: c.label, href: c.href, active: c.active }))}
            />
          </div>
          {hasSheet && (
            <div className="hidden shrink-0 items-center gap-3 md:flex">
              {folded}
              {groupDropdowns.filter((_, i) => groups[i].segmented)}
              {aside}
              {toggleEl}
              {sort && <Dropdown prefix={text.sort} label={sortActive?.label ?? ''} items={sort.items} align="right" />}
            </div>
          )}
        </div>
      ) : (
        hasSheet && (
          <div className="hidden min-w-0 items-center justify-between gap-4 md:flex">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              {folded && <span className="xl:hidden">{folded}</span>}
              <span className={folded ? 'hidden items-center gap-x-3 xl:flex' : 'contents'}>
                {groups.some((g) => !g.segmented) && <span className="text-sr-caption text-ink-3">{text.filters}</span>}
                {groupDropdowns.filter((_, i) => !groups[i].segmented)}
              </span>
              {groupDropdowns.filter((_, i) => groups[i].segmented)}
              {aside}
              {toggleEl}
            </div>
            {sort && <Segmented items={sort.items} label={sort.label} />}
          </div>
        )
      )}

      {/* The phone's list-head line: the view in words, and the way into the overview. */}
      {(summary || overview) && (
        <div className="flex items-baseline justify-between gap-3 md:hidden">
          <span className="min-w-0 truncate text-sr-caption text-ink-3">{summary}</span>
          {overview && (
            <button
              type="button"
              data-sheet-trigger
              onClick={() => setPanel(true)}
              className="min-h-11 shrink-0 text-[13px] font-semibold text-ink"
            >
              {text.browse} ›
            </button>
          )}
        </div>
      )}

      {overview && (
        <Sheet
          open={panel}
          onClose={closePanel}
          anchored
          closeLabel={text.close}
          className="md:shadow-sr-pop"
          title={
            <span className="flex flex-wrap items-baseline gap-x-3">
              <b className="text-[15px] font-semibold">{overview.title}</b>
              <span className="hidden text-sr-caption text-ink-3 md:inline">{overview.hint}</span>
            </span>
          }
        >
          <ul className="grid grid-cols-1 gap-x-6 md:grid-cols-3 lg:grid-cols-4">
            {overview.cards.map((c) => (
              <li key={c.key} className="min-w-0 border-b border-rule">
                <Link
                  href={c.href}
                  aria-current={c.active ? 'true' : undefined}
                  className="flex min-w-0 flex-col gap-0.5 py-3 hover:bg-sunk md:py-2.5"
                >
                  <span className="flex items-baseline gap-2">
                    <b className={`text-[15px] font-semibold md:text-[14px] ${c.active ? 'underline underline-offset-4' : ''}`}>{c.label}</b>
                    {c.count !== undefined && <span className="font-mono text-[12px] text-ink-3">{fmtInt(c.count)}</span>}
                    <span className="ml-auto text-ink-3 md:hidden" aria-hidden="true">
                      ›
                    </span>
                  </span>
                  {c.desc && <span className="truncate text-[12px] text-ink-3">{c.desc}</span>}
                  {c.top && c.top.length > 0 && (
                    <span className="truncate text-[12px] text-ink-2">
                      <span className="mr-1.5 text-[11px] text-signal">{text.fastest}</span>
                      {c.top.join('、')}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          {overview.footer && <div className="pt-3">{overview.footer}</div>}
        </Sheet>
      )}

      {hasSheet && (
        <Sheet
          open={sheet}
          onClose={closeSheet}
          anchored
          closeLabel={text.close}
          className="md:left-auto md:w-[420px]"
          title={<b className="text-[16px] font-semibold">{text.filters}</b>}
        >
          <div className="flex flex-col gap-5 pt-4">
            {groups.map((g) => (
              // From md up the panel holds only what the row folds away.
              <div key={g.key} className={`flex flex-col gap-2 ${g.segmented ? 'md:hidden' : ''}`}>
                <p className="text-sr-caption text-ink-3">{g.label}</p>
                <ul className="flex flex-wrap gap-2">
                  {g.items.map((it) => (
                    <li key={it.key}>
                      <Link
                        href={it.href}
                        aria-current={it.active ? 'true' : undefined}
                        className={`flex h-10 items-center rounded border px-3 text-[13px] md:h-8 ${
                          it.active ? 'border-ink bg-ink text-paper' : 'border-rule text-ink-2 hover:border-ink-3 hover:text-ink'
                        }`}
                      >
                        {it.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {toggle && (
              <div className="md:hidden">
                <Toggle {...toggle} large />
              </div>
            )}
            {sort && (
              <div className="flex flex-col gap-2 md:hidden">
                <p className="text-sr-caption text-ink-3">{text.sort}</p>
                <Segmented items={sort.items} label={sort.label} />
              </div>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** The 「隐藏清单与教程」 switch: a link to the other state. */
function Toggle({ label, count, on, href, large = false }: { label: string; count?: number; on: boolean; href: string; large?: boolean }) {
  return (
    <Link
      href={href}
      role="switch"
      aria-checked={on}
      className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap ${large ? 'min-h-11 text-sr-small text-ink' : 'h-8 text-[13px] text-ink-2 hover:text-ink'}`}
    >
      <span aria-hidden="true" className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${on ? 'bg-ink' : 'bg-rule'}`}>
        <span className={`absolute top-0.5 h-3 w-3 rounded-full transition-all ${on ? 'left-[14px] bg-paper' : 'left-0.5 bg-ink-2'}`} />
      </span>
      {label}
      {count !== undefined && <span className="font-mono text-[11px] text-ink-3">{fmtInt(count)}</span>}
    </Link>
  );
}

function SmallSegments({ group }: { group: NavGroup }) {
  return (
    <nav aria-label={group.label} className="flex flex-wrap items-center gap-1">
      {group.items.map((it) => (
        <Link
          key={it.key}
          href={it.href}
          aria-current={it.active ? 'true' : undefined}
          className={`flex h-7 items-center rounded px-2 text-[12px] ${it.active ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-sunk hover:text-ink'}`}
        >
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

function Chip({ chip, dashed = false, size = 'lg' }: { chip: NavChip; dashed?: boolean; size?: 'lg' | 'sm' }) {
  const on = !!chip.active;
  const base =
    size === 'lg'
      ? `h-10 md:h-[34px] px-3 text-[14px] font-medium border ${
          on ? 'border-ink bg-ink text-paper' : `${dashed ? 'border-dashed' : ''} border-rule text-ink-2 hover:border-ink-3 hover:text-ink`
        }`
      : `h-9 md:h-[30px] px-2.5 text-[13px] ${on ? 'bg-signal-soft text-signal-ink font-medium' : 'bg-sunk text-ink-2 hover:text-ink'}`;
  return (
    <Link
      href={chip.href}
      aria-current={on ? 'true' : undefined}
      className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded transition-colors duration-150 ${base}`}
    >
      {chip.label}
      {chip.count !== undefined && (
        <span className={`font-mono text-[12px] font-normal ${on ? (size === 'lg' ? 'text-paper/70' : 'text-signal-ink/80') : 'text-ink-3'}`}>
          {fmtInt(chip.count)}
        </span>
      )}
    </Link>
  );
}

const GAP = 8;
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * A row of chips that never wraps from md up: as many as fit, in order,
 * with the active one always kept, then `more` for the rest. Below md every
 * chip shows in a sideways-scrolling row (the active one scrolled into view).
 */
function FitRow({
  label,
  items,
  size,
  trailing,
  more,
  moreItems,
}: {
  label: string;
  items: NavChip[];
  size: 'lg' | 'sm';
  trailing?: ReactNode;
  more: (hidden: number, items: DropdownLink[] | null) => ReactNode;
  moreItems: (hidden: NavChip[]) => DropdownLink[] | null;
}) {
  const outer = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const widths = useRef<number[]>([]);
  const moreRef = useRef<HTMLDivElement>(null);
  const tailRef = useRef<HTMLDivElement>(null);
  // The keys shown from md up; null until measured (all shown, clipped).
  const [shown, setShown] = useState<Set<string> | null>(null);
  // The active chip is part of the key: picking another one re-measures the
  // row (it must stay visible) and scrolls it into view on a phone.
  const keys = items.map((c) => (c.active ? `${c.key}*` : c.key)).join('|');

  // A new set only when the shown chips change, so a resize re-renders nothing.
  const keep = (next: string[]) =>
    setShown((prev) => (prev && prev.size === next.length && next.every((k) => prev.has(k)) ? prev : new Set(next)));

  const fit = useCallback(() => {
    const el = box.current;
    if (!el) return;
    if (window.innerWidth < 768) {
      setShown(null);
      return;
    }
    // A hidden chip measures 0: keep the width it had when it was laid out.
    const w = items.map((_, i) => widths.current[i] ?? 0);
    el.querySelectorAll<HTMLElement>('[data-chip]').forEach((c) => {
      if (c.offsetWidth > 0) w[Number(c.dataset.chip)] = c.offsetWidth;
    });
    widths.current = w;
    const tail = tailRef.current?.offsetWidth ?? 0;
    const moreW = moreRef.current?.offsetWidth ?? 0;
    // The whole nav is the room; the chip box itself shrinks to what it shows.
    const avail = (outer.current?.clientWidth ?? el.clientWidth) - (tail ? tail + GAP : 0);
    const sum = (idx: number[]) => idx.reduce((s, i) => s + w[i], 0) + Math.max(0, idx.length - 1) * GAP;
    const allIdx = items.map((_, i) => i);
    if (sum(allIdx) <= avail) {
      keep(items.map((c) => c.key));
      return;
    }
    const room = avail - moreW - GAP;
    const active = items.findIndex((c) => c.active);
    const pick: number[] = [];
    for (const i of allIdx) {
      if (sum([...pick, i]) > room) break;
      pick.push(i);
    }
    if (active >= 0 && !pick.includes(active)) {
      while (pick.length > 1 && sum([...pick, active]) > room) pick.pop();
      pick.push(active);
    }
    keep(pick.map((i) => items[i].key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);

  useIsoLayoutEffect(() => {
    widths.current = [];
    setShown(null);
  }, [keys]);

  useEffect(() => {
    fit();
    const ro = new ResizeObserver(() => fit());
    if (outer.current) ro.observe(outer.current);
    // Web fonts change chip widths: measure again once they are in.
    document.fonts?.ready.then(() => {
      widths.current = [];
      setShown(null);
    });
    return () => ro.disconnect();
  }, [fit]);

  // After a reset every chip is laid out again: measure before paint.
  useIsoLayoutEffect(() => {
    if (shown === null) fit();
  }, [shown, fit]);

  // Phones: bring the chosen chip into view.
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[aria-current="true"]');
    if (el && window.innerWidth < 768) el.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [keys]);

  const hidden = shown ? items.filter((c) => !shown.has(c.key)) : [];
  const mask = 'max-md:[mask-image:linear-gradient(90deg,#000_85%,transparent)]';

  return (
    <nav ref={outer} aria-label={label} className="flex min-w-0 flex-1 items-center gap-2">
      <div
        ref={box}
        className={`flex min-w-0 flex-1 items-center md:flex-initial gap-2 overflow-x-auto [scrollbar-width:none] md:overflow-hidden ${mask} ${
          size === 'lg' ? 'max-md:pr-6' : ''
        }`}
      >
        {items.map((c, i) => (
          <span key={c.key} data-chip={i} className={`flex shrink-0 ${shown && !shown.has(c.key) ? 'md:hidden' : ''}`}>
            <Chip chip={c} size={size} />
          </span>
        ))}
        {/* On phones the cross-page link scrolls with the chips, at their end. */}
        {trailing && <span className="contents md:hidden">{trailing}</span>}
      </div>
      <div
        ref={moreRef}
        className={`hidden shrink-0 md:block ${shown === null ? 'md:invisible' : ''}`}
      >
        {more(shown === null ? items.length : hidden.length, moreItems(hidden))}
      </div>
      {trailing && (
        <div ref={tailRef} className="hidden shrink-0 md:block">
          {trailing}
        </div>
      )}
    </nav>
  );
}

function Chevron({ up = false }: { up?: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d={up ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />
    </svg>
  );
}

function FilterIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M3 5h18M6 12h12M10 19h4" />
    </svg>
  );
}
