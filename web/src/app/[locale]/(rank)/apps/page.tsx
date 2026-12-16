import { DEV_SHELVES, shelfLabelKey } from '@/lib/shelves';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { getApps, getOverview, getShelfCounts, type AppKind, type AppSort, type OS } from '@/lib/data';
import { Pagination } from '@/components/rank/Pagination';
import { PageShell } from '@/components/rank/PageShell';
import { fmtInt, srButton } from '@/components/ui';
import { CategoryNav, type NavChip } from '@/components/catnav/CategoryNav';
import { AppTile, OS_NAME } from '@/components/apps/AppTile';
import { alternatesFor } from '@/lib/seo';

// Fetched per request (backend caches ~1h); avoids baking an empty page on a
// build where the backend is unreachable.
export const dynamic = 'force-dynamic';

const PER_PAGE = 30;
const BOARD_CAP = 300;
const OSES: OS[] = ['macos', 'windows', 'linux', 'android', 'ios', 'web'];
const SORTS: AppSort[] = ['hot', 'popular', 'new'];
const KINDS: AppKind[] = ['app', 'cli'];
// Consumer shelves = the apps/ branch of taxonomy v3 (slug = path minus "apps/").
// "dev" is a view, not a shelf: the developer-app leaves that left the
// consumer shelves; its subs are full domain-leaf paths.
const SHELF_MAJORS = [
  'productivity', 'creative', 'ai', 'selfhosted', 'network',
  'media', 'social', 'system', 'security', 'games',
  'finance', 'shopping', 'travel', 'health', 'life', 'education', 'dev',
] as const;
const SHELF_SUBS: Record<string, string[]> = {
  productivity: ['notes', 'todo', 'docs', 'knowledge'],
  creative: ['image', 'video', 'audio', 'whiteboard', 'cad', 'writing'],
  ai: ['assistant', 'local-llm', 'generation', 'builder'],
  selfhosted: ['cloud', 'media-server', 'monitoring', 'tunnel', 'automation'],
  network: ['browser', 'download', 'proxy', 'remote', 'browser-ext'],
  media: ['player', 'music', 'reader', 'streaming'],
  social: ['messaging', 'tools'],
  system: ['screenshot', 'launcher', 'files', 'transfer', 'phone', 'backup'],
  security: ['passwords', 'privacy'],
  games: ['games', 'emulator'],
  finance: ['budget', 'investing', 'payments'],
  shopping: ['shopping', 'food'],
  travel: ['travel', 'navigation'],
  health: ['fitness', 'wellness'],
  life: ['lifestyle', 'weather', 'sports'],
  education: ['learning', 'reference'],
  dev: DEV_SHELVES,
};
const DEV = 'dev';
// Shelves smaller than this stay out of the chip row; the overview lists them.
const SMALL_SHELF = 30;
/** Full shelf value for a (major, sub) pair: dev subs are already full paths. */
function shelfValue(major: string, sub: string): string {
  return major === DEV ? sub : `${major}/${sub}`;
}
/** Which major a shelf value belongs to ("" for none). */
function majorOf(shelf: string): string {
  if (!shelf) return '';
  if (shelf === DEV || SHELF_SUBS[DEV].includes(shelf)) return DEV;
  return shelf.split('/')[0] ?? '';
}
function validShelf(s: string): boolean {
  if (!s) return true;
  if (s === DEV || SHELF_SUBS[DEV].includes(s)) return true;
  const [major, sub, rest] = s.split('/');
  if (rest !== undefined || major === DEV) return false;
  const subs = SHELF_SUBS[major];
  if (!subs) return false;
  return sub === undefined || subs.includes(sub);
}

export async function generateMetadata({
  params: { locale },
}: {
  params: { locale: string };
}): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'appsPage' });
  return { alternates: alternatesFor(locale, '/apps'), title: t('title'), description: t('lead') };
}

