'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Users } from 'lucide-react';
import { usePlayerStore } from '@/store/playerStore';
import { SearchBox } from './SearchBox';
import { UserMenu } from './UserMenu';

function PartyIndicator() {
  const sync = usePlayerStore((s) => s.sync);
  if (!sync.sessionId) return null;
  return (
    <Link href="/sync" className="party-pill" title="Open the listening room">
      <i className="live-dot" />
      {sync.isHost ? `Hosting · ${sync.pin}` : 'In a room'}
      <Users size={14} />
      {sync.connectedPeers}
    </Link>
  );
}

export function TopBar() {
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className="topbar" data-scrolled={scrolled}>
      <div className="topbar-nav">
        <button type="button" className="round-btn" onClick={() => router.back()} aria-label="Go back"><ChevronLeft size={20} /></button>
        <button type="button" className="round-btn" onClick={() => router.forward()} aria-label="Go forward"><ChevronRight size={20} /></button>
      </div>
      <Suspense fallback={<div className="searchbox"><div className="searchbox-field" /></div>}>
        <SearchBox />
      </Suspense>
      <div className="topbar-right">
        <PartyIndicator />
        <UserMenu />
      </div>
    </header>
  );
}
