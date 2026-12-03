import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import './globals.css';
import { Providers } from '@/components/Providers';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopBar } from '@/components/layout/TopBar';
import { MobileNav } from '@/components/layout/MobileNav';
import { IpOriginNotice } from '@/components/layout/IpOriginNotice';
import { PersistentPlayer } from '@/components/player/PersistentPlayer';

export const metadata: Metadata = {
  title: { default: 'Spoty-Fire — Music, together', template: '%s · Spoty-Fire' },
  description: 'Stream millions of songs, build playlists, and listen in perfect sync with friends across all your devices.',
  applicationName: 'Spoty-Fire',
  keywords: ['music', 'streaming', 'listen together', 'party', 'playlists', 'lyrics'],
  openGraph: {
    title: 'Spoty-Fire — Music, together',
    description: 'Stream millions of songs and listen in perfect sync with friends.',
    type: 'website',
  },
  icons: { icon: '/favicon.ico' },
};

export const viewport: Viewport = {
  themeColor: '#08080a',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      {/* Extensions (Grammarly, ColorZilla, …) add attributes to <body>; don't flag those as hydration errors. */}
      <body suppressHydrationWarning>
        <Providers>
          <div className="shell">
            <Sidebar />
            <div className="main-col">
              <TopBar />
              <IpOriginNotice />
              <main className="content" id="main">{children}</main>
            </div>
          </div>
          <PersistentPlayer />
          <MobileNav />
        </Providers>
      </body>
    </html>
  );
}
