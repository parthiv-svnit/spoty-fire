/**
 * Shared plumbing for /api/music/* route handlers: locale detection, consistent
 * error responses and short browser caching.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { unstable_rethrow } from 'next/navigation';
import { localeFromHeaders, MusicApiError, type Locale } from './innertube';

export const json = (data: unknown, { maxAge = 60, status = 200 } = {}) =>
  NextResponse.json(data, {
    status,
    headers: { 'Cache-Control': status === 200 ? `private, max-age=${maxAge}, stale-while-revalidate=${maxAge * 5}` : 'no-store' },
  });

type Ctx<P> = { params: Promise<P> };

/** Wrap a catalogue route: locale from headers, upstream failures → 502 JSON (never a crash). */
export function musicRoute<P = Record<string, never>>(
  name: string,
  handler: (req: NextRequest, locale: Locale, params: P) => Promise<Response>,
) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      return await handler(req, localeFromHeaders(req.headers), ctx?.params ? await ctx.params : ({} as P));
    } catch (err) {
      unstable_rethrow(err); // let Next.js internals (prerender bail-outs etc.) propagate
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[${name}] ${message}`);
      const notFound = /not found/i.test(message);
      return NextResponse.json(
        { error: notFound ? 'Not found' : 'The music service is temporarily unavailable. Please try again.' },
        { status: notFound ? 404 : err instanceof MusicApiError && err.status === 0 ? 503 : 502 },
      );
    }
  };
}

/** Browse ids are opaque but well-formed: letters, digits, `_` and `-`. */
export const isBrowseId = (id: string | null | undefined): id is string => !!id && /^[\w-]{5,80}$/.test(id);
