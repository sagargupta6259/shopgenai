import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = (
    process.env.NEXT_PUBLIC_SITE_URL || 'https://shopgenai.sg6259151.workers.dev'
  ).replace(/\/$/, '');
  const now = new Date();
  const routes = [
    '/',
    '/features',
    '/how-it-works',
    '/pricing',
    '/about',
    '/contact',
    '/privacy',
    '/terms',
    '/refund-policy',
    '/shipping-policy',
    '/subscription-policy',
    '/cookies',
    '/acceptable-use',
    '/data-deletion',
  ];

  return routes.map((route) => ({
    url: `${baseUrl}${route}`,
    lastModified: now,
    changeFrequency: route === '/' ? 'weekly' : 'monthly',
    priority: route === '/' ? 1.0 : 0.7,
  }));
}
