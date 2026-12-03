'use client';

import { create } from 'zustand';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

type ToastKind = 'info' | 'success' | 'error';
interface ToastAction {
  label: string;
  onClick: () => void;
}
interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
  action?: ToastAction;
}

interface ToastState {
  toasts: Toast[];
  push: (message: string, kind?: ToastKind, action?: ToastAction) => void;
  dismiss: (id: number) => void;
}

let counter = 0;

const useToastStore = create<ToastState>()((set, get) => ({
  toasts: [],
  push: (message, kind = 'info', action) => {
    const id = ++counter;
    // Collapse identical consecutive toasts.
    const rest = get().toasts.filter((t) => t.message !== message);
    set({ toasts: [...rest.slice(-2), { id, message, kind, action }] });
    setTimeout(() => get().dismiss(id), action ? 6000 : 3200);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

/** Show a transient notification. Callable from anywhere (components or plain modules). */
export const toast = (message: string, kind?: ToastKind, action?: ToastAction) => useToastStore.getState().push(message, kind, action);

const ICON = { info: Info, success: CheckCircle2, error: AlertCircle };

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  return (
    <div className="toaster" role="status" aria-live="polite">
      {toasts.map((t) => {
        const Icon = ICON[t.kind];
        return (
          <div key={t.id} className="toast" data-kind={t.kind} onClick={() => !t.action && dismiss(t.id)}>
            <Icon size={18} />
            <span>{t.message}</span>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action!.onClick();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
