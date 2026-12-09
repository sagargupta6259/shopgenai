import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://example.com').replace(/\/$/, '');
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/features', '/how-it-works', '/pricing', '/about', '/contact', '/privacy', '/terms', '/refund-policy', '/subscription-policy', '/cookies', '/acceptable-use', '/data-deletion'],
        disallow: ['/dashboard/', '/founder/', '/api/', '/verify-email', '/reset-password', '/forgot-password'],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
