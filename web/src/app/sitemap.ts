import type { MetadataRoute } from 'next';
import { routing } from '@/i18n/routing';
import { getCategoryTree, getDevelopers, getFacets, searchRepos } from '@/lib/data';
import { listPosts } from '@/lib/blog';
import { FILTER_LANGS } from '@/lib/rank-data';
import { boardPath } from '@/lib/board-url';
import { SITE_URL } from '@/lib/seo';
import { IOS_CHARTS, IOS_COUNTRIES, IOS_GENRES, appPath, chartPath, getChart, newPath } from '@/lib/api/ios';

type Entry = MetadataRoute.Sitemap[number];

/** One entry per locale for a page every locale has, with hreflang alternates. */
function everyLocale(path: string, extra: Omit<Entry, 'url' | 'alternates'> = {}): Entry[] {
  const languages = Object.fromEntries(routing.locales.map((l) => [l, `${SITE_URL}/${l}${path}`]));
  return routing.locales.map((locale) => ({ url: `${SITE_URL}/${locale}${path}`, alternates: { languages }, ...extra }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [];

  entries.push(...everyLocale('', { changeFrequency: 'daily', priority: 1 }));
  for (const path of ['/github', '/apps', '/models', '/developers', '/breakout', '/ai', '/alternatives']) {
    entries.push(...everyLocale(path, { changeFrequency: 'daily', priority: 0.9 }));
  }

  entries.push(...everyLocale('/mcp', { changeFrequency: 'monthly', priority: 0.5 }));

  // The board's landing pages: every domain and leaf, language and form.
  const [tree, facets] = await Promise.all([getCategoryTree(), getFacets()]);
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

  // Top repo detail pages (best-effort; skipped if the backend is unreachable).
  const res = await searchRepos({ sort: 'stars', page: 1, perPage: 50 });
  if (res.error === null) {
    for (const repo of res.data.items) {
      entries.push(...everyLocale(`/repo/${repo.owner}/${repo.name}`, { changeFrequency: 'weekly' }));
    }
  }

  // Developer pages: the top of both default boards (best-effort).
  const devs = new Set<string>();
  for (const board of ['rising', 'merit'] as const) {
    for (const d of (await getDevelopers(board, 'ai', 50, 1)).items) devs.add(d.login);
  }
  for (const login of devs) entries.push(...everyLocale(`/developers/${login}`, { changeFrequency: 'weekly' }));

  // App Store: every chart page (5 storefronts × 3 charts × overall + 25
  // genres), each storefront's new-apps view, and the apps on the overall
  // charts. Other app pages are left to links; the ones off every chart for
  // a week are noindex anyway.
  const iosApps = new Set<string>();
  for (const country of IOS_COUNTRIES) {
    entries.push(...everyLocale(newPath(country), { changeFrequency: 'daily' }));
    for (const chart of IOS_CHARTS) {
      for (const genre of ['all', ...IOS_GENRES]) {
        entries.push(...everyLocale(chartPath(country, chart, genre), { changeFrequency: 'daily' }));
      }
      const res = await getChart(country, chart);
      if (res.error === null) for (const e of res.data.entries) if (e.app.ratings > 0) iosApps.add(e.app.id);
    }
  }
  for (const id of iosApps) entries.push(...everyLocale(appPath(id), { changeFrequency: 'daily' }));

  return entries;
}
