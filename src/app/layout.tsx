import type { Metadata } from 'next';
import './globals.css';
import { Providers } from '@/components/Providers';
import { Sidebar } from '@/components/layout/Sidebar';
import { PersistentPlayer } from '@/components/player/PersistentPlayer';

export const metadata: Metadata = {
  title: 'Spoty-Fire — Social Music Sync',
  description:
    'Listen together in perfect sync. Share music with friends in real time with Spoty-Fire.',
  keywords: ['music', 'sync', 'social', 'collaborative listening', 'youtube music'],
  openGraph: {
    title: 'Spoty-Fire',
    description: 'Real-time social music synchronization',
    type: 'website',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Providers>
          <div style={{ display: 'flex', minHeight: '100vh' }}>
            <Sidebar />
            <main style={{ flex: 1, minWidth: 0, position: 'relative', zIndex: 1 }}>
              {children}
            </main>
          </div>
          {/* Globally persistent player — always mounted */}
          <PersistentPlayer />
        </Providers>
      </body>
    </html>
  );
}