export default async function AppsPage({
  params: { locale },
  searchParams,
}: {
  params: { locale: string };
  searchParams: { os?: string; kind?: string; shelf?: string; sort?: string; page?: string };
}) {
  enterLocale(locale);
  const t = await getTranslations('appsPage');
  const tr = await getTranslations('rank');
  const ti = await getTranslations('ios');
  const cn = await getTranslations('catnav');

  const os = (OSES as string[]).includes(searchParams.os ?? '') ? (searchParams.os as OS) : '';
  // Form: GUI apps or command-line tools. Old links may also carry
  // ?category=; it is no longer a filter here and is simply ignored.
  const kind: AppKind | '' = (KINDS as string[]).includes(searchParams.kind ?? '') ? (searchParams.kind as AppKind) : '';
  const shelf = validShelf(searchParams.shelf ?? '') ? (searchParams.shelf ?? '') : '';
  const major = majorOf(shelf);
  const sort: AppSort = (SORTS as string[]).includes(searchParams.sort ?? '') ? (searchParams.sort as AppSort) : 'hot';
  const page = Math.max(1, Math.floor(Number(searchParams.page)) || 1);

  const [{ items, total }, counts, overview] = await Promise.all([
    getApps({ os, kind, shelf, sort, limit: PER_PAGE, page }),
    getShelfCounts(),
    getOverview(),
  ]);
  // A shelf with nothing on it stays out of the filter until the boards job
  // counts something there; the one being viewed always shows. Without the
  // counts every shelf shows.
  const shown = (major: string, sub: string) => {
    const v = shelfValue(major, sub);
    return counts === null || (counts[v] ?? 0) > 0 || v === shelf;
  };
  const subsOf = (major: string) => SHELF_SUBS[major].filter((sub) => shown(major, sub));
  const majors = SHELF_MAJORS.filter((m) => m === major || subsOf(m).length > 0);
  const countOf = (m: string) => (counts ? SHELF_SUBS[m].reduce((n, sub) => n + (counts[shelfValue(m, sub)] ?? 0), 0) : undefined);
  const now = new Date();

  /** Link to this page with some filters changed; defaults are left out. */
  const href = (over: { os?: string; kind?: string; shelf?: string; sort?: AppSort; page?: number }) => {
    const v = { os, kind, shelf, sort, page, ...over };
    const q = new URLSearchParams();
    if (v.os) q.set('os', v.os);
    if (v.kind) q.set('kind', v.kind);
    if (v.shelf) q.set('shelf', v.shelf);
    if (v.sort !== 'hot') q.set('sort', v.sort);
    if (v.page > 1) q.set('page', String(v.page));
    const s = q.toString();
    return s ? `/apps?${s}` : '/apps';
  };

  const majorLabel = (m: string) => tr(`shelfM_${m}` as never) as string;
  const subLabel = (value: string) => tr(shelfLabelKey(value) as never) as string;
  const sortLabel: Record<AppSort, string> = { hot: t('sortHot'), popular: t('sortPopular'), new: t('sortNew') };
  const sortRule: Record<AppSort, string> = { hot: t('ruleHot'), popular: t('rulePopular'), new: t('ruleNew') };

  // What is being shown, for the count line above the grid.
  const kindName: Record<AppKind, string> = { app: tr('appsKindApp'), cli: tr('appsKindCli') };
  const scope = [kind ? kindName[kind] : '', os ? OS_NAME[os] : '', shelf && shelf !== major ? subLabel(shelf) : major ? majorLabel(major) : '']
    .filter(Boolean)
    .join(' · ');

  // Shelves by how many apps they hold; "dev" is a view of its own, last and dashed.
  const shelfChips: NavChip[] = majors
    .filter((m) => m !== DEV)
    .map((m) => ({ key: m, label: majorLabel(m), href: href({ shelf: m, page: 1 }), count: countOf(m), active: major === m }))
    .sort((a, z) => (z.count ?? 0) - (a.count ?? 0));
  const devChip: NavChip | undefined = majors.includes(DEV)
    ? { key: DEV, label: majorLabel(DEV), href: href({ shelf: DEV, page: 1 }), count: countOf(DEV), active: major === DEV }
    : undefined;

  return (
    <PageShell className="flex flex-col gap-5 pb-12 md:gap-6">
      <section className="flex flex-col gap-2 pt-6 md:pt-7">
        <p className="text-sr-caption text-ink-3">{t('kicker')}</p>
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <h1 className="font-news text-[36px] font-medium leading-[1.05] tracking-[-0.02em] md:text-[56px]">{t('title')}</h1>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-sr-small text-ink-3">{sortRule[sort]}</span>
            {/* The App Store charts are their own page, not a shelf of this one. */}
            <Link href="/ios" className={srButton('quiet')}>
              {ti('entry')} →
            </Link>
          </span>
        </div>
        {/* One quiet line (design v2): the chips and the list do the explaining. */}
        <p className="max-w-[760px] text-sr-small text-ink-3">{t('lead')}</p>
      </section>

      <CategoryNav
        text={{
          label: t('filters'),
          moreAll: cn('shelvesTitle', { n: '{n}' }),
          moreSub: cn('moreSub', { n: '{n}' }),
          filters: cn('filters'),
          browse: cn('browse'),
          close: cn('close'),
          sort: cn('sort'),
          fastest: cn('fastest'),
          filtersFolded: t('kindLabel'),
        }}
        all={{ key: 'all', label: tr('appsAll'), href: href({ shelf: '', page: 1 }), active: !major }}
        chips={shelfChips.filter((c) => c.active || (c.count ?? SMALL_SHELF) >= SMALL_SHELF)}
        link={devChip}
        sub={
          major && subsOf(major).length > 1
            ? {
                label: majorLabel(major),
                all: { key: major, label: tr('appsAll'), href: href({ shelf: major, page: 1 }), count: countOf(major), active: shelf === major },
                chips: subsOf(major)
                  .map((sub) => {
                    const v = shelfValue(major, sub);
                    return { key: v, label: subLabel(v), href: href({ shelf: v, page: 1 }), count: counts?.[v], active: shelf === v };
                  })
                  .sort((a, z) => (z.count ?? 0) - (a.count ?? 0)),
              }
            : undefined
        }
        groups={[
          {
            key: 'kind',
            label: t('kindLabel'),
            items: [{ key: 'all', name: tr('appsAll') }, ...KINDS.map((k) => ({ key: k, name: kindName[k] }))].map((x) => ({
              key: x.key,
              label: x.name,
              href: href({ kind: x.key === 'all' ? '' : x.key, page: 1 }),
              active: (kind || 'all') === x.key,
            })),
          },
          {
            key: 'os',
            label: t('osLabel'),
            segmented: true,
            items: [{ key: 'all', name: t('allOs') }, ...OSES.map((o) => ({ key: o, name: OS_NAME[o] }))].map((x) => ({
              key: x.key,
              label: x.name,
              href: href({ os: x.key === 'all' ? '' : x.key, page: 1 }),
              active: (os || 'all') === x.key,
            })),
          },
        ]}
        sort={{
          label: t('sortLabel'),
          items: SORTS.map((s) => ({ key: s, label: sortLabel[s], href: href({ sort: s, page: 1 }), active: sort === s })),
        }}
        summary={[sortLabel[sort], scope].filter(Boolean).join(' · ')}
        overview={{
          title: cn('shelvesTitle', { n: shelfChips.length }),
          hint: cn('shelvesHint'),
          cards: [...shelfChips, ...(devChip ? [devChip] : [])].map((c) => ({
            ...c,
            // rank.shelfMDesc_<group> comes with the ranking line's copy; until then no line.
            desc: tr.has(`shelfMDesc_${c.key}`) ? (tr(`shelfMDesc_${c.key}` as never) as string) : undefined,
            top: overview?.shelves.find((x) => x.key === c.key)?.top.map((r) => r.name),
          })),
        }}
      />

      {items.length === 0 ? (
        <div className="flex flex-col items-start gap-3 border-b border-rule py-12">
          <p className="font-news text-[24px] leading-tight">{t('emptyHead')}</p>
          <p className="max-w-[560px] text-sr-small text-ink-2">{t('emptyBody')}</p>
          {(os || kind || shelf) && (
            <Link href={href({ os: '', kind: '', shelf: '', page: 1 })} className="inline-flex min-h-11 items-center text-sr-small font-semibold underline underline-offset-4 md:min-h-0">
              {t('clear')}
            </Link>
          )}
        </div>
      ) : (
        <>
          <p className="-mb-2 text-sr-caption text-ink-3">
            {scope ? t('countIn', { scope, n: fmtInt(total) }) : t('count', { n: fmtInt(total) })}
          </p>
          <section className="grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((a) => (
              <AppTile key={a.externalId} app={a} now={now} />
            ))}
          </section>
          <Pagination tone="sr" page={page} perPage={PER_PAGE} totalCount={total} cap={BOARD_CAP} href={(p) => href({ page: p })} />
        </>
      )}

      <footer className="flex flex-col gap-1 border-t-2 border-ink pt-3 text-[13px] leading-relaxed text-ink-2">
        <span>
          <span className="font-semibold text-ink">{t('rulesLabel')}</span> {t('rules')}
        </span>
        <span>
          {t('altsNote')}{' '}
          <Link href="/alternatives" className="font-semibold text-ink underline underline-offset-4">
            {t('altsLink')}
          </Link>
        </span>
      </footer>
    </PageShell>
  );
}
