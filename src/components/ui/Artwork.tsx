'use client';

import { useState, type CSSProperties, type ReactNode } from 'react';
import { Music } from 'lucide-react';

function hueOf(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}

interface ArtworkProps {
  src?: string | null;
  alt?: string;
  className?: string;
  style?: CSSProperties;
  /** seed for the fallback gradient */
  seed?: string;
  icon?: ReactNode;
  eager?: boolean;
  children?: ReactNode;
}

/** Cover art with lazy loading, fade-in and a gradient fallback when the image fails. */
export function Artwork({ src, alt = '', className = '', style, seed, icon, eager, children }: ArtworkProps) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [shownSrc, setShownSrc] = useState(src);
  if (shownSrc !== src) {
    setShownSrc(src);
    setLoaded(false);
    setFailed(false);
  }
  const hue = hueOf(seed ?? src ?? alt);
  const showImg = src && !failed;
  return (
    <div
      className={`art ${className}`}
      style={{ ...(showImg ? {} : { background: `linear-gradient(135deg, hsl(${hue} 55% 34%), hsl(${(hue + 50) % 360} 60% 16%))` }), ...style }}
    >
      {showImg ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          data-loaded={loaded}
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          draggable={false}
        />
      ) : (
        <span className="art-fallback">{icon ?? <Music size={22} />}</span>
      )}
      {children}
    </div>
  );
}

/** 2×2 mosaic of covers (playlists), falling back to one cover / gradient. */
export function Mosaic({ covers, seed, className = '', icon }: { covers: string[]; seed: string; className?: string; icon?: ReactNode }) {
  if (covers.length >= 4) {
    return (
      <div className={`art ${className}`}>
        <div className="mosaic">
          {covers.slice(0, 4).map((c, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={c} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} />
          ))}
        </div>
      </div>
    );
  }
  return <Artwork src={covers[0]} seed={seed} className={className} icon={icon} />;
}
