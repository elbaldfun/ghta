import type { Metadata } from 'next';
import { enterLocale } from '@/i18n/locale';
import { boardFilters, type BoardQuery } from '@/lib/board-url';
import { boardMetadata, redirectToCanonical } from '@/components/rank/GithubBoard';
import { GithubList } from '@/components/rank/GithubList';

export async function generateMetadata({ params: { locale } }: { params: { locale: string } }): Promise<Metadata> {
  return boardMetadata(locale, {});
}

export default async function GithubPage({
  params: { locale },
  searchParams,
}: {
  params: { locale: string };
  searchParams: BoardQuery;
}) {
  enterLocale(locale);
  const filters = boardFilters({}, searchParams);
  redirectToCanonical(locale, '/github', filters);
  return <GithubList locale={locale} filters={filters} />;
}
