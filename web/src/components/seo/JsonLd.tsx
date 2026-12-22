import { jsonLd } from '@/lib/seo-core';

/** Structured data for search engines; the body is escaped so external text cannot close the script. */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(data) }} />;
}
