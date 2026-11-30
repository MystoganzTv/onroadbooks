"use server";

import { revalidatePath } from "next/cache";

import { requireWritableSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";
import { profitSplitSchema, settingsSchema, truckSchema } from "@/lib/schemas";
import { fieldErrorsFrom, type ActionResult } from "./types";

function revalidateAll() {
  revalidatePath("/", "layout");
}

export async function updateSettingsAction(values: unknown): Promise<ActionResult> {
  const parsed = settingsSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error.issues) };
  }

  try {
    const repository = getRepository(
      (await requireWritableSession("manage_owner_finances")).businessId,
    );
    await repository.updateBusiness({
      name: parsed.data.businessName,
      currency: parsed.data.currency.toUpperCase(),
    });
    await repository.updateSettings({
      taxReservePct: parsed.data.taxReservePct,
      maintenanceReservePct: parsed.data.maintenanceReservePct,
      categoryBehavior: parsed.data.categoryBehavior,
      fleetOverheadAllocation: parsed.data.fleetOverheadAllocation,
      ratingGreatPerMile: parsed.data.ratingGreatPerMile,
      ratingGoodPerMile: parsed.data.ratingGoodPerMile,
      ratingMarginalPerMile: parsed.data.ratingMarginalPerMile,
      deadheadWarnPct: parsed.data.deadheadWarnPct,
      maintenanceWarnMiles: parsed.data.maintenanceWarnMiles,
      maintenanceWarnDays: parsed.data.maintenanceWarnDays,
    });
    revalidateAll();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save settings." };
  }
}

/**
 * Saves the profit-split shares. Only that column changes: every other
 * setting is passed back as stored, the same way the IFTA rates are saved.
 */
export async function updateProfitSplitAction(values: unknown): Promise<ActionResult> {
  const parsed = profitSplitSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error.issues) };
  }

  try {
    const repository = getRepository(
      (await requireWritableSession("manage_owner_finances")).businessId,
    );
    const { settings } = await repository.getDataset();
    await repository.updateSettings({ ...settings, profitSplit: parsed.data.lines });
    revalidateAll();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save the profit split." };
  }
}

export async function updateTruckAction(values: unknown): Promise<ActionResult> {
  const parsed = truckSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error.issues) };
  }

  try {
    await getRepository((await requireWritableSession("manage_fleet")).businessId).updateTruck(parsed.data);
    revalidateAll();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save the truck." };
  }
}
