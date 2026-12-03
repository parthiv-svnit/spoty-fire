'use client';

import { Heart } from 'lucide-react';
import { useLibraryStore } from '@/store/libraryStore';
import { useUserStore } from '@/store/userStore';
import { toast } from '@/components/ui/Toaster';
import type { Track } from '@/lib/music/types';

export function LikeButton({ track, size = 18, className = 'icon-btn sm', hoverOnly = false }: { track: Track; size?: number; className?: string; hoverOnly?: boolean }) {
  const liked = useLibraryStore((s) => s.liked.some((t) => t.videoId === track.videoId));
  const toggle = useLibraryStore((s) => s.toggleLike);
  return (
    <button
      type="button"
      className={`${className}${hoverOnly ? ' hover-only' : ''}`}
      data-on={liked}
      aria-pressed={liked}
      aria-label={liked ? 'Remove from Liked songs' : 'Save to Liked songs'}
      title={liked ? 'Remove from Liked songs' : 'Save to Liked songs'}
      onClick={async (e) => {
        e.stopPropagation();
        const now = await toggle(track);
        const signedIn = Boolean(useUserStore.getState().user);
        toast(now ? (signedIn ? 'Added to Liked songs' : 'Liked on this device — log in to keep it everywhere') : 'Removed from Liked songs', 'success');
      }}
    >
      <Heart size={size} fill={liked ? 'currentColor' : 'none'} />
    </button>
  );
}
