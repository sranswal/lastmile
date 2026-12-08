import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Starts a read-only guest session (POST /api/guest, same-origin checked and rate limited on the
 * server). There is no shared account: the session is a signed cookie for the in-memory synthetic
 * network.
 */
export function ExploreDemoButton({
  label = "Explore the demo",
  tone = "mint",
  className,
}: {
  label?: string;
  tone?: "mint" | "forest";
  className?: string;
}) {
  return (
    <form action="/api/guest" method="post" className={cn("inline-flex", className)}>
      <button
        type="submit"
        className={cn(
          "group inline-flex items-center gap-2 rounded-control px-5 py-2.5 text-sm font-semibold transition-colors",
          tone === "mint"
            ? "bg-mint-500 text-forest-900 hover:bg-mint-400"
            : "bg-forest-900 text-white hover:bg-forest-800",
        )}
      >
        {label}
        <ArrowRight
          aria-hidden
          className="size-4 transition-transform motion-safe:group-hover:translate-x-0.5"
        />
      </button>
    </form>
  );
}
