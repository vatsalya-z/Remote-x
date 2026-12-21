import type { MetadataRoute } from 'next';

const BASE = 'https://remotex.io';

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = [
    '/',
    '/features',
    '/how-it-works',
    '/security',
    '/pricing',
    '/download',
    '/docs',
    '/contact',
    '/privacy',
    '/terms',
    '/blog',
  ];
  return routes.map((route) => ({
    url: `${BASE}${route}`,
    lastModified: new Date('2026-12-18'),
    changeFrequency: 'weekly',
    priority: route === '/' ? 1.0 : 0.7,
  }));
}
