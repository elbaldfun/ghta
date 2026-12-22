import type { MetadataRoute } from 'next';
import { routing } from '@/i18n/routing';
import { getCategoryTree, getDevelopers, getFacets } from '@/lib/data';
import { apiGet } from '@/lib/api/client';
import { listPosts } from '@/lib/blog';
import { FILTER_LANGS } from '@/lib/rank-data';
import { boardPath } from '@/lib/board-url';
import { SITE_URL } from '@/lib/seo';
import { IOS_CHARTS, IOS_COUNTRIES, IOS_GENRES, appPath, chartPath, getChart, newPath } from '@/lib/api/ios';

type Entry = MetadataRoute.Sitemap[number];

// Rebuilt at most hourly rather than per request. A run that could not reach
// the backend throws instead (see below), and Next keeps serving the last
// complete sitemap until a later run succeeds.
export const revalidate = 3600;

/** Repo pages listed: the tops of the 7-day and all-time boards, merged. */
// × 50 per request (the API's cap) × 2 boards; about 1,000 with a category remain after
// de-duplication (12-22: 10 pages gave 572, 15 gave 877, 20 gave 1,197).
const REPO_PAGES = 18;
/** Repo pages are listed in these locales only; each page still declares all of them via hreflang. */
const REPO_LOCALES = ['en', 'zh'] as const;
/** App Store apps listed per overall chart (country × free/paid/grossing). */
const IOS_TOP_APPS = 10;
/** Backend requests in flight at once: web and api share one small machine. */
const CONCURRENCY = 5;

/** Run `tasks` with at most `limit` in flight; results keep the tasks' order. */
async function pooled<T>(tasks: (() => Promise<T>)[], limit = CONCURRENCY): Promise<T[]> {
  const out = new Array<T>(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      out[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return out;
}

/** One entry per locale for a page every locale has, with hreflang alternates. */
function everyLocale(path: string, extra: Omit<Entry, 'url' | 'alternates'> = {}): Entry[] {
  const languages = Object.fromEntries(routing.locales.map((l) => [l, `${SITE_URL}/${l}${path}`]));
  return routing.locales.map((locale) => ({ url: `${SITE_URL}/${locale}${path}`, alternates: { languages }, ...extra }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [];
  let failed = 0;

  entries.push(...everyLocale('', { changeFrequency: 'daily', priority: 1 }));
  for (const path of ['/github', '/apps', '/models', '/developers', '/breakout', '/ai', '/alternatives']) {
    entries.push(...everyLocale(path, { changeFrequency: 'daily', priority: 0.9 }));
  }

  entries.push(...everyLocale('/mcp', { changeFrequency: 'monthly', priority: 0.5 }));

  // The board's landing pages: every domain and leaf, language and form.
  const [tree, facets] = await Promise.all([getCategoryTree(), getFacets()]);
  // Empty means the request failed: the live tree and facet list are never empty.
  if (tree.length === 0) failed++;
  if (facets.length === 0) failed++;
  for (const group of tree) {
    for (const node of [group, ...(group.children ?? [])]) {
      if (node.count > 0) entries.push(...everyLocale(boardPath({ category: node.path }), { changeFrequency: 'daily' }));
    }
  }
  for (const lang of FILTER_LANGS) entries.push(...everyLocale(boardPath({ lang }), { changeFrequency: 'daily' }));
  for (const f of facets) {
    if (f.count > 0) entries.push(...everyLocale(boardPath({ type: f.key }), { changeFrequency: 'daily' }));
  }

  // Blog index and posts. Original content, so worth crawling often.
  for (const locale of routing.locales) {
    entries.push({ url: `${SITE_URL}/${locale}/blog`, changeFrequency: 'weekly' });
    for (const post of await listPosts(locale)) {
      entries.push({
        url: `${SITE_URL}/${locale}/blog/${post.slug}`,
        lastModified: post.date || undefined,
        changeFrequency: 'weekly',
        priority: 0.8,
      });
    }
  }

  // Repo detail pages with a category: the top of the 7-day board and of the
  // stars board, merged. Listed in en and zh only, without alternates (the
  // pages carry their own hreflang), which keeps the file small.
  type Card = { owner: string; name: string; domain?: string[] };
  const lists = await pooled(
    (['weekly', 'stars'] as const).flatMap((sort) =>
      Array.from(
        { length: REPO_PAGES },
        (_, i) => () =>
          apiGet<{ data: Card[] }>(`/repos?${new URLSearchParams({ sort, limit: '50', page: String(i + 1) })}`, 3600),
      ),
    ),
  );
  failed += lists.filter((r) => r.error !== null).length;
  const repos = new Set<string>();
  for (const r of lists) {
    if (r.error !== null) continue;
    for (const c of r.data.data ?? []) if (c.domain?.length) repos.add(`${c.owner}/${c.name}`);
  }
  for (const full of repos) {
    for (const locale of REPO_LOCALES) {
      entries.push({ url: `${SITE_URL}/${locale}/repo/${full}`, changeFrequency: 'daily' });
    }
  }

  // Developer pages: the top of both default boards (best-effort).
  const devs = new Set<string>();
  for (const board of ['rising', 'merit'] as const) {
    const { items } = await getDevelopers(board, 'ai', 50, 1);
    if (items.length === 0) failed++; // both default boards always have people
    for (const d of items) devs.add(d.login);
  }
  for (const login of devs) entries.push(...everyLocale(`/developers/${login}`, { changeFrequency: 'weekly' }));

  // App Store: every chart page (5 storefronts × 3 charts × overall + 25
  // genres) and each storefront's new-apps view, plus the head of each
  // overall chart. Other app pages are left to links; the ones off every
  // chart for a week are noindex anyway.
  const iosApps = new Set<string>();
  for (const country of IOS_COUNTRIES) {
    entries.push(...everyLocale(newPath(country), { changeFrequency: 'daily' }));
    for (const chart of IOS_CHARTS) {
      for (const genre of ['all', ...IOS_GENRES]) {
        entries.push(...everyLocale(chartPath(country, chart, genre), { changeFrequency: 'daily' }));
      }
    }
  }
  const charts = await pooled(IOS_COUNTRIES.flatMap((country) => IOS_CHARTS.map((chart) => () => getChart(country, chart))));
  // A chart without a snapshot is a 404; it only costs its top apps here and
  // must not hold every later sitemap back, so charts do not count as failures.
  for (const res of charts) {
    if (res.error !== null) continue;
    for (const e of res.data.entries.filter((e) => e.app.ratings > 0).slice(0, IOS_TOP_APPS)) iosApps.add(e.app.id);
  }
  for (const id of iosApps) entries.push(...everyLocale(appPath(id), { changeFrequency: 'daily' }));

  // Some data could not be fetched. At build time ship what there is (an
  // hour's revalidate replaces it); at run time fail the regeneration so the
  // last complete sitemap stays in the cache.
  if (failed > 0 && process.env.NEXT_PHASE !== 'phase-production-build') {
    throw new Error(`sitemap: ${failed} backend requests failed; keeping the previous sitemap`);
  }

  return entries;
}
