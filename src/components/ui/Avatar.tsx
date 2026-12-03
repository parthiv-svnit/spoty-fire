'use client';

import { useState } from 'react';
import { initialsOf } from '@/lib/users';

interface AvatarProps {
  user: { username: string; displayName?: string | null; avatarUrl?: string | null } | null | undefined;
  size?: number;
  className?: string;
}

function hue(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) % 360;
  return h;
}

export function Avatar({ user, size = 32, className = '' }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const name = user?.username ?? '?';
  const h = hue(name);
  return (
    <span
      className={`avatar ${className}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, size * 0.38),
        background: `linear-gradient(135deg, hsl(${h} 70% 55%), hsl(${(h + 40) % 360} 75% 42%))`,
      }}
      aria-hidden="true"
    >
      {user?.avatarUrl && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={user.avatarUrl} alt="" onError={() => setFailed(true)} referrerPolicy="no-referrer" draggable={false} />
      ) : (
        user ? initialsOf(user) : '?'
      )}
    </span>
  );
}
