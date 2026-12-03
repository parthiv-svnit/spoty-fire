'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Compass, Heart, Home, Library, Lock, Plus, Radio, Search } from 'lucide-react';
import { usePlayerStore } from '@/store/playerStore';
import { useUserStore } from '@/store/userStore';
import { useLibraryStore } from '@/store/libraryStore';
import { useMyPlaylists } from '@/hooks/useMyPlaylists';
import { useHydrated } from '@/hooks/useHydrated';
import { Mosaic } from '@/components/ui/Artwork';
import { CreatePlaylistDialog } from '@/components/music/CreatePlaylistDialog';
import { LogoMark } from './Logo';

const NAV = [
  { href: '/', icon: Home, label: 'Home' },
  { href: '/search', icon: Search, label: 'Search' },
  { href: '/explore', icon: Compass, label: 'Explore' },
  { href: '/library', icon: Library, label: 'Library' },
  { href: '/sync', icon: Radio, label: 'Listen together' },
];

export function isActivePath(pathname: string | null, href: string) {
  if (!pathname) return false;
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLinks({ pathname }: { pathname: string | null }) {
  const inRoom = usePlayerStore((s) => Boolean(s.sync.sessionId));
  return (
    <nav className="nav" aria-label="Main">
      {NAV.map(({ href, icon: Icon, label }) => {
        const active = isActivePath(pathname, href);
        return (
          <Link key={href} href={href} className="nav-item" data-active={active} aria-current={active ? 'page' : undefined} title={label}>
            <Icon size={21} strokeWidth={active ? 2.4 : 2} />
            <span>{label}</span>
            {href === '/sync' && inRoom && (
              <span className="nav-badge"><i className="live-dot" />LIVE</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function LibraryList({ pathname }: { pathname: string | null }) {
  const hydrated = useHydrated();
  const user = useUserStore((s) => s.user);
  const likedCount = useLibraryStore((s) => s.liked.length);
  const { data: playlists } = useMyPlaylists();
  return (
    <div className="lib-list">
      <Link href="/liked" className="lib-item" data-active={pathname === '/liked'} title="Liked songs">
        <span className="lib-thumb liked-thumb"><Heart size={18} fill="#fff" /></span>
        <span className="lib-text" style={{ minWidth: 0 }}>
          <div className="lib-title truncate">Liked songs</div>
          <div className="lib-sub truncate">{hydrated ? `Playlist • ${likedCount} song${likedCount === 1 ? '' : 's'}` : 'Playlist'}</div>
        </span>
      </Link>
      {hydrated && user && playlists?.map((p) => (
        <Link key={p.id} href={`/playlist/${p.id}`} className="lib-item" data-active={pathname === `/playlist/${p.id}`} title={p.title}>
          <Mosaic covers={p.covers} seed={p.id} className="lib-thumb" />
          <span className="lib-text" style={{ minWidth: 0 }}>
            <div className="lib-title truncate">{p.title}</div>
            <div className="lib-sub truncate" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {!p.isPublic && <Lock size={11} />}Playlist • {p.trackCount} song{p.trackCount === 1 ? '' : 's'}
            </div>
          </span>
        </Link>
      ))}
      {hydrated && !user && (
        <div className="lib-text" style={{ padding: '14px 12px', margin: '8px 4px', borderRadius: 12, background: 'var(--surface)' }}>
          <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 4 }}>Create your first playlist</div>
          <p className="small" style={{ marginBottom: 12 }}>Log in to save playlists, likes and history across devices.</p>
          <Link href="/login" className="btn btn-light btn-sm">Log in</Link>
        </div>
      )}
    </div>
  );
}

function ActiveSidebar() {
  const pathname = usePathname();
  return <SidebarBody pathname={pathname} />;
}

function SidebarBody({ pathname }: { pathname: string | null }) {
  const user = useUserStore((s) => s.user);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <NavLinks pathname={pathname} />
      <div className="sidebar-divider" />
      <div className="lib-head">
        <span>Your library</span>
        {user && (
          <button type="button" className="icon-btn sm" onClick={() => setCreating(true)} aria-label="Create playlist" title="Create playlist">
            <Plus size={18} />
          </button>
        )}
      </div>
      <LibraryList pathname={pathname} />
      <CreatePlaylistDialog open={creating} onClose={() => setCreating(false)} navigate />
    </>
  );
}

export function Sidebar() {
  return (
    <aside className="sidebar">
      <Link href="/" className="logo" aria-label="Spoty-Fire home">
        <LogoMark />
        <span className="logo-word">Spoty-Fire</span>
      </Link>
      {/* usePathname reads the URL, so it renders under Suspense (Cache Components). */}
      <Suspense fallback={<SidebarBody pathname={null} />}>
        <ActiveSidebar />
      </Suspense>
    </aside>
  );
}
