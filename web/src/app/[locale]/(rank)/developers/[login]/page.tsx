import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import {
  categoryLabel,
  findCategory,
  getCategoryTree,
  getDeveloper,
  getFacets,
  getReposByOwner,
  getTrends,
  type DeveloperBoard,
} from '@/lib/data';
import { dailySeries } from '@/lib/front-page';
import { DailyBars, fmtInt, fmtTotal } from '@/components/ui';
import { PageShell } from '@/components/rank/PageShell';
import { alternatesFor } from '@/lib/seo';

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

async function load(login: string) {
  if (!LOGIN.test(login)) return null;
  // Ranks are read from the all-domains boards, or from the default (ai) ones
  // when off both; the figures always cover all domains, like the project list.
  const [inAi, inAll, repos] = await Promise.all([
    getDeveloper(login, 'ai'),
    getDeveloper(login, 'all'),
    getReposByOwner(login, 50),
  ]);
  const ranked = (p: typeof inAi) => !!p && (p.ranks.rising != null || p.ranks.merit != null);
  const profile = (ranked(inAll) || !ranked(inAi) ? inAll : inAi) ?? inAi;
  // An unreachable API is an error page, not a cached "no such developer".
  if (!profile && repos.failed) throw new Error(`developer ${login}: API unavailable`);
  if (!profile && repos.items.length === 0) return null;
  return { profile, whole: inAll?.row ?? null, repos };
}

export async function generateMetadata({
  params: { locale, login },
}: {
  params: { locale: string; login: string };
}): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'devs' });
  const data = await load(login);
  if (!data) return { robots: { index: false } };
  const name = data.profile?.name || login;
  return {
    alternates: alternatesFor(locale, `/developers/${login}`),
    title: t('metaTitle', { name }),
    description: data.profile?.bio || t('metaDesc', { name, n: data.repos.total }),
  };
}

function Gain({ value, strong = false }: { value: number | null | undefined; strong?: boolean }) {
  if (value == null) return <span className="text-ink-3">—</span>;
  return (
    <span className={`tabular-nums ${value > 0 ? 'text-signal' : 'text-ink-3'} ${strong ? 'font-semibold' : ''}`}>
      {value > 0 ? `+${fmtInt(value)}` : fmtInt(value)}
    </span>
  );
}

function SectionHead({ title, note }: { title: string; note?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 border-t-2 border-ink pt-2.5">
      <h2 className="font-news text-[20px] font-medium">{title}</h2>
      {note && <span className="text-[12px] text-ink-3">{note}</span>}
    </div>
  );
}

