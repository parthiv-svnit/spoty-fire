import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { MeUser } from '@/lib/users';

export type AuthStatus = 'unknown' | 'authenticated' | 'anonymous';

interface UserState {
  /** Cached profile of the signed-in user (the session itself is an httpOnly cookie). */
  user: MeUser | null;
  /** Device token of a legacy (pre-password) account, sent as a Bearer header. */
  legacyToken: string | null;
  /** 'unknown' until /api/auth/me has answered this page load. */
  status: AuthStatus;
  setUser: (user: MeUser | null) => void;
  setStatus: (status: AuthStatus) => void;
  signOut: () => void;
}

export const useUserStore = create<UserState>()(
  persist(
    (set) => ({
      user: null,
      legacyToken: null,
      status: 'unknown',
      setUser: (user) => set({ user, status: user ? 'authenticated' : 'anonymous' }),
      setStatus: (status) => set({ status }),
      signOut: () => set({ user: null, legacyToken: null, status: 'anonymous' }),
    }),
    {
      name: 'sf-user-v1',
      version: 2,
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      partialize: (s) => ({ user: s.user, legacyToken: s.legacyToken }),
      // v1 stored { user: { id, username }, token } for device-bound accounts.
      migrate: (persisted, version) => {
        const p = (persisted ?? {}) as { user?: { id?: string; username?: string } | null; token?: string | null };
        if (version < 2 && p.user?.id && p.user.username) {
          const legacy: MeUser = {
            id: p.user.id, username: p.user.username, displayName: p.user.username, bio: null, avatarUrl: null,
            website: null, pronouns: null, location: null, createdAt: new Date(0).toISOString(), email: null,
            birthday: null, favoriteGenres: [], likesVisibility: 'PUBLIC', historyVisibility: 'FOLLOWERS', hasPassword: false,
          };
          return { user: legacy, legacyToken: p.token ?? null };
        }
        return persisted as UserState;
      },
    },
  ),
);

/** Authorization header for legacy accounts (cookie sessions need no header). */
export function authHeaders(): Record<string, string> {
  const { user, legacyToken } = useUserStore.getState();
  return user && legacyToken ? { Authorization: `Bearer ${user.id}.${legacyToken}` } : {};
}

export const isSignedIn = () => Boolean(useUserStore.getState().user);
