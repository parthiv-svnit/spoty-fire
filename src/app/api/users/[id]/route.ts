import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { dbRoute, jsonError } from '@/lib/api';
import { canSee, findUserId, playlistSummarySelect, publicUserSelect, rowToTrack, toPlaylistSummary, toPublicUser } from '@/lib/userData';
import type { ProfileResponse } from '@/lib/users';

type Ctx = { params: Promise<{ id: string }> };

// GET /api/users/[id] — public profile (id or username) with the sections the viewer may see.
export const GET = dbRoute('GET /api/users/[id]', async (req: NextRequest, { params }: Ctx) => {
  const id = await findUserId((await params).id);
  if (!id) return jsonError(404, 'User not found');
  const viewer = await getAuthUser(req);
  const isSelf = viewer?.id === id;

  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      ...publicUserSelect,
      likesVisibility: true,
      historyVisibility: true,
      _count: { select: { followers: true, following: true, likes: true } },
    },
  });
  if (!user) return jsonError(404, 'User not found');

  const [likesVisible, historyVisible, playlists, playlistCount, isFollowing, followsYou] = await Promise.all([
    canSee(user.likesVisibility, id, viewer?.id),
    canSee(user.historyVisibility, id, viewer?.id),
    prisma.playlist.findMany({
      where: { ownerId: id, ...(isSelf ? {} : { isPublic: true }) },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      select: playlistSummarySelect,
    }),
    prisma.playlist.count({ where: { ownerId: id, ...(isSelf ? {} : { isPublic: true }) } }),
    viewer && !isSelf
      ? prisma.follows.findUnique({ where: { followerId_followingId: { followerId: viewer.id, followingId: id } }, select: { followerId: true } })
      : null,
    viewer && !isSelf
      ? prisma.follows.findUnique({ where: { followerId_followingId: { followerId: id, followingId: viewer.id } }, select: { followerId: true } })
      : null,
  ]);

  const [likes, history] = await Promise.all([
    likesVisible ? prisma.likedTrack.findMany({ where: { userId: id }, orderBy: { likedAt: 'desc' }, take: 12 }) : [],
    historyVisible ? prisma.playHistory.findMany({ where: { userId: id }, orderBy: { playedAt: 'desc' }, take: 12 }) : [],
  ]);

  const body: ProfileResponse = {
    user: toPublicUser(user),
    counts: { followers: user._count.followers, following: user._count.following, playlists: playlistCount, likes: user._count.likes },
    isSelf,
    isFollowing: Boolean(isFollowing),
    followsYou: Boolean(followsYou),
    playlists: playlists.map(toPlaylistSummary),
    likes: { visibility: user.likesVisibility, visible: likesVisible, preview: likes.map(rowToTrack) },
    history: {
      visibility: user.historyVisibility,
      visible: historyVisible,
      preview: history.map((h) => ({ ...rowToTrack(h), playedAt: h.playedAt.toISOString() })),
    },
  };
  return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
});
