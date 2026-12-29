import type { NextConfig } from 'next';

const api = process.env.API_URL ?? 'http://127.0.0.1:4000';
const production = process.env.NODE_ENV === 'production';

const headers = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'X-Frame-Options', value: 'DENY' },
  ...(production
    ? [{ key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" }]
    : []),
];

const config: NextConfig = {
  poweredByHeader: false,
  headers: async () => [{ source: '/:path*', headers }],
  // The browser talks only to this website, so the session cookie is never sent to another address.
  // The staff API under /admin is not reachable from here.
  rewrites: async () => [{ source: '/api/v1/:path*', destination: `${api}/v1/:path*` }],
};
export default config;
