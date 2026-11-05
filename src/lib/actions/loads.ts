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
