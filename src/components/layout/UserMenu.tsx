'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Heart, LogOut, Settings, User } from 'lucide-react';
import { useUserStore } from '@/store/userStore';
import { useLibraryStore } from '@/store/libraryStore';
import { useHydrated } from '@/hooks/useHydrated';
import { Avatar } from '@/components/ui/Avatar';
import { Menu, pointFrom, type MenuPoint } from '@/components/ui/Menu';
import { toast } from '@/components/ui/Toaster';
import { api } from '@/lib/apiClient';

export async function logOut() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
  useLibraryStore.getState().resetForSignOut();
  useUserStore.getState().signOut();
}

export function UserMenu() {
  const hydrated = useHydrated();
  const router = useRouter();
  const qc = useQueryClient();
  const user = useUserStore((s) => s.user);
  const status = useUserStore((s) => s.status);
  const [at, setAt] = useState<MenuPoint | null>(null);

  if (!hydrated || (status === 'unknown' && !user)) return <div style={{ width: 36, height: 36 }} />;

  if (!user) {
    return (
      <div style={{ display: 'flex', gap: 8 }}>
        <Link href="/signup" className="btn btn-ghost hide-xs">Sign up</Link>
        <Link href="/login" className="btn btn-light">Log in</Link>
      </div>
    );
  }

  return (
    <>
      <button type="button" className="round-btn" style={{ width: 38, height: 38, padding: 3 }} onClick={(e) => setAt(pointFrom(e.currentTarget))} aria-label="Account menu" title={user.displayName || user.username}>
        <Avatar user={user} size={32} />
      </button>
      <Menu
        at={at}
        onClose={() => setAt(null)}
        label="Account"
        header={
          <div className="menu-head">
            <Avatar user={user} size={40} />
            <div style={{ minWidth: 0 }}>
              <div className="truncate" style={{ fontWeight: 700 }}>{user.displayName || user.username}</div>
              <div className="truncate subtle small">@{user.username}</div>
            </div>
          </div>
        }
        items={[
          { kind: 'sep' },
          { label: 'Profile', icon: <User size={18} />, href: `/profile/${user.username}` },
          { label: 'Liked songs', icon: <Heart size={18} />, href: '/liked' },
          { label: 'Settings', icon: <Settings size={18} />, href: '/settings' },
          { kind: 'sep' },
          {
            label: 'Log out',
            icon: <LogOut size={18} />,
            onSelect: async () => {
              await logOut();
              qc.clear();
              toast('You’re logged out', 'success');
              router.push('/');
            },
          },
        ]}
      />
    </>
  );
}
