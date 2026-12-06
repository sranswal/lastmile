import Link from "next/link";

/*
 * Search, filter, and pagination for long server-rendered lists. Filters live in the URL, so a
 * filtered view can be bookmarked or shared and works without client-side JavaScript.
 */

export function paginate<T>(
  items: T[],
  pageParam: string | undefined,
  size: number,
): { items: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const requested = Number.parseInt(pageParam ?? "1", 10);
  const page = Number.isFinite(requested) ? Math.min(Math.max(1, requested), pages) : 1;
  return { items: items.slice((page - 1) * size, page * size), page, pages };
}

type SelectSpec = {
  name: string;
  label: string;
  value?: string;
  options: { value: string; label: string }[];
};

export function ListControls({
  action,
  q,
  placeholder,
  selects = [],
  shown,
  total,
  hidden = {},
}: {
  action: string;
  q?: string;
  placeholder: string;
  selects?: SelectSpec[];
  shown: number;
  total: number;
  hidden?: Record<string, string | undefined>;
}) {
  const filtered = Boolean(q) || selects.some((s) => s.value);
  return (
    <form
      action={action}
      role="search"
      aria-label="Filter the list"
      className="mb-3 flex flex-wrap items-end gap-2 rounded-panel border border-line bg-surface p-3 text-sm"
    >
      {Object.entries(hidden).map(([k, v]) =>
        v ? <input key={k} type="hidden" name={k} value={v} /> : null,
      )}
      <label className="flex min-w-48 flex-1 flex-col gap-1">
        <span className="text-xs font-semibold text-slate-600">Search</span>
        <input
          type="search"
          name="q"
          defaultValue={q ?? ""}
          placeholder={placeholder}
          className="rounded-control border border-line bg-white px-2 py-1.5"
        />
      </label>
      {selects.map((s) => (
        <label key={s.name} className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-600">{s.label}</span>
          <select
            name={s.name}
            defaultValue={s.value ?? ""}
            className="rounded-control border border-line bg-white px-2 py-1.5"
          >
            {s.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      <button
        type="submit"
        className="rounded-control bg-forest-900 px-3 py-1.5 font-semibold text-white hover:bg-forest-800"
      >
        Apply
      </button>
      {filtered ? (
        <Link href={action} className="px-1 py-1.5 text-forest-800 underline">
          Clear
        </Link>
      ) : null}
      <p className="ml-auto self-center text-xs text-slate-600" aria-live="polite">
        {filtered ? `${shown} of ${total} shown` : `${total} in total`}
      </p>
    </form>
  );
}

export function Pager({
  action,
  params,
  page,
  pages,
}: {
  action: string;
  params: Record<string, string | undefined>;
  page: number;
  pages: number;
}) {
  if (pages <= 1) return null;
  const href = (p: number) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) u.set(k, v);
    if (p > 1) u.set("page", String(p));
    const s = u.toString();
    return s ? `${action}?${s}` : action;
  };
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center gap-1 text-sm">
      {page > 1 ? (
        <Link
          className="rounded-control border border-line bg-surface px-3 py-1.5"
          href={href(page - 1)}
        >
          Previous
        </Link>
      ) : null}
      {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
        <Link
          key={p}
          href={href(p)}
          aria-current={p === page ? "page" : undefined}
          className={
            p === page
              ? "rounded-control bg-forest-900 px-3 py-1.5 font-semibold text-white"
              : "rounded-control border border-line bg-surface px-3 py-1.5"
          }
        >
          <span className="sr-only">Page </span>
          {p}
        </Link>
      ))}
      {page < pages ? (
        <Link
          className="rounded-control border border-line bg-surface px-3 py-1.5"
          href={href(page + 1)}
        >
          Next
        </Link>
      ) : null}
    </nav>
  );
}
