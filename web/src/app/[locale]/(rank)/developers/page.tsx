import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import {
  categoryLabel,
  findCategory,
  getCategoryTree,
  getDevelopers,
  getFacets,
  getTrends,
  type CategoryNode,
  type DeveloperBoard,
  type RankedDeveloper,
} from '@/lib/data';
import { dailySeries } from '@/lib/front-page';
import { Segmented } from '@/components/ui';
import { CategoryNav, type NavChip } from '@/components/catnav/CategoryNav';
import { DEV_COLS, DeveloperRow, type DeveloperRowData } from '@/components/rank/DeveloperRow';
import { ErrorState } from '@/components/rank/ErrorState';
import { Pagination } from '@/components/rank/Pagination';
import { PageShell } from '@/components/rank/PageShell';
import { alternatesFor } from '@/lib/seo';

export async function generateMetadata({
  params: { locale },
}: {
  params: { locale: string };
}): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'devs' });
  return { alternates: alternatesFor(locale, '/developers'), title: t('title'), description: t('lead') };
}

// The backend computes a top-500 board per board+domain; page within that.
const PER_PAGE = 50;
const BOARD_CAP = 500;
const DEFAULT_DOMAIN = 'ai';
const ALL = 'all';
// The apps shelf has no developer board.
const NO_BOARD = new Set(['apps']);

