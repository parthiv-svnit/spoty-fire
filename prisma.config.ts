/**
 * prisma.config.ts — Prisma v7 configuration for Neon PostgreSQL.
 *
 * Prisma v7 separates concerns:
 *  - `datasource.url` → unpooled direct URL, used by CLI (db push / migrate)
 *  - Runtime PrismaClient → uses pooled URL via @prisma/adapter-neon (in lib/prisma.ts)
 *
 * See: https://pris.ly/d/config-datasource
 */
import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  earlyAccess: true,
  schema: './prisma/schema.prisma',
  datasource: {
    // CLI commands (db push, migrate) require a direct, unpooled connection
    url: env('DATABASE_URL_UNPOOLED'),
  },
});
