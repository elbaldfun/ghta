import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Self-hosted Docker deploy (deploy/docker-compose.yml): emit a minimal
  // server.js + traced node_modules instead of relying on `next start`.
  output: 'standalone',
  // The ISR/fetch cache keeps an in-memory LRU on top of .next/cache on disk.
  // Its 50 MB default is counted in JSON characters, while the parsed objects
  // it holds take several times that on the heap; with crawlers walking
  // thousands of distinct pages it filled up and, with the rest of the
  // render work, pushed the 512 MB container's process past its heap limit.
  // Keep a small hot set in memory; everything else is read from disk.
  cacheMaxMemorySize: 8 * 1024 * 1024,
};

export default withNextIntl(nextConfig);
