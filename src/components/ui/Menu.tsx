'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { usePhone } from '@/hooks/useMedia';
import { useSwipe } from '@/hooks/useSwipe';

export type MenuEntry =
  | {
      kind?: 'item';
      label: string;
      icon?: ReactNode;
      onSelect?: () => void;
      href?: string;
      danger?: boolean;
      disabled?: boolean;
      end?: ReactNode;
      /** keep the menu open after selecting (e.g. to open a dialog owned by the menu's parent) */
      keepOpen?: boolean;
      /** nested entries: a flyout on hover (desktop) or a sub-page of the sheet (phones) */
      submenu?: MenuEntry[];
    }
  | { kind: 'sep' }
  | { kind: 'label'; label: string }
  | { kind: 'custom'; node: ReactNode };

export interface MenuPoint {
  x: number;
  y: number;
  /** align the menu's right edge to x (for buttons at the end of a row) */
  alignRight?: boolean;
  /** submenus: if there is no room on the right, put the menu's right edge here instead */
  flipX?: number;
}

/** Anchor point just below an element (right-aligned). */
export function pointFrom(el: Element, alignRight = true): MenuPoint {
  const r = el.getBoundingClientRect();
  return { x: alignRight ? r.right : r.left, y: r.bottom + 6, alignRight };
}

interface MenuProps {
  at: MenuPoint | null;
  onClose: () => void;
  items: MenuEntry[];
  header?: ReactNode;
  label?: string;
  /** internal: this menu is a flyout of another menu */
  nested?: boolean;
  /** internal: close the whole menu tree (a flyout's item was chosen) */
  onDone?: () => void;
}

const HOVER_OPEN_MS = 70;

