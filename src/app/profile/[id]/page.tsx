'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import axios from 'axios';
import { usePlayerStore } from '@/store/playerStore';

interface PlaylistData {
  id: string;
  title: string;
  _count: { tracks: number };
  isPublic: boolean;
}

interface DeviceData {
  id: string;
  name: string;
  autoSyncEnabled: boolean;
}

interface ProfileData {
  id: string;
  username: string;
  bio: string | null;
  avatarUrl: string | null;
  playlists: PlaylistData[];
  trustedDevices: DeviceData[];
  _count: { followers: number; following: number };
}

type Tab = 'playlists' | 'devices';

function StatPill({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <p style={{ fontWeight: 800, fontSize: '1.4rem', color: 'var(--text-primary)', lineHeight: 1 }}>{value.toLocaleString()}</p>
      <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>{label}</p>
    </div>
  );
}

function Skeleton({ w, h, radius = 8 }: { w: number | string; h: number; radius?: number }) {
  return (
    <div style={{
      width: w, height: h, borderRadius: radius,
      background: 'linear-gradient(90deg, var(--bg-card) 25%, var(--bg-elevated) 50%, var(--bg-card) 75%)',
      backgroundSize: '200% 100%',
      animation: 'shimmer 1.5s infinite',
    }} />
  );
}

