'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { usePlayerStore } from '@/store/playerStore';

const NAV_ITEMS = [
  { href: '/',          icon: '⊞', label: 'Discover'  },
  { href: '/library',   icon: '♪', label: 'Library'   },
  { href: '/sync',      icon: '⚡', label: 'Sync Room' },
  { href: '/profile',   icon: '◉', label: 'Profile'   },
];

export function Sidebar() {
  const pathname = usePathname();
  const { sync } = usePlayerStore();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <aside
      style={{
        width: collapsed ? 64 : 220,
        transition: 'width 0.3s cubic-bezier(0.4,0,0.2,1)',
        background: 'var(--bg-elevated)',
        borderRight: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        padding: '1.25rem 0.75rem',
        gap: '0.25rem',
        position: 'sticky',
        top: 0,
        height: '100vh',
        flexShrink: 0,
        zIndex: 50,
        overflow: 'hidden',
      }}
    >
      {/* Logo */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem',
          marginBottom: '1.5rem',
          paddingLeft: '0.25rem',
        }}
      >
        <span style={{ fontSize: '1.5rem', flexShrink: 0 }}>🔥</span>
        {!collapsed && (
          <span
            style={{
              fontWeight: 800,
              fontSize: '1.1rem',
              background: 'linear-gradient(135deg, #6c63ff, #a78bfa)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundClip: 'text',
              whiteSpace: 'nowrap',
            }}
          >
            Spoty-Fire
          </span>
        )}
      </div>

      {/* Nav links */}
      {NAV_ITEMS.map((item) => {
        const isActive = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`nav-link${isActive ? ' active' : ''}`}
            title={collapsed ? item.label : undefined}
          >
            <span style={{ fontSize: '1.1rem', flexShrink: 0 }}>{item.icon}</span>
            {!collapsed && <span>{item.label}</span>}
            {/* Live sync indicator */}
            {item.href === '/sync' && sync.sessionId && (
              <span className="sync-dot" style={{ marginLeft: 'auto' }} />
            )}
          </Link>
        );
      })}

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Collapse toggle */}
      <button
        onClick={() => setCollapsed((c) => !c)}
        className="btn-ghost"
        style={{ width: '100%', justifyContent: 'center', fontSize: '0.8rem' }}
        title={collapsed ? 'Expand' : 'Collapse'}
      >
        {collapsed ? '→' : '←'}
      </button>
    </aside>
  );
}
