'use client';

import { useRef, type PointerEvent as ReactPointerEvent } from 'react';

interface SwipeOptions {
  onLeft?: () => void;
  onRight?: () => void;
  onUp?: () => void;
  /** called with `true` when the drag passed the threshold */
  onDown?: () => void;
  /** element moved with the finger (defaults to the element the handlers are on) */
  target?: () => HTMLElement | null;
  /** which drags move the target: x, y (down only) or none */
  follow?: 'x' | 'down' | 'none';
  threshold?: number;
  /** also react to mouse drags (default: touch and pen only) */
  mouse?: boolean;
}

/**
 * Touch swipe gestures with an axis lock and an optional "follow the finger" transform.
 * No re-renders while dragging: the transform is written straight to the element.
 */
export function useSwipe({ onLeft, onRight, onUp, onDown, target, follow = 'none', threshold = 60, mouse = false }: SwipeOptions) {
  const start = useRef<{ x: number; y: number; t: number; id: number; el: HTMLElement | null } | null>(null);
  const axis = useRef<'x' | 'y' | null>(null);
  const moved = useRef(false);

  const reset = (el: HTMLElement | null) => {
    if (!el) return;
    el.style.transition = 'transform 0.32s cubic-bezier(0.2, 0.8, 0.2, 1)';
    el.style.transform = '';
    window.setTimeout(() => {
      el.style.transition = '';
    }, 340);
  };

  const handlers = {
    onPointerDown(e: ReactPointerEvent<HTMLElement>) {
      moved.current = false;
      if (!mouse && e.pointerType === 'mouse') return;
      if ((e.target as HTMLElement).closest('input, [data-no-swipe]')) return;
      start.current = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, el: target?.() ?? e.currentTarget };
      axis.current = null;
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>) {
      const s = start.current;
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (!axis.current) {
        if (Math.hypot(dx, dy) < 10) return;
        axis.current = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* pointer already gone */
        }
      }
      if (!s.el) return;
      if (follow === 'x' && axis.current === 'x') {
        s.el.style.transition = 'none';
        s.el.style.transform = `translateX(${dx * 0.85}px) rotate(${dx * 0.02}deg)`;
      } else if (follow === 'down' && axis.current === 'y' && dy > 0) {
        s.el.style.transition = 'none';
        s.el.style.transform = `translateY(${dy}px)`;
      }
    },
    onPointerUp(e: ReactPointerEvent<HTMLElement>) {
      const s = start.current;
      start.current = null;
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      const fast = performance.now() - s.t < 260;
      const need = fast ? threshold * 0.5 : threshold;
      const el = s.el;
      moved.current = axis.current !== null;
      if (axis.current === 'x' && Math.abs(dx) > need) {
        reset(el);
        if (dx < 0) onLeft?.();
        else onRight?.();
      } else if (axis.current === 'y' && dy > need * 1.6 && onDown) {
        onDown();
      } else if (axis.current === 'y' && dy < -need && onUp) {
        reset(el);
        onUp();
      } else {
        reset(el);
      }
      axis.current = null;
    },
    onPointerCancel(e: ReactPointerEvent<HTMLElement>) {
      const el = start.current?.el ?? e.currentTarget;
      start.current = null;
      axis.current = null;
      reset(el);
    },
  };
  /** true right after a drag (use it to swallow the click that ends a swipe) */
  const wasDrag = () => moved.current;
  return { handlers, wasDrag };
}
