'use client';

export default function ProfileRedirectPage() {
  return (
    <div style={{ padding: '3rem 2.5rem', textAlign: 'center' }}>
      <p style={{ fontSize: '3rem', marginBottom: '1rem' }}>👤</p>
      <h1 style={{ marginBottom: '0.5rem' }}>Your Profile</h1>
      <p style={{ marginBottom: '1.5rem' }}>
        Authentication coming soon. For now, visit a profile by ID:
      </p>
      <a
        href="/profile/demo"
        style={{
          display: 'inline-block',
          padding: '0.6rem 1.4rem',
          background: 'var(--accent)',
          color: 'white',
          borderRadius: '99px',
          fontWeight: 600,
          textDecoration: 'none',
        }}
      >
        View Demo Profile
      </a>
    </div>
  );
}
