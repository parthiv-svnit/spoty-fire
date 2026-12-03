import type { NextRequest } from 'next/server';
import { prisma } from './prisma';
import { HttpError, requireUser } from './api';

/** Throws 401/404/403 unless the signed-in user owns the playlist. */
export async function assertPlaylistOwner(req: NextRequest, playlistId: string) {
  const me = await requireUser(req);
  const playlist = await prisma.playlist.findUnique({ where: { id: playlistId }, select: { ownerId: true } });
  if (!playlist) throw new HttpError(404, 'Playlist not found');
  if (playlist.ownerId !== me.id) throw new HttpError(403, 'Only the owner can modify this playlist');
  return me;
}
