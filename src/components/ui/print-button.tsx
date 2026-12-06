"use client";

import { Printer } from "lucide-react";

export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="no-print inline-flex items-center gap-1.5 rounded-control border border-line bg-white px-3 py-1.5 text-sm font-semibold text-forest-900 hover:bg-forest-100"
    >
      <Printer aria-hidden className="size-4" />
      {label}
    </button>
  );
}
