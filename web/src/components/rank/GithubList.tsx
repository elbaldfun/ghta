import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import {
  categoryLabel,
  findCategory,
  formatTotal,
  getCategoryTree,
  getDomainVerdict,
  getFacets,
  getOverview,
  getHeatmap,
  getTrends,
  searchRepos,
  type CategoryNode,
  type RepoSummary,
  type TypeFacet,
} from '@/lib/data';
import { FILTER_LANGS, FILTER_LICENSES, SORT_OPTIONS, type SortOption } from '@/lib/rank-data';
import { boardHref, type BoardFilters } from '@/lib/board-url';
import { dailySeries } from '@/lib/front-page';
import { DailyBars, Delta, fmtInt, fmtTotal, srButton } from '@/components/ui';
import { CategoryNav, type NavChip, type NavGroup } from '@/components/catnav/CategoryNav';
import { ErrorState } from './ErrorState';
import { Pagination } from './Pagination';
import { PageShell } from './PageShell';
import { RankMove } from './RankMove';
import { PickBlock, RankingRule } from './Verdict';
import { JsonLd } from '@/components/seo/JsonLd';
import { SITE_URL } from '@/lib/seo';
import { breadcrumbList, itemList } from '@/lib/seo-core';

const PER_PAGE = 24;
// The sorts the segmented control offers. Forks stays reachable by URL.
const SEGMENT_SORTS = ['stars', 'daily', 'weekly', 'updated'] as const;
// Forms that crowd the top of a star ranking without being software; hidden
// unless the reader turns the switch off (?lists=1). Skill packs stay.
const LIST_TYPES = ['awesome', 'tutorial', 'interview'];
// The domain that has its own page (/apps); a link at the end of the row.
const APPS_DOMAIN = 'apps';

type T = Awaited<ReturnType<typeof getTranslations>>;

function facetLabel(t: T, facets: TypeFacet[], key: string): string {
  if (t.has(`typeFacet.${key}`)) return t(`typeFacet.${key}`);
  return facets.find((f) => f.key === key)?.name ?? key;
}

/** Whole days since an ISO time, at least 0. */
function daysAgo(iso: string, now: number): number | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor((now - ms) / 86_400_000));
}

/**
 * The GitHub ranking: every repository, one language or form, or one domain
 * (/github/c/…). Design tokens v1. A domain leads with its pick, computed for
 * the default view only (most stars, first page, no other filter).
 */
