import { Suspense } from 'react';
import type { Metadata } from 'next';
import { LoginView } from '@/components/auth/LoginView';

export const metadata: Metadata = { title: 'Log in' };

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="auth-wrap"><div className="auth-card"><div className="sk" style={{ height: 320 }} /></div></div>}>
      <LoginView />
    </Suspense>
  );
}
