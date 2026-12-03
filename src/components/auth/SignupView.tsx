'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, Cake, Globe2, Heart, History, Lock } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { useUserStore } from '@/store/userStore';
import { LogoMark } from '@/components/layout/Logo';
import { toast } from '@/components/ui/Toaster';
import { EMAIL_RE, USERNAME_RE, passwordStrength, type MeUser, type Visibility } from '@/lib/users';
import {
  AvatarUploader, BirthdayField, EmailField, GenrePicker, PasswordField, UsernameField, VisibilityPicker,
  isCompleteDate, useAvailability, useSignedInRedirect,
} from './Fields';

const STEPS = ['Account', 'Birthday', 'Profile', 'Taste', 'Privacy'] as const;

function ageFrom(birthday: string) {
  const d = new Date(`${birthday}T00:00:00Z`);
  return (Date.now() - d.getTime()) / (365.25 * 86_400_000);
}

export function SignupView() {
  const router = useRouter();
  const qc = useQueryClient();
  const user = useUserStore((s) => s.user);
  const setUser = useUserStore((s) => s.setUser);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [f, setF] = useState({
    email: '', displayName: '', username: '', password: '', birthday: '',
    avatarUrl: null as string | null, bio: '', pronouns: '', website: '', location: '',
    favoriteGenres: [] as string[], likesVisibility: 'PUBLIC' as Visibility, historyVisibility: 'FOLLOWERS' as Visibility,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  const goHome = useCallback(() => router.replace('/'), [router]);
  useSignedInRedirect(goHome, Boolean(user) && !busy);

  const uname = useAvailability('username', f.username);
  const mail = useAvailability('email', f.email);

  const stepError = (): string => {
    if (step === 0) {
      if (!EMAIL_RE.test(f.email.trim().toLowerCase())) return 'Enter a valid email address.';
      if (mail.available === false) return 'An account with this email already exists.';
      if (!f.displayName.trim()) return 'Enter your name.';
      if (!USERNAME_RE.test(f.username)) return 'Choose a valid username.';
      if (uname.available === false) return 'That username is taken.';
      if (passwordStrength(f.password).score < 2 || !/[^A-Za-z]/.test(f.password)) return 'Choose a stronger password (8+ characters, letters and numbers or symbols).';
    }
    if (step === 1) {
      if (!isCompleteDate(f.birthday)) return 'Select your full birthday.';
      if (ageFrom(f.birthday) < 13) return 'You must be at least 13 years old to use Spoty-Fire.';
    }
    return '';
  };

  const next = async () => {
    const e = stepError();
    if (e) return setError(e);
    setError('');
    if (step < STEPS.length - 1) return setStep(step + 1);
    setBusy(true);
    try {
      const { user: me } = await api<{ user: MeUser }>('/api/auth/signup', {
        method: 'POST',
        body: {
          ...f,
          email: f.email.trim().toLowerCase(),
          displayName: f.displayName.trim(),
          bio: f.bio.trim() || undefined,
          pronouns: f.pronouns.trim() || undefined,
          website: f.website.trim() || undefined,
          location: f.location.trim() || undefined,
          avatarUrl: f.avatarUrl ?? undefined,
        },
      });
      setUser(me);
      await qc.invalidateQueries();
      toast(`Welcome to Spoty-Fire, ${me.displayName.split(' ')[0]}! 🎉`, 'success');
      router.replace(`/profile/${me.username}`);
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      if (/email/i.test(msg) || /username/i.test(msg) || /password/i.test(msg)) setStep(0);
      else if (/birthday|13 years/i.test(msg)) setStep(1);
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <form
        className="auth-card wide"
        onSubmit={(e) => {
          e.preventDefault();
          void next();
        }}
        noValidate
      >
        <div className="steps" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
          {STEPS.map((s, i) => <i key={s} data-on={i <= step} />)}
        </div>

        {step === 0 && (
          <>
            <div className="auth-head">
              <LogoMark size={48} />
              <h1>Create your account</h1>
              <p>Sign up to save music, follow friends and listen together.</p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <EmailField value={f.email} onChange={(v) => set('email', v)} />
              <label className="field">
                <span className="field-label">Full name</span>
                <input className="input" value={f.displayName} onChange={(e) => set('displayName', e.target.value.slice(0, 50))} autoComplete="name" placeholder="Your name" />
                <span className="hint">Shown on your profile. You can change it anytime.</span>
              </label>
              <UsernameField value={f.username} onChange={(v) => set('username', v)} />
              <PasswordField value={f.password} onChange={(v) => set('password', v)} />
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <div className="auth-head">
              <div className="feature-icon" style={{ margin: '0 auto 18px', width: 64, height: 64, borderRadius: '50%' }}><Cake size={28} /></div>
              <h1>Add your birthday</h1>
              <p>This won’t be part of your public profile.</p>
            </div>
            <BirthdayField value={f.birthday} onChange={(v) => set('birthday', v)} />
            <p className="hint" style={{ marginTop: 12 }}>You need to be at least 13 to use Spoty-Fire. We use your birthday to keep the community safe.</p>
          </>
        )}

        {step === 2 && (
          <>
            <div className="auth-head">
              <h1>Make it yours</h1>
              <p>Add a photo and a few details so friends can recognise you.</p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <AvatarUploader value={f.avatarUrl} onChange={(v) => set('avatarUrl', v)} user={{ username: f.username || 'you', displayName: f.displayName }} />
              <label className="field">
                <span className="field-label">Bio <span className="counter">{f.bio.length}/150</span></span>
                <textarea className="input" rows={3} value={f.bio} onChange={(e) => set('bio', e.target.value.slice(0, 150))} placeholder="Tell people what you’re into" />
              </label>
              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Pronouns</span>
                  <input className="input" value={f.pronouns} onChange={(e) => set('pronouns', e.target.value.slice(0, 30))} placeholder="e.g. she/her" />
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
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <div className="auth-head">
              <h1>What do you listen to?</h1>
              <p>Pick a few genres — they’ll show on your profile and shape your Home.</p>
            </div>
            <GenrePicker value={f.favoriteGenres} onChange={(v) => set('favoriteGenres', v)} />
            <p className="hint" style={{ marginTop: 14 }}>{f.favoriteGenres.length ? `${f.favoriteGenres.length} selected` : 'Optional — you can skip this.'}</p>
          </>
        )}

        {step === 4 && (
          <>
            <div className="auth-head">
              <h1>Your privacy</h1>
              <p>Choose who can see your activity. Change it anytime in Settings.</p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div className="panel" style={{ padding: 18 }}>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
                  <Heart size={18} color="var(--brand)" />
                  <div><b>Liked songs</b><div className="small muted">Shown on your profile</div></div>
                </div>
                <VisibilityPicker value={f.likesVisibility} onChange={(v) => set('likesVisibility', v)} label="Who can see your liked songs" />
              </div>
              <div className="panel" style={{ padding: 18 }}>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
                  <History size={18} color="var(--brand)" />
                  <div><b>Listening history</b><div className="small muted">Your recently played songs</div></div>
                </div>
                <VisibilityPicker value={f.historyVisibility} onChange={(v) => set('historyVisibility', v)} label="Who can see your listening history" />
              </div>
              <p className="hint"><Globe2 size={13} /> Playlists have their own Public / <Lock size={12} /> Private setting when you create them.</p>
            </div>
          </>
        )}

        {error && (
          <div className="form-error" role="alert" style={{ marginTop: 18 }}>
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, marginTop: 24 }}>
          {step > 0 && (
            <button type="button" className="btn btn-outline btn-lg" onClick={() => { setError(''); setStep(step - 1); }} disabled={busy} aria-label="Back">
              <ArrowLeft size={18} />
            </button>
          )}
          <button type="submit" className="btn btn-primary btn-lg" style={{ flex: 1 }} disabled={busy || (step === 0 && (uname.checking || mail.checking))}>
            {busy ? <span className="spinner" /> : step === STEPS.length - 1 ? 'Create account' : (step === 2 || step === 3) && !(step === 3 ? f.favoriteGenres.length : f.avatarUrl || f.bio) ? 'Skip for now' : 'Next'}
          </button>
        </div>
        {step === 0 && <p className="auth-foot">Already have an account? <Link href="/login">Log in</Link></p>}
      </form>
    </div>
  );
}
