import { NextResponse, type NextRequest } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { dbRoute } from '@/lib/api';
import { getMe } from '@/lib/userData';

// GET /api/auth/me — the signed-in user's full profile, or { user: null } when signed out.
export const GET = dbRoute('GET /api/auth/me', async (req: NextRequest) => {
  const auth = await getAuthUser(req);
  const user = auth ? await getMe(auth.id) : null;
  return NextResponse.json({ user }, { headers: { 'Cache-Control': 'no-store' } });
});
