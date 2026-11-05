"use server";

import { revalidatePath } from "next/cache";

import { requireWritableSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";
import { rememberBrokerContact } from "@/lib/remember-broker-contact";
import { isKnownRegion, unknownRegionMessage } from "@/lib/locations";
import { loadSchema, type LoadFormValues } from "@/lib/schemas";
import { fieldErrorsFrom, type ActionResult } from "./types";

function revalidateAll() {
  revalidatePath("/dashboard");
  revalidatePath("/dispatchers");
  revalidatePath("/loads");
  revalidatePath("/reports");
  revalidatePath("/truck");
}

// City is free text. Only the state code is checked, because IFTA splits
// miles by state and a made-up code would land in no jurisdiction.
async function loadLocationErrors(load: LoadFormValues): Promise<Record<string, string>> {
  const [originOk, destinationOk] = await Promise.all([
    isKnownRegion(load.originState),
    isKnownRegion(load.destinationState),
  ]);
  const errors: Record<string, string> = {};
  if (!originOk) errors.originState = unknownRegionMessage(load.originState);
  if (!destinationOk) errors.destinationState = unknownRegionMessage(load.destinationState);
  return errors;
}

export async function createLoadAction(values: unknown): Promise<ActionResult> {
  const parsed = loadSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error.issues) };
  }

  try {
    const session = await requireWritableSession("manage_loads");
    const locationErrors = await loadLocationErrors(parsed.data);
    if (Object.keys(locationErrors).length > 0) {
      return {
        ok: false,
        error: "Check the state code.",
        fieldErrors: locationErrors,
      };
    }
    const repository = getRepository(session.businessId);
    const load = await repository.createLoad(parsed.data);
    await rememberBrokerContact(repository, parsed.data);
    revalidateAll();
    return { ok: true, id: load.id };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save the load." };
  }
}

export async function updateLoadAction(id: string, values: unknown): Promise<ActionResult> {
  const parsed = loadSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error.issues) };
  }

  try {
    const session = await requireWritableSession("manage_loads");
    const locationErrors = await loadLocationErrors(parsed.data);
    if (Object.keys(locationErrors).length > 0) {
      return {
        ok: false,
        error: "Check the state code.",
        fieldErrors: locationErrors,
      };
    }
    const repository = getRepository(session.businessId);
    await repository.updateLoad(id, parsed.data);
    await rememberBrokerContact(repository, parsed.data);
    revalidateAll();
    revalidatePath(`/loads/${id}`);
    return { ok: true, id };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not update the load." };
  }
}

export async function deleteLoadAction(id: string): Promise<ActionResult> {
  try {
    await getRepository((await requireWritableSession("manage_loads")).businessId).deleteLoad(id);
    revalidateAll();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not delete the load." };
  }
}

/**
 * Marks one load paid by the factoring company (on the browser's local day, so
 * the server timezone cannot shift it) or not yet. Records the fact only: the
 * load's revenue and factoring fee are already on the books.
 */
export async function setFactoringPaidAction(loadId: string, paidDate: string | null): Promise<ActionResult> {
  if (typeof loadId !== "string" || !loadId) return { ok: false, error: "Could not update the load." };
  if (paidDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(paidDate)) return { ok: false, error: "Could not update the load." };
  try {
    const session = await requireWritableSession("manage_loads");
    await getRepository(session.businessId).setLoadFactoringPaid(loadId, paidDate);
    revalidatePath("/loads");
    revalidatePath(`/loads/${loadId}`);
    return { ok: true, id: loadId };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not update the load." };
  }
}
