// Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { licenseShort } from './repo-facts.ts';
import { breadcrumbList, clip, fitDescription, itemList, jsonLd, licenseUrl, noFinalStop, plainText, squash } from './seo-core.ts';

const len = (s: string) => Array.from(s).length;

test('squash collapses whitespace and tolerates null', () => {
  assert.equal(squash('  a\n\n b\t c  '), 'a b c');
  assert.equal(squash(null), '');
});

test('clip leaves short text alone', () => {
  assert.equal(clip('Get up and running with LLMs.', 160), 'Get up and running with LLMs.');
});

test('clip cuts Latin text at a word boundary and stays within the limit', () => {
  const s = 'A fast, small and secure framework for building desktop applications with web technologies';
  const out = clip(s, 40);
  assert.ok(len(out) <= 40, out);
  assert.ok(out.endsWith('…'));
  assert.ok(!/\s…$/.test(out));
  assert.ok(s.startsWith(out.slice(0, -1)), out);
});

test('clip cuts CJK text at the limit and never splits a surrogate pair', () => {
  const zh = '一个用于在本地运行大语言模型的工具，支持多种模型格式和硬件加速，开箱即用';
  const out = clip(zh, 12);
  assert.equal(len(out), 12);
  const emoji = '🚀'.repeat(30);
  const e = clip(emoji, 10);
  assert.equal(len(e), 10);
  assert.ok(Array.from(e.slice(0, -1)).every((c) => c === '🚀'));
});

test('fitDescription keeps the facts and shortens the lead', () => {
  const lead = 'word '.repeat(80);
  const tail = '132,456 stars · +1,204 stars in 7 days · LLM Serving';
  const out = fitDescription(lead, tail);
  assert.ok(len(out) <= 160, String(len(out)));
  assert.ok(out.endsWith(tail));
});

test('fitDescription without a tail or a lead', () => {
  assert.equal(fitDescription('Only a lead', ''), 'Only a lead');
  assert.equal(fitDescription('', '1 star'), '1 star');
  assert.ok(len(fitDescription('x', 'y'.repeat(300))) <= 160);
});

test('jsonLd cannot close the script element', () => {
  const out = jsonLd({ description: 'evil </script><script>alert(1)</script> & co' });
  assert.ok(!out.includes('<'));
  assert.ok(!out.includes('>'));
  assert.ok(!/<\/script/i.test(out));
  // Still the same data to a JSON parser.
  assert.deepEqual(JSON.parse(out), { description: 'evil </script><script>alert(1)</script> & co' });
});

test('jsonLd escapes the JS line separators', () => {
  const out = jsonLd({ a: 'x\u2028y\u2029z' });
  assert.ok(!out.includes('\u2028') && !out.includes('\u2029'));
  assert.equal(JSON.parse(out).a, 'x\u2028y\u2029z');
});

test('breadcrumbList and itemList number their entries', () => {
  const bc = breadcrumbList([
    { name: 'GitHub', url: 'https://s/en/github' },
    { name: 'ollama/ollama', url: 'https://s/en/repo/ollama/ollama' },
  ]);
  assert.deepEqual(
    bc.itemListElement.map((e) => [e.position, e.name]),
    [
      [1, 'GitHub'],
      [2, 'ollama/ollama'],
    ],
  );
  const il = itemList('Best', [{ name: 'a/b', url: 'u' }], 25);
  assert.equal(il.itemListElement[0].position, 25);
  assert.equal(il.numberOfItems, 1);
});

test('licenseUrl takes SPDX ids only', () => {
  assert.equal(licenseUrl('MIT'), 'https://spdx.org/licenses/MIT.html');
  assert.equal(licenseUrl('Apache-2.0'), 'https://spdx.org/licenses/Apache-2.0.html');
  assert.equal(licenseUrl('NOASSERTION'), undefined);
  assert.equal(licenseUrl(''), undefined);
  assert.equal(licenseUrl('bad id"><'), undefined);
});

test('fitDescription drops a final stop on the lead before the facts', () => {
  assert.equal(fitDescription('Run LLMs locally.', '1 star'), 'Run LLMs locally · 1 star');
  assert.equal(fitDescription('在本地运行大模型。', '1 星'), '在本地运行大模型 · 1 星');
});

test('plainText drops emoji shortcodes but keeps colons in text', () => {
  assert.equal(plainText(':coffee: 老司机在 Java 技术领域的十年积累。'), '老司机在 Java 技术领域的十年积累。');
  assert.equal(plainText('Fast :rocket: builds'), 'Fast builds');
  assert.equal(plainText('Time: 10:30:00 UTC'), 'Time: 10:30:00 UTC');
});

test('noFinalStop', () => {
  assert.equal(noFinalStop('Run LLMs locally.'), 'Run LLMs locally');
  assert.equal(noFinalStop('Ends with…'), 'Ends with…');
});

test('licenseUrl after licenseShort, on the names GitHub gives', () => {
  assert.equal(licenseUrl(licenseShort('MIT License')), 'https://spdx.org/licenses/MIT.html');
  assert.equal(licenseUrl(licenseShort('Apache License 2.0')), 'https://spdx.org/licenses/Apache-2.0.html');
  assert.equal(licenseUrl(licenseShort('GNU General Public License v3.0')), 'https://spdx.org/licenses/GPL-3.0.html');
  assert.equal(licenseUrl(licenseShort('MIT No Attribution')), 'https://spdx.org/licenses/MIT-0.html');
  // A name without a mapping is left out rather than guessed.
  assert.equal(licenseUrl(licenseShort('Creative Commons Zero v1.0 Universal')), undefined);
  assert.equal(licenseUrl(licenseShort('Other')), undefined);
});
