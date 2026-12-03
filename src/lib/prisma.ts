/**
 * Prisma client singleton.
 *
 *  - Neon URLs (`*.neon.tech`) use @prisma/adapter-neon (serverless driver over WebSockets).
 *  - Any other Postgres URL (e.g. the docker-compose database) uses @prisma/adapter-pg.
 *
 * The client is created lazily on first use, so importing this module never touches
 * the network and never throws (important for `next build`). Use `isDatabaseConfigured()`
 * to fail fast with a 503 when no database is configured at all.
 */
import { PrismaClient } from '@prisma/client';
import { PrismaNeon } from '@prisma/adapter-neon';
import { PrismaPg } from '@prisma/adapter-pg';
import { neonConfig } from '@neondatabase/serverless';
import ws from 'ws';

// Node 22+ ships a global WebSocket; Node 20 needs the `ws` package for Neon's driver.
if (typeof globalThis.WebSocket === 'undefined') {
  neonConfig.webSocketConstructor = ws;
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

function createPrismaClient(): PrismaClient {
  const connectionString =
    process.env.DATABASE_URL || 'postgresql://spotyfire:spotyfire_secret@localhost:5432/spotyfire_db';

  const adapter = /\.neon\.tech/i.test(connectionString)
    ? new PrismaNeon({ connectionString })
    : new PrismaPg({ connectionString });

  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });
}

function getPrisma(): PrismaClient {
  if (!globalForPrisma.prisma) globalForPrisma.prisma = createPrismaClient();
  return globalForPrisma.prisma;
}

/** Lazily-initialised PrismaClient (proxy so `prisma.user.findMany()` works as usual). */
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getPrisma();
    const value = Reflect.get(client, prop, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
