import { Link } from '@/i18n/navigation';
import { DailyBars, fmtInt, fmtTotal } from '@/components/ui';

/** Everything a row shows, resolved by the page (v2 fields or fallbacks). */
export interface DeveloperRowData {
  login: string;
  name: string;
  company?: string;
  avatarUrl?: string;
  /** Stars gained over 7 days and today, across owned repos; null = unknown. */
  week: number | null;
  today: number | null;
  total: number;
  repo?: {
    fullName: string;
    tagline?: string;
    /** "智能体 · 编码智能体": the repo's form and sub-domain. */
    kind?: string;
    /** Daily new stars, oldest first; empty = no chart. */
    spark: number[];
  };
}

export interface DeveloperRowText {
  week: string;
  today: string;
  total: string;
  /** Spoken chart label with {name}. */
  bars: string;
}

/** The desktop grid, shared with the column headings. */
export const DEV_COLS =
  'lg:grid-cols-[40px_230px_minmax(0,1fr)_150px_68px_64px_76px] xl:grid-cols-[44px_270px_minmax(0,1fr)_176px_84px_80px_92px]';

function Avatar({ src, name }: { src?: string; name: string }) {
  const box = 'h-10 w-10';
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" className={`${box} shrink-0 rounded-full border border-rule bg-sunk`} />
  ) : (
    <span
      aria-hidden="true"
      className={`${box} inline-flex shrink-0 items-center justify-center rounded-full border border-rule bg-sunk text-[14px] font-semibold text-ink-2`}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Gain({ value, strong = false }: { value: number | null; strong?: boolean }) {
  if (value == null) return <span className="text-ink-3">—</span>;
  return (
    <span className={`tabular-nums ${value > 0 ? 'text-signal' : 'text-ink-3'} ${strong ? 'font-bold' : ''}`}>
      {value > 0 ? `+${fmtInt(value)}` : fmtInt(value)}
    </span>
  );
}

/** "owner/name" with the owner quiet. */
function RepoName({ fullName }: { fullName: string }) {
  const [owner, name] = fullName.split('/');
  return (
    <Link href={`/repo/${fullName}`} className="block truncate text-[14px] font-semibold text-ink hover:underline">
      <span className="font-normal text-ink-3">{owner}/</span>
      {name}
    </Link>
  );
}

/**
 * One developer: who (avatar, name, @login · company), what (their
 * representative repo: name, one line, form and sub-domain), how it's going
 * (the repo's 30 daily bars) and the numbers (7-day, today, total). Growth is
 * always signal orange; the rank carries no colour.
 */
export function DeveloperRow({ rank, dev, text }: { rank: number; dev: DeveloperRowData; text: DeveloperRowText }) {
  const href = `/developers/${dev.login}`;
  const handle = ['@' + dev.login, dev.company].filter(Boolean).join(' · ');
  return (
    <li className={`grid grid-cols-[28px_40px_minmax(0,1fr)] items-start gap-x-2.5 border-b border-rule py-3 lg:items-center lg:gap-x-4 ${DEV_COLS}`}>
      <span className="pt-2.5 text-[16px] font-medium tabular-nums lg:pt-0 lg:text-[20px]">{rank}</span>

      {/* Phones: avatar in its own column, then everything stacked. */}
      <Link href={href} className="lg:hidden" tabIndex={-1} aria-hidden="true">
        <Avatar src={dev.avatarUrl} name={dev.name} />
      </Link>
      <div className="min-w-0 lg:hidden">
        <Link href={href} className="block truncate text-[15px] font-semibold hover:underline">
          {dev.name}
        </Link>
        <p className="truncate text-[12px] text-ink-3">{handle}</p>
        <p className="mt-1 flex flex-wrap gap-x-3 whitespace-nowrap text-[12px] text-ink-2">
          <span>
            {text.week} <Gain value={dev.week} strong />
          </span>
          <span>
            {text.today} <Gain value={dev.today} />
          </span>
          <span className="tabular-nums">★ {fmtTotal(dev.total)}</span>
        </p>
        {dev.repo && (
          <div className="mt-1.5 rounded bg-sunk px-2 py-1.5">
            <RepoName fullName={dev.repo.fullName} />
            {dev.repo.tagline && <p className="truncate text-[13px] text-ink-2">{dev.repo.tagline}</p>}
          </div>
        )}
      </div>

      {/* Desktop: four blocks. */}
      <div className="hidden min-w-0 items-center gap-3 lg:flex">
        <Link href={href} tabIndex={-1} aria-hidden="true">
          <Avatar src={dev.avatarUrl} name={dev.name} />
        </Link>
        <div className="min-w-0">
          <Link href={href} className="block truncate text-[15px] font-semibold hover:underline">
            {dev.name}
          </Link>
          <p className="truncate text-[12px] text-ink-3">{handle}</p>
        </div>
      </div>
      <div className="hidden min-w-0 lg:block">
        {dev.repo ? (
          <>
            <RepoName fullName={dev.repo.fullName} />
            {dev.repo.tagline && <p className="truncate text-[13px] text-ink-2">{dev.repo.tagline}</p>}
            {dev.repo.kind && <p className="truncate text-[12px] text-ink-3">{dev.repo.kind}</p>}
          </>
        ) : (
          <span className="text-ink-3">—</span>
        )}
      </div>
      <div className="hidden lg:block">
        {dev.repo && dev.repo.spark.length > 1 ? (
          <DailyBars
            values={dev.repo.spark}
            days={30}
            height={30}
            label={text.bars.replace('{name}', dev.repo.fullName)}
            className="border-b border-rule"
          />
        ) : (
          <span className="block h-[30px] border-b border-rule" />
        )}
      </div>
      <span className="hidden text-right text-[14px] lg:block">
        <Gain value={dev.week} strong />
      </span>
      <span className="hidden text-right text-[14px] lg:block">
        <Gain value={dev.today} />
      </span>
      <span className="hidden text-right text-[14px] tabular-nums lg:block">{fmtTotal(dev.total)}</span>
    </li>
  );
}
