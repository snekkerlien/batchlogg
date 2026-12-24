"use client";

import { useMemo } from "react";
import { createPortal } from "react-dom";

const COLORS = ["#4ade80", "#facc15", "#fb923c", "#38bdf8", "#f472b6", "#a3e635"];

export function Confetti({ burstId, pieces = 60 }: { burstId: number; pieces?: number }) {
  const items = useMemo(
    () => Array.from({ length: pieces }, (_, index) => ({
      key: `${burstId}-${index}`,
      left: Math.random() * 100,
      color: COLORS[index % COLORS.length],
      delay: Math.random() * 0.6,
      duration: 1.8 + Math.random() * 1.6,
      drift: (Math.random() - 0.5) * 240,
      spin: 360 + Math.random() * 720,
    })),
    [burstId, pieces]
  );
  // The page card is blurred, which makes "fixed" children fill the card instead of the screen.
  return createPortal(
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[80] overflow-hidden">
      {items.map((item) => (
        <span
          key={item.key}
          className="brew-day-confetti-piece"
          style={{
            left: `${item.left}%`,
            background: item.color,
            ["--confetti-delay" as string]: `${item.delay}s`,
            ["--confetti-duration" as string]: `${item.duration}s`,
            ["--confetti-drift" as string]: `${item.drift}px`,
            ["--confetti-spin" as string]: `${item.spin}deg`,
          }}
        />
      ))}
    </div>,
    document.body
  );
}

export type Toast = { id: string; icon: string; text: string };

export function ToastStack({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: string) => void }) {
  return createPortal(
    <div className="pointer-events-none fixed bottom-28 right-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2 lg:bottom-4" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <button
          key={toast.id}
          type="button"
          onClick={() => onDismiss(toast.id)}
          className="brew-day-toast pointer-events-auto flex items-center gap-3 rounded-xl border border-white/15 bg-zinc-900/95 px-4 py-3 text-left text-sm text-white shadow-2xl shadow-black/60 backdrop-blur"
        >
          <span aria-hidden="true" className="text-xl">{toast.icon}</span>
          <span className="flex-1">{toast.text}</span>
        </button>
      ))}
    </div>,
    document.body
  );
}
