import os from 'node:os';
import { NextResponse, connection, type NextRequest } from 'next/server';
import { isDatabaseConfigured } from '@/lib/prisma';
import { isRedisConfigured } from '@/lib/redis';

const LOOPBACK = /^(localhost|127\.|\[?::1\]?$)/i;

// GET /api/health — which optional integrations are configured (never exposes values),
// plus this machine's LAN URLs so a host on localhost can share a link phones can open.
export async function GET(req: NextRequest) {
  await connection(); // evaluate per request, not once at build time
  const host = req.headers.get('host') ?? 'localhost:3000';
  const port = host.includes(':') ? host.split(':').pop() : '';
  const lan =
    process.env.NODE_ENV !== 'production' && LOOPBACK.test(host)
      ? Object.values(os.networkInterfaces())
          .flat()
          .filter((i): i is os.NetworkInterfaceInfo => Boolean(i) && i!.family === 'IPv4' && !i!.internal)
          // A hostname (not a raw IP): YouTube blocks some songs on IP-address origins.
          .map((i) => `http://${i.address.replace(/\./g, '-')}.nip.io${port ? `:${port}` : ''}`)
      : [];
  return NextResponse.json({
    ok: true,
    services: {
      database: isDatabaseConfigured(),
      redis: isRedisConfigured() ? 'upstash' : 'in-memory',
      youtube: Boolean(process.env.YOUTUBE_API_KEY),
      music: 'ytmusic',
    },
    lan,
  });
}
