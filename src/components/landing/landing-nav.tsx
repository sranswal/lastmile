import Link from "next/link";
import { Menu } from "lucide-react";
import { BrandMark } from "@/components/brand/brand-mark";
import { ExploreDemoButton } from "./explore-demo";

export const REPO_URL = "https://github.com/sranswal/lastmile";
export const DOCS_URL = `${REPO_URL}/tree/main/docs`;
export const docUrl = (file: string) => `${REPO_URL}/blob/main/docs/${file}`;

const LINKS = [
  { href: "#problem", label: "Problem" },
  { href: "#approach", label: "Approach" },
  { href: "#capabilities", label: "Capabilities" },
  { href: "#demo", label: "Demo" },
];

/** Public site navigation. Without JavaScript the mobile menu is a native disclosure. */
export function LandingNav() {
  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-forest-900/95 text-white backdrop-blur supports-[backdrop-filter]:bg-forest-900/85">
      <nav
        aria-label="Site"
        className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3 md:px-8"
      >
        <Link href="/" className="flex items-center gap-2 font-display text-lg font-extrabold">
          <BrandMark variant="dark" size={30} />
          <span>
            LAST<span className="text-mint-500">MILE</span>
          </span>
        </Link>
        <ul className="hidden items-center gap-7 text-sm text-forest-100 lg:flex">
          {LINKS.map((l) => (
            <li key={l.href}>
              <a href={l.href} className="transition-colors hover:text-white">
                {l.label}
              </a>
            </li>
          ))}
          <li>
            <a href={DOCS_URL} className="transition-colors hover:text-white">
              Docs
            </a>
          </li>
        </ul>
        <div className="flex items-center gap-2">
          <Link
            href="/sign-in"
            className="rounded-control px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10"
          >
            Sign in
          </Link>
          <ExploreDemoButton label="Explore demo" className="hidden sm:inline-flex" />
          <details className="relative lg:hidden">
            <summary
              className="flex cursor-pointer list-none items-center rounded-control p-2 hover:bg-white/10 [&::-webkit-details-marker]:hidden"
              aria-label="Menu"
            >
              <Menu aria-hidden className="size-5" />
            </summary>
            <div className="absolute right-0 mt-2 w-56 rounded-panel border border-white/10 bg-forest-900 p-2 shadow-xl">
              <ul className="text-sm">
                {LINKS.map((l) => (
                  <li key={l.href}>
                    <a href={l.href} className="block rounded-control px-3 py-2 hover:bg-white/10">
                      {l.label}
                    </a>
                  </li>
                ))}
                <li>
                  <a href={DOCS_URL} className="block rounded-control px-3 py-2 hover:bg-white/10">
                    Documentation
                  </a>
                </li>
              </ul>
              <ExploreDemoButton
                label="Explore demo"
                className="mt-2 w-full sm:hidden [&>button]:w-full [&>button]:justify-center"
              />
            </div>
          </details>
        </div>
      </nav>
    </header>
  );
}
