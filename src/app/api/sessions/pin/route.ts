import { NextRequest, NextResponse } from 'next/server';
import { createGuestPin, isValidPin, validateGuestPin } from '@/lib/redis';
import { handleError, jsonError, readJson, str } from '@/lib/api';

// POST /api/sessions/pin — allocate a PIN for a session. Body: { sessionId, hostId }
// (The Socket.io server allocates PINs itself; this endpoint exists for HTTP clients.)
export async function POST(req: NextRequest) {
  try {
    const body = await readJson(req);
    const sessionId = str(body.sessionId, 'sessionId', { max: 64 })!;
    const hostId = str(body.hostId, 'hostId', { max: 64 })!;
    const pin = await createGuestPin(sessionId, hostId);
    return NextResponse.json({ pin, ttlSeconds: 300 });
  } catch (err) {
    return handleError(err, 'POST /api/sessions/pin', { usesDatabase: false });
  }
}

// GET /api/sessions/pin?pin=1234 — validate a PIN
export async function GET(req: NextRequest) {
  const pin = req.nextUrl.searchParams.get('pin');
  if (!isValidPin(pin)) return jsonError(400, 'pin must be 4 digits');
  try {
    const sessionId = await validateGuestPin(pin);
    if (!sessionId) return NextResponse.json({ valid: false, sessionId: null }, { status: 404 });
    return NextResponse.json({ valid: true, sessionId });
  } catch (err) {
    return handleError(err, 'GET /api/sessions/pin', { usesDatabase: false });
  }
}
