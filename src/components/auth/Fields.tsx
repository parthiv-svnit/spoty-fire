'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera, Check, Eye, EyeOff, Globe2, Lock, Trash2, Users, X } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { useDebounced } from '@/hooks/useDebounced';
import { useHydrated } from '@/hooks/useHydrated';
import { fileToAvatar } from '@/lib/image';
import { Avatar } from '@/components/ui/Avatar';
import { EMAIL_RE, GENRES, USERNAME_RE, passwordStrength, type Visibility } from '@/lib/users';

interface CheckResponse {
  username?: { valid: boolean; available: boolean; suggestions: string[] };
  email?: { valid: boolean; available: boolean };
}

/** Live availability for a username or email (debounced). */
export function useAvailability(kind: 'username' | 'email', value: string, current?: string | null) {
  const v = useDebounced(value.trim().toLowerCase(), 350);
  const valid = kind === 'username' ? USERNAME_RE.test(v) : EMAIL_RE.test(v);
  const unchanged = Boolean(current && v === current.toLowerCase());
  const q = useQuery({
    queryKey: ['check', kind, v],
    queryFn: () => api<CheckResponse>(`/api/auth/check?${kind}=${encodeURIComponent(v)}`),
    enabled: valid && !unchanged && v.length > 0,
    staleTime: 30_000,
    retry: false,
  });
  const settled = v === value.trim().toLowerCase();
  return {
    valid,
    unchanged,
    checking: settled && q.isFetching,
    available: unchanged ? true : q.data?.[kind]?.available,
    suggestions: q.data?.username?.suggestions ?? [],
    unavailable: q.isError,
    settled,
  };
}

export function UsernameField({ value, onChange, current }: { value: string; onChange: (v: string) => void; current?: string | null }) {
  const a = useAvailability('username', value, current);
  const typed = value.length > 0;
  let hint: React.ReactNode = <span className="hint">Letters, numbers, periods and underscores.</span>;
  if (typed && !a.valid && a.settled) hint = <span className="hint err"><X size={13} /> 3–30 characters: a–z, 0–9, “.” and “_” (no “..”, no dot at the ends)</span>;
  else if (typed && a.valid && a.unchanged) hint = <span className="hint">This is your current username.</span>;
  else if (typed && a.valid && a.checking) hint = <span className="hint">Checking…</span>;
  else if (typed && a.valid && a.available === true) hint = <span className="hint ok"><Check size={13} /> @{value.toLowerCase()} is available</span>;
  else if (typed && a.valid && a.available === false) {
    hint = (
      <span className="hint err" style={{ flexWrap: 'wrap' }}>
        <X size={13} /> That username is taken.
        {a.suggestions.length > 0 && <> Try: {a.suggestions.map((s) => <button key={s} type="button" className="chip" style={{ height: 24, padding: '0 10px', fontSize: '0.75rem' }} onClick={() => onChange(s)}>{s}</button>)}</>}
      </span>
    );
  }
  return (
    <label className="field">
      <span className="field-label">Username</span>
      <div className="input-wrap">
        <span className="input-prefix">@</span>
        <input
          className="input has-prefix"
          value={value}
          onChange={(e) => onChange(e.target.value.toLowerCase().replace(/\s/g, '').slice(0, 30))}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="yourname"
          aria-invalid={typed && a.settled && (!a.valid || a.available === false)}
        />
      </div>
      {hint}
    </label>
  );
}

export function EmailField({ value, onChange, checkAvailability = true }: { value: string; onChange: (v: string) => void; checkAvailability?: boolean }) {
  const a = useAvailability('email', checkAvailability ? value : '');
  const typed = value.length > 0;
  const bad = typed && a.settled && !EMAIL_RE.test(value.trim().toLowerCase());
  return (
    <label className="field">
      <span className="field-label">Email</span>
      <input className="input" type="email" value={value} onChange={(e) => onChange(e.target.value.slice(0, 254))} autoComplete="email" placeholder="you@example.com" aria-invalid={bad || a.available === false} />
      {bad && <span className="hint err"><X size={13} /> Enter a valid email address</span>}
      {checkAvailability && !bad && a.available === false && <span className="hint err"><X size={13} /> An account with this email already exists — <a href="/login" style={{ textDecoration: 'underline' }}>log in</a>?</span>}
    </label>
  );
}

