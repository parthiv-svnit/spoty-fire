'use client';

import { useEffect } from 'react';
import { RotateCcw, TriangleAlert } from 'lucide-react';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.warn('[page error]', error.message);
  }, [error]);
  return (
    <div className="page">
      <div className="empty" style={{ paddingTop: 100 }}>
        <div className="empty-icon"><TriangleAlert size={26} /></div>
        <h3>Something went wrong</h3>
        <p>This part of the app hit an unexpected problem. Your music keeps playing.</p>
        <button type="button" className="btn btn-light" onClick={reset} style={{ marginTop: 8 }}>
          <RotateCcw size={16} /> Try again
        </button>
      </div>
    </div>
  );
}
