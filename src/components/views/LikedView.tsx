'use client';

import Link from 'next/link';
import { Globe2, Heart, Lock, Users } from 'lucide-react';
import { useHydrated } from '@/hooks/useHydrated';
import { useLibraryStore } from '@/store/libraryStore';
import { useUserStore } from '@/store/userStore';
import { Avatar } from '@/components/ui/Avatar';
import { Empty } from '@/components/ui/Empty';
import { HeroSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { ActionsBar, Hero } from '@/components/music/Hero';
import { TrackList } from '@/components/music/TrackList';
import { playTracks, shuffleTracks } from '@/lib/playback';
import { totalDuration } from '@/lib/music/client';
import { VISIBILITY_LABEL } from '@/lib/users';

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const VIS_ICON = { PUBLIC: Globe2, FOLLOWERS: Users, PRIVATE: Lock };

export function LikedView() {
  const hydrated = useHydrated();
  const liked = useLibraryStore((s) => s.liked);
  const user = useUserStore((s) => s.user);
  if (!hydrated) return <><HeroSkeleton /><div className="page"><RowsSkeleton /></div></>;
  const source = 'Liked songs';
  const duration = totalDuration(liked);
  const VisIcon = user ? VIS_ICON[user.likesVisibility] : Lock;
  return (
    <div>
      <Hero
        tint="255, 64, 96"
        art={<div className="hero-art liked-thumb"><Heart size={72} fill="#fff" /></div>}
        kind="Playlist"
        title="Liked songs"
        meta={
          user ? (
            <>
              <Avatar user={user} size={24} />
              <Link href={`/profile/${user.username}`}>{user.displayName || user.username}</Link>
              <span className="dot">{liked.length} song{liked.length === 1 ? '' : 's'}{duration ? `, ${duration}` : ''}</span>
              <Link href="/settings#privacy" className="vis-badge" style={{ marginLeft: 6, fontWeight: 700 }} title="Change who can see your liked songs">
                <VisIcon size={12} /> {VISIBILITY_LABEL[user.likesVisibility]}
              </Link>
            </>
          ) : (
            <span>{liked.length} song{liked.length === 1 ? '' : 's'} · saved on this device · <Link href="/login">Log in</Link> to sync</span>
          )
        }
      />
      <ActionsBar tracks={liked} source={source} onPlay={() => playTracks(liked, 0, source)} onShuffle={() => shuffleTracks(liked, source)} menuTitle="Liked songs" />
      <div className="page" style={{ paddingTop: 0 }}>
        {liked.length ? (
          <TrackList tracks={liked} source={source} showHeader column={{ label: 'Date added', render: (t) => fmtDate((t as typeof liked[number]).likedAt) }} />
        ) : (
          <Empty icon={<Heart size={26} />} title="Songs you like will appear here" action={<Link href="/" className="btn btn-light">Find songs</Link>}>
            Save songs by tapping the heart icon.
          </Empty>
        )}
      </div>
    </div>
  );
}
