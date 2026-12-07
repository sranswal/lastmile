"use client";
import { BrandMark } from "@/components/brand/brand-mark";
import { Menu, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { NavLinks } from "./nav-links";
import { NAV_ITEMS } from "./nav-config";

/**
 * Compact navigation for small screens: a top bar with a menu button that opens the full
 * navigation in a modal dialog. The native dialog traps focus, closes on Escape, and makes the
 * page behind it inert; focus returns to the menu button when it closes.
 */
export function MobileNav({
  account,
  guest = false,
}: {
  account: React.ReactNode;
  guest?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const current =
    NAV_ITEMS.find((i) => (i.href === "/" ? pathname === "/" : pathname.startsWith(i.href)))
      ?.module ?? "";

  // Close after navigating to a destination.
  useEffect(() => {
    if (dialog.current?.open) dialog.current.close();
  }, [pathname]);

  return (
    <div className="no-print sticky top-0 z-30 flex items-center justify-between gap-3 bg-forest-900 px-4 py-2.5 text-white md:hidden">
      <span className="flex items-center gap-2 font-display text-lg font-extrabold tracking-wide">
        <BrandMark variant="dark" size={24} />
        LAST<span className="-ml-2 text-mint-500">MILE</span>
        {current ? (
          <span className="ml-2 text-sm font-semibold text-forest-100">{current}</span>
        ) : null}
      </span>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-controls="mobile-nav"
        onClick={() => dialog.current?.showModal()}
        className="flex items-center gap-1.5 rounded-control border border-forest-700 px-3 py-1.5 text-sm font-semibold"
      >
        <Menu aria-hidden className="size-4" />
        Menu
      </button>
      <dialog
        id="mobile-nav"
        ref={dialog}
        aria-label="Navigation"
        onClose={() => button.current?.focus()}
        onClick={(e) => {
          // A click on the backdrop (the dialog element itself) closes it.
          if (e.target === dialog.current) dialog.current?.close();
        }}
        className="m-0 h-dvh max-h-dvh w-[min(20rem,88vw)] max-w-none bg-forest-900 p-0 text-white backdrop:bg-black/50"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between px-4 py-3">
            <span className="flex items-center gap-2 font-display text-lg font-extrabold tracking-wide">
              <BrandMark variant="dark" size={24} />
              <span>
                LAST<span className="text-mint-500">MILE</span>
              </span>
            </span>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="flex items-center gap-1 rounded-control border border-forest-700 px-2.5 py-1 text-sm"
            >
              <X aria-hidden className="size-4" />
              Close
            </button>
          </div>
          <nav
            aria-label="Primary"
            className="flex-1 overflow-y-auto px-2 pb-3"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("a")) dialog.current?.close();
            }}
          >
            <NavLinks compact guest={guest} />
          </nav>
          {account}
        </div>
      </dialog>
    </div>
  );
}
