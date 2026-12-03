import Link from 'next/link';
import { Disc3 } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="page">
      <div className="empty" style={{ paddingTop: 100 }}>
        <div className="empty-icon"><Disc3 size={28} /></div>
        <h3>This page skipped a beat</h3>
        <p>We couldn’t find what you were looking for. It may have been moved or made private.</p>
        <Link href="/" className="btn btn-light" style={{ marginTop: 8 }}>Back to Home</Link>
      </div>
    </div>
  );
}
