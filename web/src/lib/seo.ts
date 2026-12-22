import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3001';
/** The API as the public reaches it: badges are embedded in other sites' READMEs. */
export const PUBLIC_API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.starrank.dev';

/**
 * The canonical URL and hreflang alternates of one page. `path` is the page's
 * path without the locale prefix ("" for the home page, "/github/c/ai" …).
 * Every page sets this itself: one set by the layout would declare every page
 * a copy of the home page.
 */
export function alternatesFor(locale: string, path: string): Metadata['alternates'] {
  const languages = Object.fromEntries(routing.locales.map((l) => [l, `${SITE_URL}/${l}${path}`]));
  return {
    canonical: `/${locale}${path}`,
    languages: { ...languages, 'x-default': `${SITE_URL}/${routing.defaultLocale}${path}` },
  };
}

/** The site-wide share image, fixed at build time (public/og.png, 1200×630). */
export const OG_IMAGE = { url: '/og.png', width: 1200, height: 630, alt: 'StarRank' } as const;

const OG_LOCALE: Record<string, string> = {
  en: 'en_US',
  zh: 'zh_CN',
  ja: 'ja_JP',
  ko: 'ko_KR',
  es: 'es_ES',
  de: 'de_DE',
  fr: 'fr_FR',
  'pt-BR': 'pt_BR',
};

export interface PageMetaInput {
  /** The page's own title; the layout's template appends " · StarRank". */
  title: string;
  description?: string;
  /** Defaults to the canonical + hreflang set of `path`. */
  alternates?: Metadata['alternates'];
  robots?: Metadata['robots'];
  type?: 'website' | 'article';
  publishedTime?: string;
  tags?: string[];
}

/**
 * A page's metadata with Open Graph and Twitter cards that repeat its own
 * title and description. Next merges `openGraph` shallowly, so a page that
 * set only a title kept the layout's generic og:title/description; every page
 * builds the whole object here instead. og:url is the canonical URL.
 */
export async function pageMeta(locale: string, path: string, m: PageMetaInput): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'site' });
  const siteName = t('name');
  const fullTitle = `${m.title} · ${siteName}`;
  const url = `${SITE_URL}/${locale}${path}`;
  const description = m.description ?? t('tagline');
  return {
    title: m.title,
    description,
    alternates: m.alternates ?? alternatesFor(locale, path),
    ...(m.robots ? { robots: m.robots } : {}),
    openGraph: {
      type: m.type ?? 'website',
      siteName,
      locale: OG_LOCALE[locale] ?? 'en_US',
      url,
      title: fullTitle,
      description,
      images: [OG_IMAGE],
      ...(m.type === 'article' ? { publishedTime: m.publishedTime, tags: m.tags } : {}),
    },
    twitter: { card: 'summary_large_image', title: fullTitle, description, images: [OG_IMAGE.url] },
  };
}
