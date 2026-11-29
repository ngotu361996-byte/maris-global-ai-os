import { join } from 'node:path';
import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@maris/contracts'],
  poweredByHeader: false,
  // The Docker image (deploy/) builds a self-contained server: NEXT_OUTPUT=standalone.
  ...(process.env.NEXT_OUTPUT === 'standalone' ? { output: 'standalone' as const, outputFileTracingRoot: join(__dirname, '..', '..') } : {}),
};

export default config;
