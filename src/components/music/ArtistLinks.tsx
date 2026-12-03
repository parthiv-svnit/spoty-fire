import Link from 'next/link';
import { Fragment } from 'react';
import type { Track } from '@/lib/music/types';
import { artistsOf } from '@/lib/music/client';

/** "Artist A, Artist B" with links to artist pages when ids are known. */
export function ArtistLinks({ track, max = 4 }: { track: Track; max?: number }) {
  const artists = artistsOf(track).slice(0, max);
  if (!artists.length) return null;
  return (
    <>
      {artists.map((a, i) => (
        <Fragment key={`${a.name}${i}`}>
          {i > 0 && ', '}
          {a.id ? (
            <Link href={`/artist/${a.id}`} onClick={(e) => e.stopPropagation()}>
              {a.name}
            </Link>
          ) : (
            a.name
          )}
        </Fragment>
      ))}
    </>
  );
}