export function PasswordField({ value, onChange, label = 'Password', autoComplete = 'new-password', meter = true }: { value: string; onChange: (v: string) => void; label?: string; autoComplete?: string; meter?: boolean }) {
  const [show, setShow] = useState(false);
  const s = passwordStrength(value);
  return (
    <label className="field">
      <span className="field-label">{label}{meter && value && <span className="counter">{s.label}</span>}</span>
      <div className="input-wrap">
        <input className="input" type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value.slice(0, 200))} autoComplete={autoComplete} placeholder={meter ? 'At least 8 characters' : ''} />
        <span className="input-adorn">
          <button type="button" className="icon-btn sm" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>
            {show ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </span>
      </div>
      {meter && (
        <>
          <div className="strength" data-score={s.score}><i /><i /><i /><i /></div>
          <span className="hint">Use 8+ characters with a mix of letters, numbers and symbols.</span>
        </>
      )}
    </label>
  );
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Birthday as YYYY-MM-DD via three selects (like Instagram). */
export function BirthdayField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const hydrated = useHydrated();
  const [y, m, d] = value ? value.split('-').map(Number) : [0, 0, 0];
  const thisYear = hydrated ? new Date().getFullYear() : 0;
  const years = thisYear ? Array.from({ length: 110 }, (_, i) => thisYear - i) : [];
  const daysInMonth = m ? new Date(y || 2000, m, 0).getDate() : 31;
  const set = (ny: number, nm: number, nd: number) => {
    if (!ny || !nm || !nd) return onChange(`${ny || '0000'}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`.replace(/^0000-00-00$/, ''));
    const maxD = new Date(ny, nm, 0).getDate();
    onChange(`${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(nd, maxD)).padStart(2, '0')}`);
  };
  return (
    <div className="field">
      <span className="field-label">Birthday</span>
      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1.1fr', gap: 10 }}>
        <select className="input" value={m || ''} onChange={(e) => set(y, Number(e.target.value), d)} aria-label="Month">
          <option value="" disabled>Month</option>
          {MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
        </select>
        <select className="input" value={d || ''} onChange={(e) => set(y, m, Number(e.target.value))} aria-label="Day">
          <option value="" disabled>Day</option>
          {Array.from({ length: daysInMonth }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select>
        <select className="input" value={y || ''} onChange={(e) => set(Number(e.target.value), m, d)} aria-label="Year">
          <option value="" disabled>Year</option>
          {years.map((yr) => <option key={yr} value={yr}>{yr}</option>)}
        </select>
      </div>
    </div>
  );
}

export const isCompleteDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !v.includes('-00') && !v.startsWith('0');

export function AvatarUploader({ value, onChange, user }: { value: string | null; onChange: (v: string | null) => void; user: { username: string; displayName?: string } }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="avatar-picker">
      <button type="button" onClick={() => input.current?.click()} style={{ position: 'relative', borderRadius: '50%' }} aria-label="Choose profile photo">
        <Avatar user={{ ...user, avatarUrl: value }} size={92} />
        <span style={{ position: 'absolute', right: -2, bottom: -2, width: 32, height: 32, borderRadius: '50%', background: 'var(--brand)', display: 'grid', placeItems: 'center', border: '3px solid var(--bg-raised)' }}>
          {busy ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <Camera size={15} />}
        </span>
      </button>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => input.current?.click()}>{value ? 'Change photo' : 'Upload photo'}</button>
          {value && <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(null)}><Trash2 size={14} /> Remove</button>}
        </div>
        <span className="hint">{error ? <span style={{ color: 'var(--danger)' }}>{error}</span> : 'Square crop, JPEG/PNG/WebP.'}</span>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setBusy(true);
          setError('');
          try {
            onChange(await fileToAvatar(file));
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}

export function GenrePicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="chips">
      {GENRES.map((g) => {
        const on = value.includes(g);
        return (
          <button key={g} type="button" className="chip" data-active={on} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== g) : [...value, g].slice(0, 10))}>
            {on && <Check size={14} />} {g}
          </button>
        );
      })}
    </div>
  );
}

const VIS: { v: Visibility; label: string; icon: typeof Globe2 }[] = [
  { v: 'PUBLIC', label: 'Everyone', icon: Globe2 },
  { v: 'FOLLOWERS', label: 'Followers', icon: Users },
  { v: 'PRIVATE', label: 'Only me', icon: Lock },
];

export function VisibilityPicker({ value, onChange, label }: { value: Visibility; onChange: (v: Visibility) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {VIS.map(({ v, label: l, icon: Icon }) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} data-on={value === v} onClick={() => onChange(v)}>
          <Icon size={14} /> {l}
        </button>
      ))}
    </div>
  );
}

/** Redirect-free "already signed in" detection for auth pages. */
export function useSignedInRedirect(onSignedIn: () => void, signedIn: boolean) {
  const fired = useRef(false);
  useEffect(() => {
    if (signedIn && !fired.current) {
      fired.current = true;
      onSignedIn();
    }
  }, [signedIn, onSignedIn]);
}
