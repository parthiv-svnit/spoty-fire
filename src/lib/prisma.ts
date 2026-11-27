/**
 * Prisma client singleton — uses @prisma/adapter-neon with the pooled
 * Neon connection string (DATABASE_URL). The adapter handles TLS and
 * WebSocket connections correctly in both Node.js and Vercel runtimes.
 */
import { PrismaClient } from '@prisma/client';
import { PrismaNeon } from '@prisma/adapter-neon';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient() {
  // PrismaNeon accepts the connection string directly (no Pool needed)
  const adapter = new PrismaNeon({
    connectionString:
      process.env.DATABASE_URL ||
      'postgresql://spotyfire:spotyfire_secret@localhost:5432/spotyfire_db',
  });

  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
