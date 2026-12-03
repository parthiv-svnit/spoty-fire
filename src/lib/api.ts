/**
 * Helpers shared by all API route handlers: consistent JSON errors, graceful
 * handling of an unconfigured/unreachable database, and safe body parsing.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { unstable_rethrow } from 'next/navigation';
import { isDatabaseConfigured } from './prisma';
import { getAuthUser, type AuthUser } from './auth';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const jsonError = (status: number, error: string) => NextResponse.json({ error }, { status });

function prismaCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') return err.code;
  return undefined;
}

const NETWORK_CODES = new Set([
  'ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE',
]);

function isConnectionError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  const code = prismaCode(err);
  return (
    name === 'PrismaClientInitializationError' ||
    // P1xxx = connection / authentication / server-level failures
    (code !== undefined && (/^P1\d{3}$/.test(code) || NETWORK_CODES.has(code))) ||
    /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|Can't reach database|WebSocket|fetch failed/i.test(msg)
  );
}

/** Translate any thrown error into a JSON response. */
export function handleError(err: unknown, route: string, { usesDatabase = true } = {}): NextResponse {
  if (err instanceof HttpError) return jsonError(err.status, err.message);
  if (!usesDatabase) {
    console.error(`[${route}]`, err);
    return jsonError(503, 'Service temporarily unavailable. Please try again shortly.');
  }

  const code = prismaCode(err);
  if (code === 'P2002') return jsonError(409, 'Already exists');
  if (code === 'P2025') return jsonError(404, 'Not found');
  if (code === 'P2003') return jsonError(404, 'Related record not found');
  if (code === 'P2021' || code === 'P2022') {
    console.error(`[${route}] Database schema is out of date — run \`npm run db:push\`.`, err);
    return jsonError(503, 'Database schema is out of date. Run `npm run db:push`.');
  }
  if (isConnectionError(err)) {
    console.error(`[${route}] Database unreachable:`, err instanceof Error ? err.message : err);
    return jsonError(503, 'Database is temporarily unavailable. Please try again shortly.');
  }

  console.error(`[${route}]`, err);
  return jsonError(500, 'Internal server error');
}

type Handler<C> = (req: NextRequest, ctx: C) => Promise<Response>;

/** Wrap a DB-backed route: 503 if no DB is configured, and uniform error handling. */
export function dbRoute<C>(route: string, handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    if (!isDatabaseConfigured()) {
      return jsonError(503, 'Database is not configured. Set DATABASE_URL to enable profiles and playlists.');
    }
    try {
      return await handler(req, ctx);
    } catch (err) {
      unstable_rethrow(err); // let Next.js internals (prerender bail-outs etc.) propagate
      return handleError(err, route);
    }
  };
}

/** Parse a JSON object body; throws a 400 on malformed input. */
export async function readJson(req: NextRequest): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await req.json();
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new HttpError(400, 'Request body must be a JSON object');
}

export async function requireUser(req: NextRequest): Promise<AuthUser> {
  const user = await getAuthUser(req);
  if (!user) throw new HttpError(401, 'Sign in required');
  return user;
}

export function str(value: unknown, field: string, { max = 200, required = true } = {}): string | undefined {
  if (value === undefined || value === null || value === '') {
    if (required) throw new HttpError(400, `${field} is required`);
    return undefined;
  }
  if (typeof value !== 'string') throw new HttpError(400, `${field} must be a string`);
  const trimmed = value.trim();
  if (required && !trimmed) throw new HttpError(400, `${field} is required`);
  if (trimmed.length > max) throw new HttpError(400, `${field} must be at most ${max} characters`);
  return trimmed;
}
