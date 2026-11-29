import { join } from 'node:path';
import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@maris/contracts'],
  poweredByHeader: false,
  // Security headers on every page (spec Part 38). MARIS is never shown inside another site's frame;
  // the microphone is for voice input on MARIS itself.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), payment=(), microphone=(self)' },
        ],
      },
    ];
  },
  // Development: the API runs on its own port. Passing /api/v1 through makes this address a whole
  // MARIS site too, so MARIS Desktop Pro can connect to it (the Docker package does this with Caddy).
  async rewrites() {
    const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
    return /^https?:\/\//.test(api) ? [{ source: '/api/v1/:path*', destination: `${api.replace(/\/+$/, '')}/:path*` }] : [];
  },
  // The Docker image (deploy/) builds a self-contained server: NEXT_OUTPUT=standalone.
  ...(process.env.NEXT_OUTPUT === 'standalone' ? { output: 'standalone' as const, outputFileTracingRoot: join(__dirname, '..', '..') } : {}),
};

export default config;