export default async function DevelopersPage({
  params: { locale },
  searchParams,
}: {
  params: { locale: string };
  searchParams: { board?: string; domain?: string; page?: string };
}) {
  enterLocale(locale);
  const [t, r, cn] = await Promise.all([getTranslations('devs'), getTranslations('rank'), getTranslations('catnav')]);

  const board: DeveloperBoard = searchParams.board === 'merit' ? 'merit' : 'rising';
  const page = Math.max(1, Math.min(BOARD_CAP / PER_PAGE, Math.floor(Number(searchParams.page)) || 1));
  const [tree, facets] = await Promise.all([getCategoryTree(), getFacets()]);
  // The default domain leads; the rest by size.
  const domains = tree
    .filter((g) => !NO_BOARD.has(g.path) && g.count > 0)
    .sort((a, z) => Number(z.path === DEFAULT_DOMAIN) - Number(a.path === DEFAULT_DOMAIN) || z.count - a.count);
  const asked = searchParams.domain;
  const domain = asked === ALL || (asked && domains.some((g) => g.path === asked)) ? asked : DEFAULT_DOMAIN;
  const { items, total } = await getDevelopers(board, domain, PER_PAGE, page);

  // Representative repo: the v2 hotRepo, else the biggest repo. Without v2's
  // spark, the 30 daily bars come from the repo's star readings.
  const repoOf = (d: RankedDeveloper) => d.hotRepo?.id ?? d.topRepo;
  const missing = items.filter((d) => !d.spark?.length && repoOf(d)).map((d) => repoOf(d) as string);
  const trends = missing.length ? await getTrends(missing.slice(0, 60), 31) : {};

  // The backend's "ai" developer board also takes agents (boards.Groups), so it is named for both.
  const label = (g: CategoryNode): string =>
    g.path === 'ai'
      ? t('domainAi')
      : !g.path.includes('/') && r.has(`domain_${g.path}`)
        ? r(`domain_${g.path}` as never)
        : categoryLabel(g, locale);
  const typeLabel = (key: string) =>
    r.has(`typeFacet.${key}`) ? r(`typeFacet.${key}` as never) : (facets.find((f) => f.key === key)?.name ?? key);
  const kindOf = (type?: string, paths?: string[]) => {
    const leaf = paths?.[0] ? findCategory(tree, paths[0]) : undefined;
    return [type && type !== 'software' ? typeLabel(type) : null, leaf ? categoryLabel(leaf, locale) : null]
      .filter(Boolean)
      .join(' · ');
  };
  const zh = locale.startsWith('zh');

  const rows: DeveloperRowData[] = items.map((d) => {
    const h = d.hotRepo;
    const full = repoOf(d);
    return {
      login: d.login,
      name: d.name || d.login,
      company: d.company?.replace(/^@/, ''),
      avatarUrl: d.avatarUrl,
      week: d.growth7 ?? null,
      today: d.growth,
      total: d.totalStars,
      repo: full
        ? {
            fullName: full,
            tagline: (zh ? h?.taglineZh : h?.taglineEn) || h?.taglineEn || h?.description || undefined,
            kind: h ? kindOf(h.type, h.domain) || undefined : undefined,
            spark: d.spark?.length ? d.spark : dailySeries(trends[full]).slice(-30),
          }
        : undefined,
    };
  });

  const href = (over: { board?: DeveloperBoard; domain?: string }) => {
    const q = new URLSearchParams();
    const b = over.board ?? board;
    const dm = over.domain ?? domain;
    if (b !== 'rising') q.set('board', b);
    if (dm !== DEFAULT_DOMAIN) q.set('domain', dm);
    const s = q.toString();
    return s ? `/developers?${s}` : '/developers';
  };
  const chip = (g: CategoryNode): NavChip => ({ key: g.path, label: label(g), href: href({ domain: g.path }), active: g.path === domain });
  const domainNode = domains.find((g) => g.path === domain);
  const domainName = domainNode ? label(domainNode) : r('all');

  return (
    <PageShell className="pb-12">
      <section className="flex flex-col gap-2 pb-4 pt-6 md:pb-5 md:pt-7">
        <p className="text-sr-caption text-ink-3">
          {t('kicker')} · {domainName}
        </p>
        <h1 className="break-words font-news text-[30px] font-medium leading-[1.1] tracking-[-0.015em] [overflow-wrap:anywhere] md:text-sr-h1">
          {t('title')}
        </h1>
        <p className="max-w-[720px] text-sr-small text-ink-3">{t('lead')}</p>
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
        }}
        all={{ key: ALL, label: r('all'), href: href({ domain: ALL }), active: domain === ALL }}
        chips={domains.map(chip)}
      />

      <div className="flex flex-col gap-2 border-b border-rule py-3 md:flex-row md:items-center md:gap-4">
        <Segmented
          label={t('boardLabel')}
          className="w-full md:w-auto [&>a]:flex-1 [&>a]:justify-center md:[&>a]:flex-none"
          items={[
            { key: 'rising', label: r('boardRising'), href: href({ board: 'rising' }), active: board === 'rising' },
            { key: 'merit', label: r('boardMerit'), href: href({ board: 'merit' }), active: board === 'merit' },
          ]}
        />
        <p className="min-w-0 text-sr-small text-ink-3">{board === 'rising' ? t('ruleRising') : t('ruleMerit')}</p>
      </div>

      {rows.length === 0 ? (
        <ErrorState />
      ) : (
        <>
          <div className={`hidden border-b border-ink py-1.5 text-[12px] text-ink-3 lg:grid lg:gap-x-4 ${DEV_COLS}`}>
            <span>#</span>
            <span>{t('colDev')}</span>
            <span>{t('colWork')}</span>
            <span>{t('colBars')}</span>
            <span className="text-right">{t('week')}</span>
            <span className="text-right">{t('today')}</span>
            <span className="text-right">{t('total')}</span>
          </div>
          <ol>
            {rows.map((dev, i) => (
              <DeveloperRow
                key={dev.login}
                rank={(page - 1) * PER_PAGE + i + 1}
                dev={dev}
                text={{ week: t('week'), today: t('today'), total: t('total'), bars: t('bars', { name: '{name}' }) }}
              />
            ))}
          </ol>
          <Pagination
            page={page}
            perPage={PER_PAGE}
            totalCount={total}
            href={(n) => {
              const base = href({});
              if (n <= 1) return base;
              return `${base}${base.includes('?') ? '&' : '?'}page=${n}`;
            }}
            cap={BOARD_CAP}
            tone="sr"
            ends={{ prev: t('prev'), next: t('next') }}
          />
        </>
      )}
    </PageShell>
  );
}
