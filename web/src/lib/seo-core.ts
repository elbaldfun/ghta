// Pure helpers behind lib/seo: text fitting for meta descriptions and safe
// JSON-LD. No Next or next-intl imports, so `npm test` can load them.

/** Search snippets cut around here; longer descriptions are truncated by the engine anyway. */
export const DESCRIPTION_MAX = 160;

const ELLIPSIS = '…';

/** Collapse whitespace (READMEs and taglines carry newlines and runs of spaces). */
export function squash(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/** GitHub descriptions use emoji shortcodes (":coffee:"), which read as noise outside GitHub. */
export function plainText(text: string | null | undefined): string {
  return squash((text ?? '').replace(/(^|\s):[a-z0-9_+-]+:(?=\s|$)/gi, '$1'));
}

/** Drop a sentence-final stop: before " · " or a title suffix it reads as a typo. */
export function noFinalStop(text: string): string {
  return text.replace(/[.。．!！]+$/u, '');
}

/**
 * Cut `text` to at most `max` characters, ending with an ellipsis. Latin text
 * is cut at the last word boundary when one is reasonably close; CJK text has
 * none and is cut at the limit. Characters are code points, so an emoji or a
 * surrogate pair is never split.
 */
export function clip(text: string, max: number): string {
  const s = squash(text);
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  if (max <= 1) return ELLIPSIS.slice(0, max);
  let cut = chars.slice(0, max - 1).join('');
  const space = cut.lastIndexOf(' ');
  if (space >= cut.length * 0.6) cut = cut.slice(0, space);
  return cut.replace(/[\s,.;:!?、，。；：·—-]+$/u, '') + ELLIPSIS;
}

/**
 * A description of `lead` followed by `tail` (the facts: stars, growth,
 * category) within `max` characters. The lead gives way first, so the facts
 * survive a long tagline; a tail too long on its own is clipped too.
 */
export function fitDescription(lead: string, tail: string, max = DESCRIPTION_MAX, sep = ' · '): string {
  const l = noFinalStop(squash(lead));
  const t = squash(tail);
  if (!t) return clip(l, max);
  if (!l) return clip(t, max);
  const room = max - Array.from(t).length - Array.from(sep).length;
  if (room < 20) return clip(`${l}${sep}${t}`, max);
  return `${clip(l, room)}${sep}${t}`;
}

/**
 * JSON for a <script type="application/ld+json"> body. Values come from
 * outside (repo descriptions, app names), and a "</script>" inside one would
 * end the element; escaping "<" (and ">", "&", the JS line separators) keeps
 * the JSON identical to a parser while no HTML tag can appear in it.
 */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export interface Crumb {
  name: string;
  /** Absolute URL. */
  url: string;
}

/** schema.org BreadcrumbList for the trail a page shows, the page itself last. */
export function breadcrumbList(trail: Crumb[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url })),
  };
}

/** schema.org ItemList of the entries a list page shows, in their order. */
export function itemList(name: string, items: Crumb[], startAt = 1) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    numberOfItems: items.length,
    itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: startAt + i, name: c.name, url: c.url })),
  };
}

/** An SPDX id ("MIT", "Apache-2.0") as the URL schema.org expects; GitHub's NOASSERTION and "other" are dropped. */
export function licenseUrl(spdx: string | null | undefined): string | undefined {
  const id = (spdx ?? '').trim();
  if (!id || /^(noassertion|other|none)$/i.test(id) || !/^[A-Za-z0-9.+-]+$/.test(id)) return undefined;
  return `https://spdx.org/licenses/${id}.html`;
}