export async function GithubList({ locale, filters: f }: { locale: string; filters: BoardFilters }) {
  const t = await getTranslations('rank');
  const b = await getTranslations('board');
  const cn = await getTranslations('catnav');
  const now = Date.now();

  // Searches default to relevance; browsing has none, so it falls back to stars.
  let sort: SortOption = SORT_OPTIONS.includes(f.sort as SortOption)
    ? (f.sort as SortOption)
    : f.q
      ? 'relevance'
      : 'stars';
  if (sort === 'relevance' && !f.q) sort = 'stars';
  const page = f.page ?? 1;

  const domainView = !!f.category && sort === 'stars' && page === 1 && !f.q && !f.type && !f.lang && !f.license;
  // A form picked by hand wins over the switch.
  const listsSwitch = !(f.type && LIST_TYPES.includes(f.type));
  const hideLists = listsSwitch && !f.lists;
  const [tree, facets, res, heat, picked, overview] = await Promise.all([
    getCategoryTree(),
    getFacets(),
    searchRepos({
      category: f.category,
      type: f.type,
      excludeType: hideLists ? LIST_TYPES : undefined,
      q: f.q,
      language: f.lang,
      license: f.license,
      sort,
      page,
      perPage: PER_PAGE,
    }),
    f.category ? getHeatmap() : Promise.resolve([]),
    domainView && f.category ? getDomainVerdict(f.category) : Promise.resolve(null),
    getOverview(),
  ]);
  // The domain and its group, for the breadcrumb, the heading and the menus.
  const node = f.category ? findCategory(tree, f.category) : undefined;
  const groupPath = f.category?.split('/')[0];
  const group = groupPath ? tree.find((g) => g.path === groupPath) : undefined;
  const isLeaf = !!f.category?.includes('/');
  const heatCell = (() => {
    const g = heat.find((h) => h.path === groupPath);
    return isLeaf ? g?.children?.find((c) => c.path === f.category) : g;
  })();
  const verdict = picked?.verdict ?? null;
  const items = res.data?.items ?? [];
  // 31 days of readings for the daily bars (the endpoint takes up to 60 ids).
  const trends = items.length ? await getTrends(items.map((r) => r.fullName), 31) : {};

  const domainName = node ? categoryLabel(node, locale) : null;
  const subject = domainName ?? (f.lang ? f.lang : f.type ? facetLabel(t, facets, f.type) : null);
  const heading = domainName ? b('bestOf', { name: domainName }) : subject ? b('titleFor', { name: subject }) : b('title');
  // The move since yesterday is in the ranking the filters name, as the API
  // picks it (the language, else overall). It is the row's own number only in
  // star order and without a search.
  const moveScope =
    sort === 'stars' && !f.q ? (isLeaf && domainName ? domainName : (f.lang ?? t('rankOverall'))) : undefined;
  const filtered = Boolean(f.lang || f.type || f.license || f.q);
  // "Clear" keeps the domain and the switch: they are where the reader is, not filters.
  const clearHref = boardHref({ category: f.category, lists: f.lists });

  // A repo's domain leaf, for the meta line ("TypeScript · 逆向与分析").
  const leafLabel = (r: RepoSummary): string | null => {
    const p = r.categoryPath[0];
    const node = p ? findCategory(tree, p) : undefined;
    return node ? categoryLabel(node, locale) : null;
  };
  const meta = (r: RepoSummary) =>
    [r.language, leafLabel(r) ?? (r.type && r.type !== 'software' ? facetLabel(t, facets, r.type) : null)]
      .filter(Boolean)
      .join(' · ');

  const any = cn('any');
  const to = (over: Partial<BoardFilters>) => boardHref({ ...f, ...over, page: undefined });
  const byCount = (a: CategoryNode, z: CategoryNode) => z.count - a.count;
  const domains = tree.filter((g) => g.path !== APPS_DOMAIN && g.count > 0).sort(byCount);
  const appsNode = tree.find((g) => g.path === APPS_DOMAIN);
  // A domain's display name and one-line description live in messages
  // (rank.domain_<top>, rank.domainDesc_<top>, every locale); the tree's
  // name/nameEn is the fallback and the only source for leaves.
  const label = (g: CategoryNode): string =>
    !g.path.includes('/') && t.has(`domain_${g.path}`) ? t(`domain_${g.path}` as never) : categoryLabel(g, locale);
  const descOf = (path: string): string | undefined =>
    t.has(`domainDesc_${path}`) ? (t(`domainDesc_${path}` as never) as string) : undefined;
  const topOf = (path: string) => overview?.domains.find((c) => c.key === path)?.top.map((r) => r.name);
  const chip = (g: CategoryNode): NavChip => ({
    key: g.path,
    label: label(g),
    href: to({ category: g.path }),
    count: g.count,
    active: g.path === f.category || (g.path === groupPath && !isLeaf),
  });
  const domainChips = domains.map((g) => ({ ...chip(g), active: g.path === groupPath }));
  const subs = (group?.children ?? []).filter((c) => c.count > 0 || c.path === f.category).sort(byCount);
  const appsLabel = t('navApps');
  const appsDesc = descOf(APPS_DOMAIN) ?? cn('appsLinkDesc');
  const appsChip: NavChip | undefined = appsNode && { key: APPS_DOMAIN, label: appsLabel, href: '/apps', count: appsNode.count };

  const groups: NavGroup[] = [
    {
      key: 'lang',
      label: cn('lang'),
      items: [
        { key: 'all', label: any, href: to({ lang: undefined }), active: !f.lang },
        ...FILTER_LANGS.map((l) => ({ key: l, label: l, href: to({ lang: l }), active: f.lang === l })),
      ],
    },
    {
      key: 'type',
      label: cn('type'),
      items: [
        { key: 'all', label: any, href: to({ type: undefined }), active: !f.type },
        ...facets
          .filter((x) => x.count > 0)
          .map((x) => ({ key: x.key, label: facetLabel(t, facets, x.key), href: to({ type: x.key }), active: f.type === x.key })),
      ],
    },
    {
      key: 'license',
      label: cn('license'),
      items: [
        { key: 'all', label: any, href: to({ license: undefined }), active: !f.license },
        ...FILTER_LICENSES.map((l) => ({ key: l, label: l.toUpperCase(), href: to({ license: l }), active: f.license === l })),
      ],
    },
  ];
  // How many the switch hides, site-wide; only meaningful on the unfiltered board.
  const listCount = facets.filter((x) => LIST_TYPES.includes(x.key)).reduce((n, x) => n + x.count, 0);

  const sortLabel: Record<string, string> = {
    relevance: b('sortRelevance'),
    stars: b('sortStars'),
    daily: b('sortDaily'),
    weekly: b('sortWeekly'),
    updated: b('sortUpdated'),
  };
  const sorts = [...(f.q ? (['relevance'] as const) : []), ...SEGMENT_SORTS].map((s) => ({
    key: s,
    label: sortLabel[s],
    // The default sort is left out of the URL so each view has one address.
    href: boardHref({ ...f, sort: s === (f.q ? 'relevance' : 'stars') ? undefined : s, page: undefined }),
    active: sort === s,
  }));

  // Other domains in the same group (or the group's own leaves), for the footer.
  const related: CategoryNode[] = (group?.children ?? []).filter((c) => c.path !== f.category).slice(0, 8);
  const updatedView = sort === 'updated';
  const rulesKey = sort === 'daily' || sort === 'weekly' || sort === 'updated' ? `rules_${sort}` : 'rules_stars';
  const cols =
    'md:grid-cols-[44px_40px_minmax(0,1fr)_150px_76px_84px_76px] lg:grid-cols-[44px_40px_minmax(0,1fr)_210px_88px_96px_88px]';

  // Structured data: the rows shown and, on a category board, its trail.
  const site = `${SITE_URL}/${locale}`;
  const ld = [
    itemList(
      heading,
      items.map((r) => ({ name: r.fullName, url: `${site}/repo/${r.fullName}` })),
      (page - 1) * PER_PAGE + 1,
    ),
    ...(node
      ? [
          breadcrumbList([
            { name: 'GitHub', url: `${site}/github` },
            ...(isLeaf && group ? [{ name: categoryLabel(group, locale), url: `${site}${boardHref({ category: group.path })}` }] : []),
            { name: domainName ?? heading, url: `${site}${boardHref({ category: f.category })}` },
          ]),
        ]
      : []),
  ];

  return (
    <PageShell className="pb-12">
      {items.length > 0 && <JsonLd data={ld} />}
      <section className="flex flex-col gap-2 pb-4 pt-6 md:pb-5 md:pt-7">
        {node ? (
          <nav aria-label={b('crumbLabel')} className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sr-caption text-ink-3">
            <Link href="/github" className="hover:text-ink hover:underline">
              GitHub
            </Link>
            {isLeaf && group && (
              <>
                <span aria-hidden="true">›</span>
                <Link href={boardHref({ category: group.path })} className="hover:text-ink hover:underline">
                  {categoryLabel(group, locale)}
                </Link>
              </>
            )}
            <span aria-hidden="true">›</span>
            <span aria-current="page" className="text-ink-2">
              {domainName}
            </span>
          </nav>
        ) : (
          <p className="text-sr-caption text-ink-3">
            GitHub · {subject ?? b('allCategories')}
          </p>
        )}
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <h1 className="break-words font-news text-[30px] font-medium leading-[1.1] tracking-[-0.015em] [overflow-wrap:anywhere] md:text-sr-h1">
            {heading}
          </h1>
          <span className="min-w-0 break-words text-sr-small text-ink-3 [overflow-wrap:anywhere]">
            {f.q && (
              <>
                {b('searchFor', { q: f.q })} ·{' '}
              </>
            )}
            {/* An unfiltered domain shows its count in the stats below; a filtered one its own hits. */}
            {res.data && !(node && heatCell && !filtered) ? `${b('count', { n: formatTotal(res.data.totalCount) })} · ` : ''}
            {b('updated')}
          </span>
        </div>
        {/* One line under the heading (design v2): the domain's size and today's growth. */}
        {node && res.data && heatCell && (
          <p className="text-sr-small text-ink-3">
            {b('count', { n: formatTotal(heatCell.repos) })} · {b('statToday')}{' '}
            <Delta value={heatCell.growth} hot={false} />
          </p>
        )}
      </section>

      <CategoryNav
        text={{
          label: cn('label'),
          moreAll: cn('moreAll', { n: '{n}' }),
          moreSub: cn('moreSub', { n: '{n}' }),
          filters: cn('filters'),
          browse: cn('browse'),
          close: cn('close'),
          sort: cn('sort'),
          fastest: cn('fastest'),
          filtersFolded: [cn('lang'), cn('type'), cn('license')].join(' · '),
        }}
        all={{ key: 'all', label: b('all'), href: to({ category: undefined }), active: !f.category }}
        chips={domainChips}
        link={appsChip}
        sub={
          group && subs.length > 1
            ? {
                label: label(group),
                all: { key: group.path, label: b('all'), href: to({ category: group.path }), count: group.count, active: !isLeaf },
                chips: subs.map((c) => ({ ...chip(c), active: c.path === f.category })),
              }
            : undefined
        }
        groups={groups}
        toggle={
          listsSwitch
            ? {
                label: cn('hideLists'),
                count: !f.category && !f.lang && !f.license && !f.q && listCount > 0 ? listCount : undefined,
                on: hideLists,
                href: to({ lists: hideLists ? true : undefined }),
              }
            : undefined
        }
        sort={{ label: b('sortLabel'), items: sorts }}
        aside={
          filtered ? (
            <Link href={clearHref} className="whitespace-nowrap text-[13px] text-ink-2 underline underline-offset-4 hover:text-ink">
              {b('clear')}
            </Link>
          ) : undefined
        }
        summary={[sortLabel[sort], hideLists ? cn('listsHidden') : null].filter(Boolean).join(' · ')}
        overview={{
          title: cn('overviewTitle', { n: domains.length }),
          hint: cn('overviewHint'),
          cards: domains.map((g) => ({ ...chip(g), active: g.path === groupPath, desc: descOf(g.path), top: topOf(g.path) })),
          footer: appsChip && (
            <Link href="/apps" className="flex flex-wrap items-baseline gap-x-2.5 text-[13px] text-ink-3 hover:text-ink">
              <b className="font-semibold text-ink">{appsLabel}</b>
              <span className="font-mono text-[12px]">{fmtInt(appsChip.count ?? 0)}</span>
              <span>{appsDesc}</span>
              <span className="ml-auto font-semibold text-ink">{cn('appsLinkGo')}</span>
            </Link>
          ),
        }}
      />

      {domainView && items.length > 0 && (
        <div className="flex flex-col gap-3 pt-6">
          <PickBlock
            verdict={verdict}
            scope="domain"
            subject={domainName ?? ''}
            pool={verdict?.pool}
            freshDays={verdict?.freshDays}
          />
          {/* Without a run there is no date to cite; the empty pick already states the rule. */}
          {picked?.computedAt && (
            <RankingRule scope="domain" computedAt={picked.computedAt} pool={verdict?.pool} freshDays={verdict?.freshDays} />
          )}
        </div>
      )}

      {res.error !== null ? (
        <ErrorState />
      ) : items.length === 0 ? (
        <div className="flex flex-col items-start gap-3 py-10">
          <p className="text-sr-body text-ink-2">{t('noResults')}</p>
          <Link href={clearHref} className={srButton('outline')}>
            {t('clearFilters')}
          </Link>
        </div>
      ) : (
        <>
          <div role="table" aria-label={heading}>
            <div
              role="row"
              className={`sticky top-0 z-10 hidden gap-x-5 border-b border-ink bg-paper py-2.5 text-sr-caption text-ink-3 md:grid ${cols}`}
            >
              <span role="columnheader">{b('colRank')}</span>
              <span role="columnheader">{b('colMove')}</span>
              <span role="columnheader">{b('colProject')}</span>
              <span role="columnheader">{b('colBars')}</span>
              <span role="columnheader" className="text-right">
                {b('colToday')}
              </span>
              <span role="columnheader" className="text-right">
                {updatedView ? b('colPushed') : b('col7d')}
              </span>
              <span role="columnheader" className="text-right">
                {b('colStars')}
              </span>
            </div>
            {items.map((r, i) => {
              const rank = (page - 1) * PER_PAGE + i + 1;
              const series = dailySeries(trends[r.fullName]);
              const m = meta(r);
              const pushed = daysAgo(r.pushedAt, now);
              const bars = (
                <DailyBars
                  values={series}
                  height="100%"
                  label={b('barsAria', { name: r.name, n: series.length })}
                />
              );
              return (
                <Link
                  key={r.fullName}
                  role="row"
                  href={`/repo/${r.owner}/${r.name}`}
                  className={`grid grid-cols-[32px_minmax(0,1fr)_auto] items-baseline gap-x-2.5 gap-y-1.5 border-b border-rule py-3.5 hover:bg-sunk md:items-center md:gap-x-5 ${cols}`}
                >
                  <span role="cell" className="text-[17px] font-semibold tabular-nums tracking-[-0.02em] md:text-[20px]">
                    {rank}
                  </span>
                  <span role="cell" className="hidden md:block">
                    {moveScope && <RankMove change={r.rankChange} isNew={r.rankNew} scope={moveScope} />}
                  </span>
                  <span role="cell" className="flex min-w-0 flex-col gap-1">
                    <span className="flex min-w-0 items-baseline gap-2">
                      <span className="truncate text-[15px] font-semibold">
                        <span className="font-normal text-ink-3">{r.owner}/</span>
                        {r.name}
                      </span>
                      {moveScope && (
                        <RankMove change={r.rankChange} isNew={r.rankNew} scope={moveScope} className="shrink-0 md:hidden" />
                      )}
                      {domainView && verdict?.pick.externalId === r.fullName && (
                        <span className="shrink-0 rounded border border-signal px-1.5 text-[11px] font-semibold text-signal">{b('badgePick')}</span>
                      )}
                      {domainView && verdict?.riser?.externalId === r.fullName && verdict.riser.externalId !== verdict.pick.externalId && (
                        <span className="hidden shrink-0 rounded border border-rule px-1.5 text-[11px] text-ink-2 sm:inline">{b('badgeRiser')}</span>
                      )}
                    </span>
                    <span className="flex min-w-0 items-baseline gap-2.5 text-[13px] text-ink-2">
                      {m && <span className="min-w-0 truncate text-ink-3 md:shrink-0">{m}</span>}
                      {r.description && <span className="hidden truncate md:inline">{r.description}</span>}
                    </span>
                  </span>
                  <span role="cell" className="order-last col-start-2 h-[22px] md:order-none md:col-start-auto md:h-[30px] md:border-b md:border-rule">
                    {bars}
                  </span>
                  <span role="cell" className="order-last text-right text-[13px] font-semibold md:order-none md:text-[15px]">
                    {/* Phones show one figure: the one the list is sorted by. */}
                    {sort === 'weekly' ? (
                      <>
                        <Delta value={r.weeklyIncrease} hot={false} className="md:hidden" />
                        <Delta value={r.dailyIncrease} className="hidden md:inline" />
                      </>
                    ) : (
                      <Delta value={r.dailyIncrease} />
                    )}
                  </span>
                  <span role="cell" className="hidden text-right text-[15px] tabular-nums text-ink-2 md:block">
                    {updatedView
                      ? pushed == null
                        ? '—'
                        : b('daysAgo', { n: pushed })
                      : <Delta value={r.weeklyIncrease} hot={false} />}
                  </span>
                  <span role="cell" className="text-right text-[15px] font-semibold tabular-nums">
                    {fmtTotal(r.stars)}
                  </span>
                </Link>
              );
            })}
          </div>
          <Pagination
            tone="sr"
            page={page}
            perPage={PER_PAGE}
            totalCount={res.data.totalCount}
            href={(p) => boardHref({ ...f, page: p })}
          />
        </>
      )}

      <footer className="flex flex-col gap-2 border-t-2 border-ink pt-4 text-[13px] leading-relaxed text-ink-2">
        <span>
          <span className="font-semibold text-ink">{b('rulesLabel')}</span> {b(rulesKey)} {b('rulesCommon')}
        </span>
        {related.length > 0 && (
          <span>
            <span className="font-semibold text-ink">{b('related')}</span>{' '}
            {related.map((c, i) => (
              <span key={c.path}>
                {i > 0 && ' · '}
                <Link href={boardHref({ category: c.path })} className="underline decoration-rule underline-offset-4 hover:text-ink">
                  {categoryLabel(c, locale)}
                </Link>
              </span>
            ))}
          </span>
        )}
      </footer>
    </PageShell>
  );
}
