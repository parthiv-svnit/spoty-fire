/**
 * prisma.config.ts — Prisma v7 CLI configuration.
 *
 *  - `datasource.url` is used by CLI commands (db push / migrate). It prefers the
 *    direct (unpooled) Neon URL and falls back to DATABASE_URL.
 *  - The runtime PrismaClient picks its own driver adapter in src/lib/prisma.ts.
 *
 * `prisma generate` never connects to the database, so a placeholder URL is used
 * when nothing is configured. That keeps `npm install` / `npm run build` working
 * in CI or on a fresh clone without any env vars.
 */
import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// Same precedence as Next.js and server.js: .env.local overrides .env.
config({ path: ['.env.local', '.env'], quiet: true });

const PLACEHOLDER_URL = 'postgresql://spotyfire:spotyfire_secret@localhost:5432/spotyfire_db';

export default defineConfig({
  schema: './prisma/schema.prisma',
  datasource: {
    url: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || PLACEHOLDER_URL,
  },
});
