import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { PageShell } from '@/components/rank/PageShell';
import { CategoryNav } from '@/components/catnav/CategoryNav';
import { StorefrontPicker } from '@/components/ios/StorefrontPicker';
import { ChartRow } from '@/components/ios/ChartRow';
import { RememberCountry } from '@/components/ios/RememberCountry';
import {
  COUNTRY_COOKIE,
  IOS_CHARTS,
  IOS_COUNTRIES,
  getGenreOrder,
  chartPath,
  countryName,
  getChart,
  isChart,
  isCountry,
  isGenre,
  newPath,
  type IOSChart,
  type IOSCountry,
} from '@/lib/api/ios';
import { alternatesFor } from '@/lib/seo';

// One static page per storefront × chart × genre (390), refreshed hourly:
// the charts change once a day, at 09:00 UTC.
export const revalidate = 3600;

type Params = { locale: string; slug: string; chart: string; genre?: string[] };

/** The chart a route names, or null for one that does not exist. */
function chartOf(p: Params): { country: IOSCountry; chart: IOSChart; genre: string } | null {
  const genre = p.genre?.length === 1 ? p.genre[0] : p.genre ? null : 'all';
  if (!isCountry(p.slug) || !isChart(p.chart) || genre === null || (genre !== 'all' && !isGenre(genre))) return null;
  return { country: p.slug, chart: p.chart, genre };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const c = chartOf(params);
  if (!c) return {};
  const t = await getTranslations({ locale: params.locale, namespace: 'ios' });
  const vars = {
    country: countryName(c.country, params.locale),
    chart: t(`chart_${c.chart}`),
    genre: c.genre === 'all' ? '' : t(`g_${c.genre}` as never),
  };
  const all = c.genre === 'all';
  return {
    title: t(all ? 'pageTitleAll' : 'pageTitle', vars),
    description: t(all ? 'pageDescriptionAll' : 'pageDescription', vars),
    alternates: alternatesFor(params.locale, chartPath(c.country, c.chart, c.genre)),
  };
}

export default async function IOSChartPage({ params }: { params: Params }) {
  const c = chartOf(params);
  if (!c) notFound();
  const { locale } = params;
  enterLocale(locale);
  const t = await getTranslations('ios');
  const cn = await getTranslations('catnav');
  const [res, genreOrder] = await Promise.all([getChart(c.country, c.chart, c.genre), getGenreOrder()]);
  const page = res.data;
  const genreName = (g: string) => (g === 'all' ? t('genreAll') : t(`g_${g}` as never));
  const chartName = t(`chart_${c.chart}`);
  const country = countryName(c.country, locale);
  const heading = c.genre === 'all' ? chartName : `${genreName(c.genre)} · ${chartName}`;

  return (
    <PageShell className="flex flex-col gap-5 pb-12 md:gap-6">
      <RememberCountry name={COUNTRY_COOKIE} country={c.country} />
      <section className="flex flex-col gap-2 pt-6 md:pt-7">
        <p className="text-sr-caption text-ink-3">
          {t('kicker')} · {country}
        </p>
        {/* Country and chart sit at the title's right (design v2); the nav below is genres only. */}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 xl:flex-nowrap">
          <div className="flex min-w-0 flex-1 basis-[420px] flex-col gap-1.5">
            <h1 className="font-news text-[32px] font-medium leading-[1.05] tracking-[-0.02em] md:text-[48px]">{heading}</h1>
            <p className="text-sr-small text-ink-3">
              {t('lead')}
              {page && <> · {t('updated', { day: page.day })}</>}
            </p>
          </div>
          <StorefrontPicker
            countryLabel={t('countryLabel')}
            chartLabel={t('chartLabel')}
            close={cn('close')}
            countries={IOS_COUNTRIES.map((k) => ({
              key: k,
              label: countryName(k, locale),
              href: chartPath(k, c.chart, c.genre),
              active: k === c.country,
            }))}
            charts={[
              ...IOS_CHARTS.map((k) => ({
                key: k,
                label: t(`chart_${k}`),
                href: chartPath(c.country, k, c.genre),
                active: k === c.chart,
              })),
              // StarRank's own view, one per storefront: it drops the genre.
              { key: 'new', label: t('chart_new'), href: newPath(c.country) },
            ]}
          />
        </div>
      </section>

      {/* Genres in a fixed order (games first, then 30-day chart share), no counts: each is Apple's own top list. */}
      <CategoryNav
        text={{
          label: t('genreLabel'),
          moreAll: cn('moreAll', { n: '{n}' }),
          moreSub: cn('moreSub', { n: '{n}' }),
          filters: cn('filters'),
          browse: cn('browse'),
          close: cn('close'),
          sort: cn('sort'),
          fastest: cn('fastest'),
        }}
        all={{ key: 'all', label: genreName('all'), href: chartPath(c.country, c.chart), active: c.genre === 'all' }}
        chips={genreOrder.map((g) => ({
          key: g,
          label: genreName(g),
          href: chartPath(c.country, c.chart, g),
          active: g === c.genre,
        }))}
      />

      {!page ? (
        <p className="py-10 text-center text-sr-body text-ink-3">{res.error === 'backend HTTP 404' ? t('empty') : t('loadError')}</p>
      ) : (
        <section className="flex flex-col gap-2">
          <p className="text-sr-caption text-ink-3">
            {page.prevDay ? t('movesSince', { day: page.prevDay }) : t('noBaseline')}
          </p>
          {page.entries.length === 0 ? (
            <p className="py-10 text-center text-sr-body text-ink-3">{t('empty')}</p>
          ) : (
            <ol className="border-t border-ink">
              {page.entries.map((e) => (
                <ChartRow
                  key={e.app.id}
                  entry={e}
                  showGenre={c.genre === 'all'}
                  moveScope={t('moveScope', { country, chart: heading })}
                />
              ))}
            </ol>
          )}
        </section>
      )}
    </PageShell>
  );
}
