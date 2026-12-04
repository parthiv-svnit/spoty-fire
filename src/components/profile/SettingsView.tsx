'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Heart, History, Keyboard, KeyRound, LogOut, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { useHydrated } from '@/hooks/useHydrated';
import { useUserStore } from '@/store/userStore';
import { usePlayerStore } from '@/store/playerStore';
import { Dialog } from '@/components/ui/Dialog';
import { toast } from '@/components/ui/Toaster';
import { PageSkeleton } from '@/components/ui/Skeletons';
import { logOut } from '@/components/layout/UserMenu';
import {
  AvatarUploader, BirthdayField, EmailField, GenrePicker, PasswordField, UsernameField, VisibilityPicker, isCompleteDate, useAvailability,
} from '@/components/auth/Fields';
import type { MeUser, Visibility } from '@/lib/users';

function Section({ id, icon, title, desc, children }: { id: string; icon: React.ReactNode; title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="section panel" id={id} style={{ scrollMarginTop: 90 }}>
      <div className="panel-head" style={{ alignItems: 'flex-start' }}>
        <div>
          <h3>{icon} {title}</h3>
          {desc && <p className="small" style={{ marginTop: 4 }}>{desc}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function ProfileForm({ me }: { me: MeUser }) {
  const setUser = useUserStore((s) => s.setUser);
  const qc = useQueryClient();
  const [f, setF] = useState({
    displayName: me.displayName, username: me.username, bio: me.bio ?? '', pronouns: me.pronouns ?? '', website: me.website ?? '',
    location: me.location ?? '', avatarUrl: me.avatarUrl, birthday: me.birthday ?? '', favoriteGenres: me.favoriteGenres,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const uname = useAvailability('username', f.username, me.username);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uname.available === false) return setError('That username is taken.');
    if (f.birthday && !isCompleteDate(f.birthday)) return setError('Select your full birthday.');
    setBusy(true);
    setError('');
    try {
      const { user } = await api<{ user: MeUser }>('/api/me', {
        method: 'PATCH',
        body: {
          displayName: f.displayName.trim(), username: f.username, bio: f.bio.trim(), pronouns: f.pronouns.trim(), website: f.website.trim(),
          location: f.location.trim(), avatarUrl: f.avatarUrl, favoriteGenres: f.favoriteGenres, ...(f.birthday ? { birthday: f.birthday } : {}),
        },
      });
      setUser(user);
      await qc.invalidateQueries({ queryKey: ['profile'] });
      toast('Profile saved', 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <AvatarUploader value={f.avatarUrl} onChange={(v) => set('avatarUrl', v)} user={{ username: f.username, displayName: f.displayName }} />
      <div className="form-grid">
        <label className="field">
          <span className="field-label">Name</span>
          <input className="input" value={f.displayName} onChange={(e) => set('displayName', e.target.value.slice(0, 50))} />
        </label>
        <UsernameField value={f.username} onChange={(v) => set('username', v)} current={me.username} />
      </div>
      <label className="field">
        <span className="field-label">Bio <span className="counter">{f.bio.length}/150</span></span>
        <textarea className="input" rows={3} value={f.bio} onChange={(e) => set('bio', e.target.value.slice(0, 150))} placeholder="Tell people what you’re into" />
      </label>
      <div className="form-grid">
        <label className="field">
          <span className="field-label">Pronouns</span>
          <input className="input" value={f.pronouns} onChange={(e) => set('pronouns', e.target.value.slice(0, 30))} placeholder="e.g. they/them" />
        </label>
        <label className="field">
          <span className="field-label">Location</span>
          <input className="input" value={f.location} onChange={(e) => set('location', e.target.value.slice(0, 60))} placeholder="City, country" />
        </label>
      </div>
      <label className="field">
        <span className="field-label">Website</span>
        <input className="input" value={f.website} onChange={(e) => set('website', e.target.value.slice(0, 200))} placeholder="yoursite.com" inputMode="url" />
      </label>
      <BirthdayField value={f.birthday} onChange={(v) => set('birthday', v)} />
      <span className="hint" style={{ marginTop: -10 }}>Private — never shown on your profile.</span>
      <div className="field">
        <span className="field-label">Favourite genres</span>
        <GenrePicker value={f.favoriteGenres} onChange={(v) => set('favoriteGenres', v)} />
      </div>
      {error && <div className="form-error" role="alert"><AlertCircle size={18} /><span>{error}</span></div>}
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="submit" className="btn btn-primary" disabled={busy || uname.checking}>{busy ? <span className="spinner" /> : 'Save changes'}</button>
        <Link href={`/profile/${me.username}`} className="btn btn-ghost">View profile</Link>
      </div>
    </form>
  );
}

function PrivacyForm({ me }: { me: MeUser }) {
  const setUser = useUserStore((s) => s.setUser);
  const qc = useQueryClient();
  const update = async (key: 'likesVisibility' | 'historyVisibility', v: Visibility) => {
    const prev = me[key];
    setUser({ ...me, [key]: v });
    try {
      const { user } = await api<{ user: MeUser }>('/api/me', { method: 'PATCH', body: { [key]: v } });
      setUser(user);
      void qc.invalidateQueries({ queryKey: ['profile'] });
      toast('Privacy updated', 'success');
    } catch (err) {
      setUser({ ...me, [key]: prev });
      toast((err as Error).message, 'error');
    }
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><Heart size={18} /><div><b>Liked songs</b><div className="small muted">Who can see your likes on your profile</div></div></div>
        <VisibilityPicker value={me.likesVisibility} onChange={(v) => update('likesVisibility', v)} label="Liked songs visibility" />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><History size={18} /><div><b>Listening history</b><div className="small muted">Who can see what you’ve recently played</div></div></div>
        <VisibilityPicker value={me.historyVisibility} onChange={(v) => update('historyVisibility', v)} label="Listening history visibility" />
      </div>
      <p className="hint">Each playlist has its own Public / Private switch — open a playlist and choose Edit.</p>
    </div>
  );
}

function AccountForm({ me }: { me: MeUser }) {
  const router = useRouter();
  const qc = useQueryClient();
  const setUser = useUserStore((s) => s.setUser);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [delPassword, setDelPassword] = useState('');

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/me/password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
      setCurrent('');
      setNext('');
      toast('Password changed — other devices were signed out', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const secure = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { user } = await api<{ user: MeUser }>('/api/me', { method: 'PATCH', body: { email, password: next } });
      setUser(user);
      setNext('');
      toast('Your account is secured — you can now log in anywhere', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api('/api/me', { method: 'DELETE', body: { password: delPassword } });
      await logOut();
      qc.clear();
      toast('Your account was deleted', 'success');
      router.push('/');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {me.hasPassword ? (
        <>
          <div className="kv"><dt>Email</dt><dd>{me.email}</dd></div>
          <form onSubmit={changePassword} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <PasswordField label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" meter={false} />
            <PasswordField label="New password" value={next} onChange={setNext} />
            <div><button type="submit" className="btn btn-outline" disabled={busy || !current || next.length < 8}><KeyRound size={16} /> Change password</button></div>
          </form>
        </>
      ) : (
        <form onSubmit={secure} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="form-error" style={{ background: 'var(--brand-soft)', borderColor: 'rgba(255,90,54,0.3)', color: 'var(--text)' }}>
            <ShieldCheck size={18} color="var(--brand)" />
            <span>This account was created on this device only. Add an email and password so you can log in on any device.</span>
          </div>
          <EmailField value={email} onChange={setEmail} />
          <PasswordField value={next} onChange={setNext} />
          <div><button type="submit" className="btn btn-primary" disabled={busy}>Secure my account</button></div>
        </form>
      )}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', borderTop: '1px solid var(--line)', paddingTop: 18 }}>
        <button type="button" className="btn btn-outline" onClick={async () => { await logOut(); qc.clear(); router.push('/'); }}><LogOut size={16} /> Log out</button>
        <button type="button" className="btn btn-danger" onClick={() => setDeleting(true)}><Trash2 size={16} /> Delete account</button>
      </div>
      <Dialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Delete your account?"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setDeleting(false)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={remove} disabled={me.hasPassword && !delPassword}>Delete forever</button>
          </>
        }
      >
        <p>Your profile, playlists, likes and history will be permanently deleted. This can’t be undone.</p>
        {me.hasPassword && <PasswordField label="Confirm with your password" value={delPassword} onChange={setDelPassword} autoComplete="current-password" meter={false} />}
      </Dialog>
    </div>
  );
}

function PlaybackForm() {
  const autoplay = usePlayerStore((s) => s.autoplay);
  const toggleAutoplay = usePlayerStore((s) => s.toggleAutoplay);
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
      <div><b>Autoplay</b><div className="small muted">When your queue ends, keep playing similar songs.</div></div>
      <button type="button" className="switch" role="switch" aria-checked={autoplay} aria-label="Autoplay" onClick={toggleAutoplay} />
    </div>
  );
}

const SHORTCUTS: [string, string][] = [
  ['Space or K', 'Play / pause'], ['Shift + N', 'Next song'], ['Shift + P', 'Previous song'], ['← / →', 'Back / forward 10 seconds'],
  ['Shift + ↑ / ↓', 'Volume up / down'], ['M', 'Mute / unmute'], ['L', 'Like / unlike the current song'], ['S', 'Shuffle on / off'],
  ['R', 'Repeat: off → all → one'], ['Q', 'Open / close the queue'], ['/', 'Search'], ['Esc', 'Close now playing'],
];

export function SettingsView() {
  const hydrated = useHydrated();
  const me = useUserStore((s) => s.user);
  const status = useUserStore((s) => s.status);
  if (!hydrated || (status === 'unknown' && !me)) return <PageSkeleton />;
  return (
    <div className="page page-narrow">
      <section className="section"><h1>Settings</h1></section>
      {me ? (
        <>
          <Section id="profile" icon={<UserRound size={18} />} title="Edit profile" desc="This is how people see you on Spoty-Fire.">
            <ProfileForm key={me.id} me={me} />
          </Section>
          <Section id="privacy" icon={<ShieldCheck size={18} />} title="Privacy" desc="Choose who can see your activity.">
            <PrivacyForm me={me} />
          </Section>
          <Section id="account" icon={<KeyRound size={18} />} title="Account">
            <AccountForm me={me} />
          </Section>
        </>
      ) : (
        <section className="section panel" style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220 }}><h3>Log in to edit your profile</h3><p className="small">Your profile, privacy and account settings live here.</p></div>
          <Link href="/login?next=/settings" className="btn btn-light">Log in</Link>
        </section>
      )}
      <Section id="playback" icon={<Heart size={18} />} title="Playback">
        <PlaybackForm />
      </Section>
      <Section id="shortcuts" icon={<Keyboard size={18} />} title="Keyboard shortcuts">
        <dl className="kv" style={{ gridTemplateColumns: '1fr auto' }}>
          {SHORTCUTS.map(([k, v]) => (
            <div key={k} style={{ display: 'contents' }}>
              <dt>{v}</dt>
              <dd><code style={{ background: 'var(--surface-3)', padding: '2px 8px', borderRadius: 6, fontFamily: 'var(--mono)', fontSize: '0.8rem' }}>{k}</code></dd>
            </div>
          ))}
        </dl>
      </Section>
    </div>
  );
}
