import os from 'node:os';
import path from 'node:path';
import type { NextConfig } from 'next';

/**
 * `next dev` only serves its JS bundles / HMR to the hostname it was started with
 * (localhost). Opening the app from a phone via the "Network" URL (e.g.
 * http://192.168.1.20:3000) would load the HTML but never hydrate — no player, no
 * search, endless skeletons. Allow this machine's LAN addresses and the private
 * IPv4 ranges. Dev-only: production builds ignore this setting.
 */
function lanDevOrigins(): string[] {
  const own = Object.values(os.networkInterfaces())
    .flat()
    .filter((i): i is os.NetworkInterfaceInfo => Boolean(i) && i!.family === 'IPv4' && !i!.internal)
    .map((i) => i.address);
  const extra = (process.env.ALLOWED_DEV_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  // *.nip.io / *.sslip.io map a hostname like 10-0-0-5.nip.io to that IP. Phones should use
  // those: YouTube refuses to play some label-licensed songs on pages opened by a raw IP.
  return [...new Set([...own, '192.168.*.*', '10.*.*.*', '172.*.*.*', '*.local', '*.nip.io', '*.sslip.io', ...extra])];
}

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  allowedDevOrigins: lanDevOrigins(),
  // Pin the workspace root so a stray lockfile in a parent folder is never picked up.
  turbopack: {
    root: path.resolve(__dirname),
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  // Artwork comes from YouTube / Google image CDNs via plain <img>; no optimisation proxy needed.
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
};

export default nextConfig;
