'use client';

import { useState } from 'react';
import { Info, X } from 'lucide-react';
import { useOrigin } from '@/hooks/useClient';

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/**
 * YouTube refuses to play some label-licensed songs when the page is opened by a raw IP
 * address (e.g. http://192.168.1.20:3000 on a phone). The same machine reached through a
 * hostname plays them fine, so offer a one-tap switch to <ip>.nip.io (public wildcard DNS
 * that resolves to that same IP).
 */
export function IpOriginNotice() {
  const origin = useOrigin();
  const [dismissed, setDismissed] = useState(false);
  if (!origin || dismissed) return null;
  const url = new URL(origin);
  const m = IPV4.exec(url.hostname);
  if (!m || url.hostname.startsWith('127.')) return null;
  const target = `${url.protocol}//${url.hostname.replace(/\./g, '-')}.nip.io${url.port ? `:${url.port}` : ''}`;
  const switchHref = () => `${target}${window.location.pathname}${window.location.search}`;

  return (
    <div className="ip-notice fade-in" role="status">
      <Info size={18} />
      <span>
        You opened Spoty-Fire by IP address, where YouTube blocks some songs. Use <b>{target.replace(/^https?:\/\//, '')}</b> for full playback
        <span className="subtle"> (you may need to log in again there)</span>.
      </span>
      <button type="button" className="btn btn-light btn-sm" onClick={() => window.location.assign(switchHref())}>Switch</button>
      <button type="button" className="icon-btn sm" onClick={() => setDismissed(true)} aria-label="Dismiss"><X size={16} /></button>
    </div>
  );
}
