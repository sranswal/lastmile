import { cn } from "@/lib/cn";

/* Labelled form controls for administration forms. Every control has a visible label. */

const control = "rounded-control border border-line bg-white px-2 py-1.5 text-sm";

export function Field({
  label,
  name,
  hint,
  className,
  scope = "f",
  ...input
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "id"> & {
  label: string;
  name: string;
  hint?: string;
  /** Distinguishes ids when the same form appears several times on a page. */
  scope?: string;
}) {
  const id = `${scope}-${name}`.replace(/\W+/g, "-");
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={id} className="text-xs font-semibold text-slate-600">
        {label}
        {input.required ? null : <span className="font-normal"> (optional)</span>}
      </label>
      <input id={id} name={name} className={control} {...input} />
      {hint ? <span className="text-xs text-slate-600">{hint}</span> : null}
    </div>
  );
}

export function Select({
  label,
  name,
  options,
  className,
  scope = "f",
  ...select
}: Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "id"> & {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  scope?: string;
}) {
  const id = `${scope}-${name}`.replace(/\W+/g, "-");
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={id} className="text-xs font-semibold text-slate-600">
        {label}
      </label>
      <select id={id} name={name} className={control} {...select}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Check({
  label,
  name,
  defaultChecked,
}: {
  label: string;
  name: string;
  defaultChecked?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-4" />
      {label}
    </label>
  );
}

/** A grid of fields that wraps on small screens. */
export function FieldRow({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>;
}

export function Panel({
  title,
  id,
  description,
  children,
  className,
}: {
  title: string;
  id: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn("mb-6 rounded-panel border border-line bg-surface p-4", className)}
    >
      <h2 id={id} className="font-display text-base font-semibold text-forest-900">
        {title}
      </h2>
      {description ? <p className="mt-0.5 mb-3 text-sm text-slate-600">{description}</p> : null}
      <div className={description ? "" : "mt-3"}>{children}</div>
    </section>
  );
}
