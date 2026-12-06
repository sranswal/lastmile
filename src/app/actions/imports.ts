"use server";

import { redirect } from "next/navigation";
import { todayUtc } from "@/lib/dates";
import { ForbiddenError } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { InventoryError } from "@/server/inventory/errors";
import { isImportKind } from "@/server/imports/contracts";
import { applyImport, ImportError, previewImport } from "@/server/imports/service";

export async function uploadImportAction(form: FormData): Promise<void> {
  const actor = await requireMember();
  const kind = form.get("kind");
  const file = form.get("file");
  if (!isImportKind(kind) || !(file instanceof File))
    redirect(
      "/data?error=" + encodeURIComponent("Choose an import type and a CSV file.") + "#import",
    );
  let id: string;
  try {
    id = await previewImport(getPool(), actor, {
      kind,
      fileName: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      asOf: todayUtc(),
    });
  } catch (e) {
    redirect(
      "/data?error=" +
        encodeURIComponent(
          e instanceof ImportError ? e.message : "The file could not be processed.",
        ) +
        "#import",
    );
  }
  redirect(`/data/imports/${id}`);
}

export async function applyImportAction(form: FormData): Promise<void> {
  const actor = await requireMember();
  const id = String(form.get("importId") ?? "");
  let message: string;
  try {
    const r = await applyImport(getPool(), actor, id);
    message = `Applied ${r.applied} change(s); ${r.unchanged} row(s) were already up to date.`;
  } catch (e) {
    message =
      e instanceof ImportError || e instanceof InventoryError
        ? e.message
        : e instanceof ForbiddenError
          ? "You are not permitted to apply this import."
          : "The import could not be applied. Nothing was changed.";
  }
  redirect(`/data/imports/${id}?message=${encodeURIComponent(message)}`);
}
