'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { useUserStore } from '@/store/userStore';
import { LogoMark } from '@/components/layout/Logo';
import { toast } from '@/components/ui/Toaster';
import type { MeUser } from '@/lib/users';
import { PasswordField, useSignedInRedirect } from './Fields';

function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

export function LoginView() {
  const router = useRouter();
  const sp = useSearchParams();
  const qc = useQueryClient();
  const user = useUserStore((s) => s.user);
  const setUser = useUserStore((s) => s.setUser);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const next = safeNext(sp.get('next'));

  const goNext = useCallback(() => router.replace(next), [router, next]);
  useSignedInRedirect(goNext, Boolean(user) && !busy);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) return setError('Enter your email or username and password.');
    setBusy(true);
    setError('');
    try {
      const { user: me } = await api<{ user: MeUser }>('/api/auth/login', { method: 'POST', body: { identifier: identifier.trim(), password } });
      setUser(me);
      await qc.invalidateQueries();
      toast(`Welcome back, ${(me.displayName || me.username).split(' ')[0]}`, 'success');
      router.replace(next);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={submit} noValidate>
        <div className="auth-head">
          <LogoMark size={48} />
          <h1>Log in to Spoty-Fire</h1>
          <p>Your playlists, likes and rooms — everywhere.</p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {error && (
            <div className="form-error" role="alert">
              <AlertCircle size={18} />
              <span>{error}</span>
            </div>
          )}
          <label className="field">
            <span className="field-label">Email or username</span>
            <input className="input" value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="you@example.com or @username" autoFocus />
          </label>
          <PasswordField value={password} onChange={setPassword} autoComplete="current-password" meter={false} />
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy} style={{ marginTop: 6 }}>
            {busy ? <span className="spinner" /> : 'Log in'}
          </button>
        </div>
        <p className="auth-foot">
          New to Spoty-Fire? <Link href={`/signup${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`}>Create an account</Link>
        </p>
      </form>
    </div>
  );
}
