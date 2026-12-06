import { AdminTabs } from "@/components/admin/admin-tabs";
import { requireActor } from "@/server/auth/session";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  return (
    <>
      <header className="mb-3">
        <h1 className="font-display text-2xl font-bold text-forest-900">Admin</h1>
        <p className="text-sm text-slate-600">
          Network setup, master data, and inventory records for the{" "}
          {actor.workspace === "exploration" ? "simulated exploration" : "operational"} workspace
        </p>
      </header>
      <AdminTabs />
      {children}
    </>
  );
}
