import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { routing, type Locale } from './routing';

export const isLocale = (s: string): s is Locale => (routing.locales as readonly string[]).includes(s);

/**
 * Pages call this instead of setRequestLocale. Paths with a dot skip the
 * middleware, so a probe like /xmlrpc.php arrives here as locale "xmlrpc.php";
 * the layout's own check does not stop the page from rendering alongside it,
 * which made `new Intl.DateTimeFormat(locale)` throw. Unknown locales 404
 * before the page fetches anything.
 */
export function enterLocale(locale: string): Locale {
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  return locale;
}
