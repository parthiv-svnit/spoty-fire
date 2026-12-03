/** Layout-matching loading placeholders. */
export function RowsSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, height: 60, padding: '0 16px' }}>
          <div className="sk" style={{ width: 44, height: 44, borderRadius: 6, animationDelay: `${i * 40}ms` }} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="sk sk-text" style={{ width: `${45 - (i % 3) * 8}%` }} />
            <div className="sk sk-text" style={{ width: `${25 + (i % 4) * 5}%`, height: 10 }} />
          </div>
          <div className="sk sk-text" style={{ width: 36 }} />
        </div>
      ))}
    </div>
  );
}

export function CardsSkeleton({ count = 6, round = false }: { count?: number; round?: boolean }) {
  return (
    <div className="shelf-track" aria-busy="true" style={{ overflow: 'hidden' }}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="sk" style={{ aspectRatio: '1', borderRadius: round ? '50%' : 8, animationDelay: `${i * 50}ms` }} />
          <div className="sk sk-text" style={{ width: '80%' }} />
          <div className="sk sk-text" style={{ width: '55%', height: 10 }} />
        </div>
      ))}
    </div>
  );
}

export function HeroSkeleton({ round = false }: { round?: boolean }) {
  return (
    <div className="hero" aria-busy="true" style={{ background: 'linear-gradient(180deg, rgba(255,255,255,0.06), transparent)' }}>
      <div className="sk hero-art" style={round ? { borderRadius: '50%' } : undefined} />
      <div className="hero-body" style={{ flex: 1 }}>
        <div className="sk sk-text" style={{ width: 80 }} />
        <div className="sk" style={{ width: '55%', height: 56, borderRadius: 10 }} />
        <div className="sk sk-text" style={{ width: '35%' }} />
      </div>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="page" aria-busy="true">
      <div className="section">
        <div className="sk sk-text" style={{ width: 200, height: 22, marginBottom: 18 }} />
        <CardsSkeleton />
      </div>
      <div className="section">
        <div className="sk sk-text" style={{ width: 160, height: 22, marginBottom: 18 }} />
        <RowsSkeleton rows={5} />
      </div>
    </div>
  );
}
