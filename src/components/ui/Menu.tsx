'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';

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
      /** keep the menu open after selecting (e.g. to show a sub-view) */
      keepOpen?: boolean;
    }
  | { kind: 'sep' }
  | { kind: 'label'; label: string }
  | { kind: 'custom'; node: ReactNode };

export interface MenuPoint {
  x: number;
  y: number;
  /** align the menu's right edge to x (for buttons at the end of a row) */
  alignRight?: boolean;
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
}

export function Menu({ at, onClose, items, header, label = 'Menu' }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // Position inside the viewport (flip up / shift left when needed).
  useLayoutEffect(() => {
    if (!at || !ref.current) return;
    const el = ref.current;
    const { width, height } = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = at.alignRight ? at.x - width : at.x;
    let top = at.y;
    if (left + width > vw - 8) left = vw - width - 8;
    if (left < 8) left = 8;
    if (top + height > vh - 8) top = Math.max(8, at.y - height - 12);
    setPos({ left, top });
  }, [at, items]);

  const close = useCallback(() => {
    setPos(null);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!at) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const buttons = [...(ref.current?.querySelectorAll<HTMLElement>('.menu-item:not(:disabled)') ?? [])];
      const i = buttons.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
      buttons[next]?.focus();
    };
    const onScroll = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      close();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [at, close]);

  // Focus the first item for keyboard users.
  useEffect(() => {
    if (pos) ref.current?.querySelector<HTMLElement>('.menu-item:not(:disabled)')?.focus({ preventScroll: true });
  }, [pos]);

  if (!at) return null;
  return createPortal(
    <div
      ref={ref}
      className="menu"
      role="menu"
      aria-label={label}
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {header}
      {items.map((it, i) => {
        if (it.kind === 'sep') return <div key={`s${i}`} className="menu-sep" role="separator" />;
        if (it.kind === 'label') return <div key={`l${i}`} className="menu-label">{it.label}</div>;
        if (it.kind === 'custom') return <div key={`c${i}`}>{it.node}</div>;
        const content = (
          <>
            {it.icon}
            <span className="truncate">{it.label}</span>
            {it.end && <span className="end">{it.end}</span>}
          </>
        );
        if (it.href) {
          return (
            <Link key={i} href={it.href} className={`menu-item${it.danger ? ' danger' : ''}`} role="menuitem" onClick={close}>
              {content}
            </Link>
          );
        }
        return (
          <button
            key={i}
            type="button"
            role="menuitem"
            className={`menu-item${it.danger ? ' danger' : ''}`}
            disabled={it.disabled}
            onClick={() => {
              it.onSelect?.();
              if (!it.keepOpen) close();
            }}
          >
            {content}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