export default function ProfilePage() {
  const params = useParams();
  const id = params?.id as string;
  const [activeTab, setActiveTab] = useState<Tab>('playlists');
  const [followedLocal, setFollowedLocal] = useState<boolean | null>(null);
  const queryClient = useQueryClient();

  const { data: profile, isLoading, error } = useQuery<ProfileData>({
    queryKey: ['profile', id],
    queryFn: async () => {
      const res = await axios.get(`/api/users/${id}`);
      return res.data;
    },
    enabled: !!id,
    retry: 1,
  });

  const followMutation = useMutation({
    mutationFn: async () => {
      const res = await axios.post(`/api/users/${id}/follow`);
      return res.data as { following: boolean };
    },
    onSuccess: (data) => {
      setFollowedLocal(data.following);
      queryClient.invalidateQueries({ queryKey: ['profile', id] });
    },
  });

  if (isLoading) {
    return (
      <div style={{ padding: '2.5rem', maxWidth: 900 }}>
        <style>{`@keyframes shimmer { 0%{background-position:200% 0} 100%{background-position:-200% 0} }`}</style>
        <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'center', marginBottom: '2rem' }}>
          <Skeleton w={96} h={96} radius={50} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <Skeleton w={180} h={24} />
            <Skeleton w={280} h={16} />
            <Skeleton w={120} h={16} />
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1rem' }}>
          {[...Array(4)].map((_, i) => <Skeleton key={i} w="100%" h={140} radius={12} />)}
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center' }}>
        <p style={{ fontSize: '3.5rem', marginBottom: '1rem' }}>👤</p>
        <h2 style={{ marginBottom: '0.5rem' }}>User not found</h2>
        <p style={{ color: 'var(--text-muted)' }}>This profile doesn&rsquo;t exist or hasn&rsquo;t been created yet.</p>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '1rem' }}>
          Tip: Create a user via <code>POST /api/users</code> with a username.
        </p>
      </div>
    );
  }

  const initials = profile.username.slice(0, 2).toUpperCase();
  const followerCount = (profile._count.followers ?? 0) + (followedLocal === true ? 1 : followedLocal === false ? -1 : 0);
  const isFollowing = followedLocal;

  return (
    <div style={{ padding: '2rem 2.5rem', maxWidth: 960 }}>
      <style>{`@keyframes shimmer { 0%{background-position:200% 0} 100%{background-position:-200% 0} }`}</style>

      {/* ── Profile Header ─────────────────────────────────────────── */}
      <section
        className="fade-up"
        style={{
          display: 'flex', alignItems: 'flex-start', gap: '2rem',
          marginBottom: '2rem', padding: '2rem',
          background: 'linear-gradient(135deg, var(--bg-elevated), var(--bg-card))',
          borderRadius: 20, border: '1px solid var(--border)',
          position: 'relative', overflow: 'hidden',
        }}
      >
        {/* Faint glow behind avatar */}
        <div style={{
          position: 'absolute', top: -40, left: -40, width: 200, height: 200,
          background: 'radial-gradient(ellipse, var(--accent-dim) 0%, transparent 70%)',
          opacity: 0.6, pointerEvents: 'none',
        }} />

        {/* Avatar */}
        <div style={{
          width: 96, height: 96, borderRadius: '50%', flexShrink: 0,
          background: 'linear-gradient(135deg, var(--accent), #a78bfa)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '2rem', fontWeight: 700, color: 'white',
          boxShadow: '0 0 32px var(--accent-glow)', position: 'relative', zIndex: 1,
          overflow: 'hidden',
        }}>
          {profile.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.avatarUrl} alt={profile.username} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : initials}
        </div>

        {/* Info */}
        <div style={{ flex: 1, position: 'relative', zIndex: 1 }}>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 800, marginBottom: '0.3rem' }}>
            @{profile.username}
          </h1>
          {profile.bio && (
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1rem', maxWidth: 440, lineHeight: 1.6 }}>
              {profile.bio}
            </p>
          )}
          <div style={{ display: 'flex', gap: '2rem', alignItems: 'center' }}>
            <StatPill label="Followers" value={followerCount} />
            <div style={{ width: 1, height: 30, background: 'var(--border)' }} />
            <StatPill label="Following" value={profile._count.following ?? 0} />
            <div style={{ width: 1, height: 30, background: 'var(--border)' }} />
            <StatPill label="Playlists" value={profile.playlists.length} />
          </div>
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', position: 'relative', zIndex: 1 }}>
          <button
            id="follow-btn"
            onClick={() => followMutation.mutate()}
            disabled={followMutation.isPending}
            className={isFollowing ? 'btn-ghost' : 'btn-primary'}
            style={{ minWidth: 100, transition: 'all 0.2s' }}
          >
            {followMutation.isPending ? '…' : isFollowing ? '✓ Following' : '+ Follow'}
          </button>
        </div>
      </section>

      {/* ── Tabs ───────────────────────────────────────────────────── */}
      <div style={{ display: 'flex', gap: '0', marginBottom: '1.5rem', borderBottom: '1px solid var(--border)' }}>
        {(['playlists', 'devices'] as Tab[]).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              padding: '0.75rem 1.5rem',
              color: activeTab === tab ? 'var(--text-primary)' : 'var(--text-muted)',
              fontWeight: activeTab === tab ? 700 : 400,
              fontSize: '0.9rem',
              borderBottom: activeTab === tab ? '2px solid var(--accent)' : '2px solid transparent',
              marginBottom: -1,
              transition: 'all 0.15s',
              textTransform: 'capitalize',
            }}
          >
            {tab === 'playlists' ? `🎵 Playlists (${profile.playlists.length})` : `📱 Devices (${profile.trustedDevices.length})`}
          </button>
        ))}
      </div>

      {/* ── Playlists Tab ───────────────────────────────────────────── */}
      {activeTab === 'playlists' && (
        <section className="fade-up-2">
          {profile.playlists.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
              <p style={{ fontSize: '2.5rem', marginBottom: '0.75rem' }}>🎵</p>
              <p>No public playlists yet.</p>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '1rem' }}>
              {profile.playlists.map((pl) => {
                const hue1 = Math.abs(pl.id.charCodeAt(0) * 15) % 360;
                const hue2 = Math.abs((pl.id.charCodeAt(2) || 0) * 17) % 360;
                return (
                  <div
                    key={pl.id}
                    className="card"
                    style={{ padding: '0', overflow: 'hidden', cursor: 'pointer', transition: 'transform 0.2s' }}
                    onMouseEnter={(e) => (e.currentTarget.style.transform = 'translateY(-4px)')}
                    onMouseLeave={(e) => (e.currentTarget.style.transform = 'translateY(0)')}
                  >
                    <div style={{
                      width: '100%', aspectRatio: '1',
                      background: `linear-gradient(135deg, hsl(${hue1},60%,25%), hsl(${hue2},60%,15%))`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: '2.5rem',
                    }}>♪</div>
                    <div style={{ padding: '0.75rem 1rem' }}>
                      <p style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.875rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {pl.title}
                      </p>
                      <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginTop: '0.15rem' }}>
                        {pl._count.tracks} track{pl._count.tracks !== 1 ? 's' : ''}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ── Devices Tab ────────────────────────────────────────────── */}
      {activeTab === 'devices' && (
        <section className="fade-up-2">
          {profile.trustedDevices.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
              <p style={{ fontSize: '2.5rem', marginBottom: '0.75rem' }}>📱</p>
              <p>No trusted devices registered.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {profile.trustedDevices.map((device) => (
                <div
                  key={device.id}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '1rem',
                    padding: '1rem 1.25rem',
                    background: 'var(--bg-card)', borderRadius: 12,
                    border: '1px solid var(--border)',
                  }}
                >
                  <span style={{ fontSize: '1.5rem' }}>📱</span>
                  <div style={{ flex: 1 }}>
                    <p style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9rem' }}>
                      {device.name}
                    </p>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginTop: '0.15rem' }}>
                      Trusted device
                    </p>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    {device.autoSyncEnabled && (
                      <span className="tag" style={{ background: 'var(--green-dim)', color: 'var(--green)' }}>Auto-Sync</span>
                    )}
                    <div style={{
                      width: 8, height: 8, borderRadius: '50%',
                      background: 'var(--green)',
                      boxShadow: '0 0 6px var(--green)',
                    }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
