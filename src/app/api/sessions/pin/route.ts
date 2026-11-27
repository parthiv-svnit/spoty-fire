import { NextRequest, NextResponse } from 'next/server';
import { createGuestPin } from '@/lib/redis';
import { validateGuestPin } from '@/lib/redis';

// POST /api/sessions/pin — create a session PIN
export async function POST(req: NextRequest) {
  const { sessionId, hostId } = await req.json();
  if (!sessionId || !hostId) {
    return NextResponse.json({ error: 'sessionId and hostId required' }, { status: 400 });
  }
  try {
    const pin = await createGuestPin(sessionId, hostId);
    return NextResponse.json({ pin, ttlSeconds: 300 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// GET /api/sessions/pin?pin=1234 — validate a PIN
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const pin = searchParams.get('pin');
  if (!pin) return NextResponse.json({ error: 'pin is required' }, { status: 400 });

  const sessionId = await validateGuestPin(pin);
  if (!sessionId) return NextResponse.json({ valid: false, sessionId: null }, { status: 404 });
  return NextResponse.json({ valid: true, sessionId });
}
