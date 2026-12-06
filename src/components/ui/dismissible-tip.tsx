"use client";
import { X } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Contextual guidance a user can dismiss. The choice is remembered in this browser only. The tip
 * renders the same on server and client, and is hidden after mount if it was dismissed before.
 */
export function DismissibleTip({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  const storageKey = `lastmile.tip.${id}`;
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try {
      // Reading browser storage is a sync with an external system, so it belongs in an effect.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (window.localStorage.getItem(storageKey) === "dismissed") setHidden(true);
    } catch {
      /* storage unavailable: keep the tip visible */
    }
  }, [storageKey]);
  if (hidden) return null;
  return (
    <aside
      aria-label={title}
      className="mb-6 rounded-panel border border-info/40 bg-info-bg p-4 text-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-forest-900">{title}</h2>
          <div className="mt-1 space-y-1 text-slate-700">{children}</div>
        </div>
        <button
          type="button"
          onClick={() => {
            setHidden(true);
            try {
              window.localStorage.setItem(storageKey, "dismissed");
            } catch {
              /* ignore */
            }
          }}
          className="flex shrink-0 items-center gap-1 rounded-control border border-line bg-white px-2 py-1 text-xs"
        >
          <X aria-hidden className="size-3.5" />
          Dismiss
        </button>
      </div>
    </aside>
  );
}