export function Menu({ at, onClose, items, header, label = 'Menu', nested = false, onDone }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  // Phones get a bottom sheet instead of a floating menu.
  const phone = usePhone();
  const sheet = phone && !nested;
  /** desktop flyout: which entry's submenu is open, and where */
  const [flyout, setFlyout] = useState<{ index: number; at: MenuPoint } | null>(null);
  /** phone sheet: which entry's submenu is shown in place of the main list */
  const [page, setPage] = useState<number | null>(null);
  const hoverTimer = useRef<number | null>(null);

  // Position inside the viewport (shift / flip when needed).
  useLayoutEffect(() => {
    if (!at || !ref.current || sheet) return;
    const el = ref.current;
    const { width, height } = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = at.alignRight ? at.x - width : at.x;
    let top = at.y;
    if (left + width > vw - 8) left = at.flipX !== undefined ? at.flipX - width : vw - width - 8;
    if (left < 8) left = 8;
    if (top + height > vh - 8) top = nested ? Math.max(8, vh - height - 8) : Math.max(8, at.y - height - 12);
    setPos({ left, top });
  }, [at, items, sheet, nested, page]);

  const close = useCallback(() => {
    setPos(null);
    setFlyout(null);
    setPage(null);
    onClose();
  }, [onClose]);
  /** an item was chosen: close this menu and every menu above it */
  const done = useCallback(() => {
    close();
    onDone?.();
  }, [close, onDone]);

  useEffect(() => {
    if (!at) return;
    const onDown = (e: PointerEvent) => {
      // Sheets close on a backdrop *click*, so the tap can't fall through to the page below.
      if (sheet || nested) return;
      // Clicks inside any menu of this tree (e.g. an open flyout) keep it open.
      if (e.target instanceof Element && e.target.closest('.menu')) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current;
      if (!el) return;
      const focusInside = el.contains(document.activeElement);
      if (e.key === 'Escape') {
        if (nested && !focusInside) return;
        e.stopPropagation();
        if (nested) close();
        else if (page !== null) setPage(null);
        else close();
        return;
      }
      if (nested && e.key === 'ArrowLeft' && focusInside) {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      // Only the menu that has focus (or the root, when nothing does) moves the focus.
      if (!focusInside && (nested || document.activeElement?.closest('.menu'))) return;
      e.preventDefault();
      const buttons = [...el.querySelectorAll<HTMLElement>(':scope > .menu-item:not(:disabled), :scope > .menu-body > .menu-item:not(:disabled)')];
      const i = buttons.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
      buttons[next]?.focus();
    };
    const onScroll = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('.menu')) return;
      close();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    // A sheet sits still while the page scrolls or the browser chrome resizes the viewport.
    if (!sheet && !nested) {
      window.addEventListener('scroll', onScroll, true);
      window.addEventListener('resize', close);
    }
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [at, close, sheet, nested, page]);

  // Focus the first item for keyboard users (not on touch sheets: it would flash a focus ring).
  useEffect(() => {
    if (pos && !sheet && !nested) ref.current?.querySelector<HTMLElement>('.menu-item:not(:disabled)')?.focus({ preventScroll: true });
  }, [pos, sheet, nested]);

  useEffect(
    () => () => {
      if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    },
    [],
  );

  const drag = useSwipe({ follow: 'down', target: () => ref.current, onDown: close, threshold: 50 });

  if (!at) return null;

  const openFlyout = (index: number, el: HTMLElement, focus = false) => {
    const r = el.getBoundingClientRect();
    setFlyout({ index, at: { x: r.right + 4, y: r.top - 6, flipX: r.left - 4 } });
    if (focus) {
      window.setTimeout(() => document.querySelector<HTMLElement>('.menu[data-nested="true"] .menu-item:not(:disabled)')?.focus({ preventScroll: true }), 30);
    }
  };
  const hover = (index: number | null, el?: HTMLElement) => {
    if (sheet) return;
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      if (index === null || !el) setFlyout(null);
      else openFlyout(index, el);
    }, index === null ? 120 : HOVER_OPEN_MS);
  };

  const shown: MenuEntry[] =
    sheet && page !== null && items[page] && 'submenu' in items[page] && items[page].submenu
      ? [{ label: 'Back', icon: <ChevronLeft size={18} />, keepOpen: true, onSelect: () => setPage(null) }, { kind: 'sep' }, ...items[page].submenu]
      : items;

  const body = (
    <div
      ref={ref}
      className={`${sheet ? 'menu sheet' : 'menu'}${page !== null ? ' paged' : ''}`}
      data-nested={nested}
      role="menu"
      aria-label={label}
      style={sheet ? undefined : pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {sheet && (
        <div className="sheet-grab" {...drag.handlers}>
          <span />
        </div>
      )}
      {page === null && header}
      <div className="menu-body" key={page ?? 'main'}>
        {shown.map((it, i) => {
          if (it.kind === 'sep') return <div key={`s${i}`} className="menu-sep" role="separator" />;
          if (it.kind === 'label') return <div key={`l${i}`} className="menu-label">{it.label}</div>;
          if (it.kind === 'custom') return <div key={`c${i}`}>{it.node}</div>;
          const hasSub = Boolean(it.submenu);
          const content = (
            <>
              {it.icon}
              <span className="truncate">{it.label}</span>
              {hasSub ? <span className="end"><ChevronRight size={16} /></span> : it.end && <span className="end">{it.end}</span>}
            </>
          );
          if (it.href) {
            return (
              <Link key={i} href={it.href} className={`menu-item${it.danger ? ' danger' : ''}`} role="menuitem" onClick={done} onPointerEnter={() => hover(null)}>
                {content}
              </Link>
            );
          }
          const isMain = shown === items;
          return (
            <button
              key={i}
              type="button"
              role="menuitem"
              aria-haspopup={hasSub || undefined}
              aria-expanded={hasSub ? flyout?.index === i : undefined}
              data-active={hasSub && flyout?.index === i}
              className={`menu-item${it.danger ? ' danger' : ''}`}
              disabled={it.disabled}
              onPointerEnter={(e) => (hasSub && isMain ? hover(i, e.currentTarget) : hover(null))}
              onKeyDown={(e) => {
                if (hasSub && e.key === 'ArrowRight') {
                  e.preventDefault();
                  openFlyout(i, e.currentTarget, true);
                }
              }}
              onClick={(e) => {
                if (hasSub) {
                  if (sheet) setPage(i);
                  else openFlyout(i, e.currentTarget, e.detail === 0);
                  return;
                }
                it.onSelect?.();
                if (!it.keepOpen) done();
              }}
            >
              {content}
            </button>
          );
        })}
      </div>
    </div>
  );

  const flyoutEntry = flyout && items[flyout.index];
  const sub =
    flyout && flyoutEntry && 'submenu' in flyoutEntry && flyoutEntry.submenu ? (
      <Menu nested at={flyout.at} items={flyoutEntry.submenu} label={flyoutEntry.label} onClose={() => setFlyout(null)} onDone={done} />
    ) : null;

  return (
    <>
      {createPortal(
        sheet ? (
          <>
            <div className="menu-backdrop" aria-hidden="true" onClick={close} />
            {body}
          </>
        ) : (
          body
        ),
        document.body,
      )}
      {sub}
    </>
  );
}