export default async function DeveloperPage({ params: { locale, login } }: { params: { locale: string; login: string } }) {
  enterLocale(locale);
  const data = await load(login);
  if (!data) notFound();
  const { profile, whole, repos } = data;
  const [t, r, tree, facets] = await Promise.all([
    getTranslations('devs'),
    getTranslations('rank'),
    getCategoryTree(),
    getFacets(),
  ]);
  const zh = locale.startsWith('zh');
  const name = profile?.name || login;
  const sum = (f: (x: (typeof repos.items)[number]) => number | null) =>
    repos.items.length ? repos.items.reduce((n, x) => n + (f(x) ?? 0), 0) : null;

  // Figures: the developer's all-domains board row where they have one, else
  // summed over the tracked repos; either way every domain counts.
  const row = whole;
  const stats = {
    repos: row?.repoCount ?? repos.total,
    total: row?.totalStars ?? sum((x) => x.stars) ?? 0,
    week: row?.growth7 ?? sum((x) => x.weeklyIncrease),
    today: row?.growth ?? sum((x) => x.dailyIncrease),
  };

  const typeLabel = (key: string) =>
    r.has(`typeFacet.${key}`) ? r(`typeFacet.${key}` as never) : (facets.find((f) => f.key === key)?.name ?? key);
  const kindOf = (type?: string | null, paths?: string[]) => {
    const leaf = paths?.[0] ? findCategory(tree, paths[0]) : undefined;
    return [type && type !== 'software' ? typeLabel(type) : null, leaf ? categoryLabel(leaf, locale) : null]
      .filter(Boolean)
      .join(' · ');
  };
  const taglineOf = (x: { taglineZh?: string; taglineEn?: string; description?: string | null }) =>
    (zh ? x.taglineZh : x.taglineEn) || x.taglineEn || x.description || '';

  // The representative repo: v2's, else the tracked repo gaining most this week.
  const byWeek = [...repos.items].sort((a, z) => (z.weeklyIncrease ?? 0) - (a.weeklyIncrease ?? 0))[0];
  const hr = row?.hotRepo;
  const hotName = hr?.id ?? byWeek?.fullName;
  const hotCard = repos.items.find((x) => x.fullName === hotName);
  const hot = hotName
    ? {
        fullName: hotName,
        tagline: hr ? taglineOf(hr) : hotCard ? taglineOf(hotCard) : '',
        kind: hr ? kindOf(hr.type, hr.domain) : kindOf(hotCard?.type, hotCard?.categoryPath),
        stars: hr?.stars ?? hotCard?.stars ?? 0,
        week: hr?.d7 ?? hotCard?.weeklyIncrease ?? null,
        month: hotCard?.monthlyIncrease ?? null,
        spark: row?.spark ?? [],
      }
    : null;
  if (hot && hot.spark.length === 0) {
    const tr = await getTrends([hot.fullName], 31);
    hot.spark = dailySeries(tr[hot.fullName]).slice(-30);
  }

  // Recent activity: the latest releases, then the repos pushed to most recently.
  const activity = [
    ...(profile?.releases ?? []).map((x) => ({ at: x.publishedAt, repo: x.id, text: t('actRelease'), tag: x.tag })),
    ...repos.items.filter((x) => x.pushedAt).map((x) => ({ at: x.pushedAt, repo: x.fullName, text: t('actPush'), tag: '' })),
  ]
    .sort((a, z) => z.at.localeCompare(a.at))
    .slice(0, 8);
  const day = (iso: string) => (iso ? iso.slice(0, 10) : '');

  const rankLine = (b: DeveloperBoard) => {
    const rank = profile?.ranks[b];
    const boardName = b === 'rising' ? r('boardRising') : r('boardMerit');
    // Links go to the board the label names, the default (ai) one only when it says so.
    const q = new URLSearchParams();
    if (b !== 'rising') q.set('board', b);
    if (profile?.domain !== 'ai') q.set('domain', profile?.domain ?? 'all');
    const page = rank ? Math.ceil(rank / 50) : 1;
    if (page > 1) q.set('page', String(page));
    const s = q.toString();
    return { label: boardName, value: rank ? `#${fmtInt(rank)}` : '—', href: s ? `/developers?${s}` : '/developers' };
  };
  const ranks = [rankLine('rising'), rankLine('merit')];
  const avatar = profile?.avatarUrl ?? `https://github.com/${login}.png?size=176`;
  const sub = ['@' + login, profile?.company?.replace(/^@/, ''), profile?.location].filter(Boolean).join(' · ');
  const blog = profile?.blog ? (profile.blog.startsWith('http') ? profile.blog : `https://${profile.blog}`) : null;

  const linkBtn = 'inline-flex h-11 items-center gap-1.5 whitespace-nowrap rounded border px-3 text-[13px] font-semibold md:h-[34px]';

  return (
    <PageShell className="flex flex-col gap-6 pb-12 pt-5 md:pt-7">
      <p className="text-sr-caption text-ink-3">
        <Link href="/developers" className="hover:text-ink hover:underline">
          {t('title')}
        </Link>{' '}
        › <span className="text-ink-2">{name}</span>
      </p>

      <section className="grid grid-cols-[64px_minmax(0,1fr)] items-start gap-x-3.5 gap-y-3 md:grid-cols-[88px_minmax(0,1fr)_auto] md:gap-x-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={avatar} alt="" className="h-16 w-16 rounded-full border border-rule bg-sunk md:h-[88px] md:w-[88px]" />
        <div className="min-w-0">
          <h1 className="break-words font-news text-[28px] font-medium leading-[1.1] [overflow-wrap:anywhere] md:text-[40px]">{name}</h1>
          <p className="mt-1 break-words text-sr-small text-ink-3 [overflow-wrap:anywhere]">{sub}</p>
          {profile?.bio && <p className="mt-2.5 max-w-[640px] text-[15px] text-ink-2">{profile.bio}</p>}
        </div>
        <div className="col-span-2 flex flex-wrap gap-2 md:col-span-1">
          <a href={`https://github.com/${login}`} target="_blank" rel="noopener noreferrer" className={`${linkBtn} border-ink bg-ink text-paper`}>
            {t('followGithub')}
          </a>
          {profile?.twitterUsername && (
            <a
              href={`https://x.com/${profile.twitterUsername}`}
              target="_blank"
              rel="noopener noreferrer"
              className={`${linkBtn} border-rule text-ink hover:border-ink-3`}
            >
              𝕏 @{profile.twitterUsername}
            </a>
          )}
          {blog && (
            <a href={blog} target="_blank" rel="noopener noreferrer nofollow" className={`${linkBtn} border-rule text-ink hover:border-ink-3`}>
              {t('site')}
            </a>
          )}
        </div>
      </section>

      <dl className="grid grid-cols-2 border-y border-rule md:grid-cols-[repeat(5,minmax(0,1fr))]">
        {[
          { k: t('statWeek'), v: <Gain value={stats.week} strong /> },
          { k: t('statToday'), v: <Gain value={stats.today} /> },
          { k: t('statTotal'), v: fmtInt(stats.total) },
          { k: t('statRepos'), v: fmtInt(stats.repos) },
          {
            k: `${t('statRank')} · ${profile?.domain === 'ai' ? t('domainAi') : t('domainAll')}`,
            v: (
              <span className="flex flex-wrap gap-x-3 text-[15px]">
                {ranks.map((x) => (
                  <Link key={x.label} href={x.href} className="whitespace-nowrap hover:underline">
                    <span className="font-normal text-ink-3">{x.label}</span> {x.value}
                  </Link>
                ))}
              </span>
            ),
          },
        ].map((s, i) => (
          <div
            key={s.k}
            className={`flex min-w-0 flex-col-reverse border-b border-rule py-3 md:border-b-0 md:border-r md:pl-4 md:last:border-r-0 ${i === 0 ? 'md:pl-0' : ''} ${i === 4 ? 'col-span-2 md:col-span-1' : ''}`}
          >
            <dt className="text-[12px] text-ink-3">{s.k}</dt>
            <dd className="text-[22px] font-semibold tabular-nums">{s.v}</dd>
          </div>
        ))}
      </dl>

      {hot && (
        <section className="flex flex-col gap-3">
          <SectionHead title={t('featTitle')} note={row?.hotRepo ? t('featNote') : t('featNoteFallback')} />
          <div className="grid grid-cols-1 items-center gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,420px)] md:gap-7">
            <div className="min-w-0">
              <Link href={`/repo/${hot.fullName}`} className="block break-words text-[20px] font-semibold hover:underline">
                <span className="font-normal text-ink-3">{hot.fullName.split('/')[0]}/</span>
                {hot.fullName.split('/')[1]}
              </Link>
              {hot.tagline && <p className="my-1 text-[15px] text-ink-2">{hot.tagline}</p>}
              {hot.kind && <p className="text-[12px] text-ink-3">{hot.kind}</p>}
              <div className="mt-2.5 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-ink-3">
                <span>
                  <b className="block text-[16px] text-ink">
                    <Gain value={hot.week} strong />
                  </b>
                  {t('week')}
                </span>
                <span>
                  <b className="block text-[16px] text-ink">
                    <Gain value={hot.month} />
                  </b>
                  {t('month')}
                </span>
                <span>
                  <b className="block text-[16px] font-semibold tabular-nums text-ink">{fmtInt(hot.stars)}</b>
                  {t('total')}
                </span>
              </div>
            </div>
            {hot.spark.length > 1 ? (
              <DailyBars
                values={hot.spark}
                days={30}
                height={90}
                label={t('bars', { name: hot.fullName })}
                className="border-b border-rule"
              />
            ) : (
              <span className="hidden md:block" />
            )}
          </div>
        </section>
      )}

      <section className="flex flex-col">
        <SectionHead title={t('allTitle')} note={t('allNote', { n: repos.total })} />
        {repos.items.length === 0 ? (
          <p className="py-4 text-sr-small text-ink-3">{t('allEmpty')}</p>
        ) : (
          <>
            <div className="mt-2 hidden grid-cols-[minmax(0,1fr)_140px_90px_90px_100px] gap-x-4 border-b border-ink py-1.5 text-[12px] text-ink-3 md:grid">
              <span>{t('colRepo')}</span>
              <span>{t('colKind')}</span>
              <span className="text-right">{t('today')}</span>
              <span className="text-right">{t('week')}</span>
              <span className="text-right">{t('total')}</span>
            </div>
            <ul>
              {repos.items.map((x) => {
                const line = taglineOf(x);
                return (
                  <li
                    key={x.fullName}
                    className="grid grid-cols-[minmax(0,1fr)_72px] items-center gap-x-2.5 gap-y-1 border-b border-rule py-2.5 md:grid-cols-[minmax(0,1fr)_140px_90px_90px_100px] md:gap-x-4"
                  >
                    <div className="min-w-0">
                      <Link href={`/repo/${x.fullName}`} className="block truncate text-[14px] font-semibold hover:underline">
                        {x.name}
                      </Link>
                      {line && <p className="truncate text-[13px] text-ink-2">{line}</p>}
                    </div>
                    <span className="hidden truncate text-[12px] text-ink-3 md:block">{kindOf(x.type, x.categoryPath) || '—'}</span>
                    <span className="hidden text-right text-[14px] md:block">
                      <Gain value={x.dailyIncrease} />
                    </span>
                    <span className="hidden text-right text-[14px] md:block">
                      <Gain value={x.weeklyIncrease} strong />
                    </span>
                    <span className="text-right text-[14px] tabular-nums">
                      {fmtTotal(x.stars)}
                      <span className="block text-[11px] md:hidden">
                        <Gain value={x.weeklyIncrease} />
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      {activity.length > 0 && (
        <section className="flex flex-col">
          <SectionHead title={t('actTitle')} />
          <ul className="mt-1">
            {activity.map((a, i) => (
              <li key={i} className="grid grid-cols-[84px_minmax(0,1fr)] gap-3 border-b border-rule py-2 text-[13px] md:grid-cols-[110px_minmax(0,1fr)]">
                <time dateTime={a.at} className="font-mono text-[12px] text-ink-3">
                  {day(a.at)}
                </time>
                <span className="min-w-0 break-words">
                  {a.text}{' '}
                  <Link href={`/repo/${a.repo}`} className="font-semibold hover:underline">
                    {a.repo.split('/')[1] ?? a.repo}
                  </Link>
                  {a.tag && <span className="ml-1.5 font-mono text-[12px] text-ink-3">{a.tag}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PageShell>
  );
}
