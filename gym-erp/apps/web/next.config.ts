import type { NextConfig } from 'next';
import {
  buildSecurityHeaderPairs,
  STATIC_SECURITY_HEADERS,
} from './src/lib/security-headers';

const configuredMode = process.env.NEXT_PUBLIC_AUTH_MODE?.trim().toLowerCase();
const resolvedAuthMode =
  configuredMode === 'dev'
    ? 'dev'
    : configuredMode === 'google'
      ? 'google'
      : process.env.NEXT_PUBLIC_DEV_AUTH === 'true'
        ? 'dev'
        : 'google';

const nextConfig: NextConfig = {
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  env: {
    NEXT_PUBLIC_AUTH_MODE: resolvedAuthMode,
  },
  transpilePackages: ['@gym-erp/shared'],
  async headers() {
    return [
      {
        source: '/(.*)',
        missing: [{ type: 'header', key: 'x-nonce' }],
        headers: buildSecurityHeaderPairs(),
      },
      {
        source: '/(.*)',
        has: [{ type: 'header', key: 'x-nonce' }],
        headers: [...STATIC_SECURITY_HEADERS],
      },
    ];
  },
  async rewrites() {
    const apiTarget = process.env.API_INTERNAL_URL?.trim().replace(/\/$/, '');
    if (!apiTarget) {
      return [];
    }
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiTarget}/api/v1/:path*`,
      },
      {
        source: '/api/docs-json',
        destination: `${apiTarget}/api/docs-json`,
      },
    ];
  },
};

export default nextConfig;
