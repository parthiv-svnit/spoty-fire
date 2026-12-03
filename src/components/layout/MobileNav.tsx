'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense } from 'react';
import { Compass, Home, Library, Radio, Search } from 'lucide-react';
import { isActivePath } from './Sidebar';

const ITEMS = [
  { href: '/', icon: Home, label: 'Home' },
  { href: '/search', icon: Search, label: 'Search' },
  { href: '/explore', icon: Compass, label: 'Explore' },
  { href: '/library', icon: Library, label: 'Library' },
  { href: '/sync', icon: Radio, label: 'Together' },
];

function Items({ pathname }: { pathname: string | null }) {
  return (
    <>
      {ITEMS.map(({ href, icon: Icon, label }) => (
        <Link key={href} href={href} data-active={isActivePath(pathname, href)}>
          <Icon size={22} />
          {label}
        </Link>
      ))}
    </>
  );
}

function Active() {
  return <Items pathname={usePathname()} />;
}

export function MobileNav() {
  return (
    <nav className="mobile-nav" aria-label="Main">
      <Suspense fallback={<Items pathname={null} />}>
        <Active />
      </Suspense>
    </nav>
  );
}
