"use client";

import { LOAD_SOURCE_KINDS, type LoadSourceKind } from "@/lib/types";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { localizedClientError } from "@/lib/i18n/errors";
import { ViewModeToggle } from "@/components/shared/view-mode";
import { useViewMode } from "@/components/shell/view-mode-provider";
import { FormSection } from "@/components/shared/form-section";
import { useLanguage } from "@/components/shell/language-provider";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/shared/field";
import { fieldErrors, focusFirstError, validationMessage } from "@/lib/form";
import {
  DocumentUploader,
  uploadPending,
  type PendingUpload,
} from "@/components/documents/document-uploader";
import { createLoadAction, updateLoadAction } from "@/lib/actions/loads";
import { div, roundMoney, type RatingThresholds } from "@/lib/calculations";
import { formatMiles, formatMoney, formatPercent, formatRateValue } from "@/lib/formatters";
import { interpolate } from "@/lib/i18n/dictionaries";
import {
  exactPercentOfRate,
  feeFromPercent,
  percentOfRate,
  type FeeDefaults,
  type FeeMode,
} from "@/lib/load-fees";
import { loadSchema } from "@/lib/schemas";
import { todayISO } from "@/lib/periods";
import { orderedTrucks } from "@/lib/fleet";
import { IFTA_JURISDICTIONS } from "@/lib/ifta";
import type { Driver, EquipmentType, Load, LoadCapacity, Truck } from "@/lib/types";
import { toNumber } from "@/lib/utils";
import { chainDrops } from "@/lib/load-details";
import { LocationFields } from "./location-fields";

const FIELD_LABELS: Record<string, string> = {
  broker: "Broker",
  brokerContact: "Broker contact",
  loadNumber: "PO / load number",
  notes: "Notes",
  deliveryDate: "Delivery date",
  endingOdometer: "Ending odometer",
  originCity: "Origin city",
  originState: "Origin state",
  destinationCity: "Destination city",
  destinationState: "Destination state",
  loadedMiles: "Loaded miles",
  deadheadMiles: "Deadhead miles",
  grossRate: "Gross rate",
  fuelCost: "Trip fuel",
  tolls: "Tolls",
  dispatchFee: "Dispatch",
  factoringFee: "Factoring",
  otherExpenses: "Other",
  claimDeduction: "Broker deduction",
  detentionPay: "Detention",
  claimReason: "Deduction reason",
  date: "Pickup date",
  equipmentLengthFt: "Equipment length",
  weightLbs: "Weight",
  commodity: "Commodity",
};

interface FormState {
  truckId: string;
  driverId: string;
  date: string;
  deliveryDate: string;
  originCity: string;
  originState: string;
  destinationCity: string;
  destinationState: string;
  broker: string;
  brokerContact: string;
  sourceKind: LoadSourceKind | "UNSPECIFIED";
  sourceName: string;
  loadNumber: string;
  equipmentType: EquipmentType | "UNSPECIFIED";
  loadCapacity: LoadCapacity | "UNSPECIFIED";
  equipmentLengthFt: string;
  weightLbs: string;
  commodity: string;
  endingOdometer: string;
  loadedMiles: string;
  deadheadMiles: string;
  grossRate: string;
  fuelCost: string;
  tolls: string;
  /** What the owner typed: a percent of the rate or dollars, per the mode. */
  dispatchFee: string;
  dispatchMode: FeeMode;
  factoringFee: string;
  factoringMode: FeeMode;
  otherExpenses: string;
  claimDeduction: string;
  claimReason: string;
  detentionPay: string;
  /** Legs after the first; `loadedMiles` above is the FIRST leg's miles. */
  extraLegs: LegRow[];
  jurisdictionMiles: JurisdictionRow[];
  notes: string;
}

interface LegRow {
  id: string;
  pickupDate: string;
  deliveryDate: string;
  originCity: string;
  originState: string;
  destinationCity: string;
  destinationState: string;
  miles: string;
  /** "DROP": one more delivery of the same freight -- no pickup, starts at the stop before. */
  kind?: "DROP";
}

interface JurisdictionRow {
  id: string;
  jurisdiction: string;
  totalMiles: string;
  nonTaxableMiles: string;
}

function emptyState(defaultDate: string, truckId: string): FormState {
  return {
    truckId,
    driverId: "UNASSIGNED",
    date: defaultDate,
    deliveryDate: "",
    originCity: "",
    originState: "",
    destinationCity: "",
    destinationState: "",
    broker: "",
    brokerContact: "",
    sourceKind: "UNSPECIFIED",
    sourceName: "",
    loadNumber: "",
    equipmentType: "BOX_TRUCK",
    loadCapacity: "FULL",
    equipmentLengthFt: "26",
    weightLbs: "",
    commodity: "",
    endingOdometer: "",
    loadedMiles: "",
    deadheadMiles: "0",
    grossRate: "",
    fuelCost: "",
    tolls: "",
    dispatchFee: "",
    dispatchMode: "pct",
    factoringFee: "",
    factoringMode: "pct",
    otherExpenses: "",
    claimDeduction: "",
    claimReason: "",
    detentionPay: "",
    extraLegs: [],
    jurisdictionMiles: [],
    notes: "",
  };
}

function stateFromLoad(load: Load): FormState {
  return {
    truckId: load.truckId,
    driverId: load.driverId ?? "UNASSIGNED",
    date: load.date,
    deliveryDate: load.deliveryDate ?? "",
    originCity: load.originCity,
    originState: load.originState,
    destinationCity: load.destinationCity,
    destinationState: load.destinationState,
    broker: load.broker ?? "",
    brokerContact: load.brokerContact ?? "",
    sourceKind: load.sourceKind ?? "UNSPECIFIED",
    sourceName: load.sourceName ?? "",
    loadNumber: load.loadNumber ?? "",
    equipmentType: load.equipmentType ?? "UNSPECIFIED",
    loadCapacity: load.loadCapacity ?? "UNSPECIFIED",
    equipmentLengthFt: load.equipmentLengthFt ? String(load.equipmentLengthFt) : "",
    weightLbs: load.weightLbs ? String(load.weightLbs) : "",
    commodity: load.commodity ?? "",
    endingOdometer: load.endingOdometer ? String(load.endingOdometer) : "",
    // The form edits each leg's own miles; the stored total is their sum.
    loadedMiles: String(load.loadedMiles - (load.extraLegs ?? []).reduce((total, leg) => total + leg.miles, 0)),
    deadheadMiles: String(load.deadheadMiles),
    grossRate: String(load.grossRate),
    fuelCost: load.fuelCost ? String(load.fuelCost) : "",
    tolls: load.tolls ? String(load.tolls) : "",
    ...feeState("dispatch", load.dispatchFee, load.grossRate),
    // Factoring is taken on the whole invoice, detention included.
    ...feeState("factoring", load.factoringFee, load.grossRate + (load.detentionPay ?? 0)),
    otherExpenses: load.otherExpenses ? String(load.otherExpenses) : "",
    claimDeduction: load.claimDeduction ? String(load.claimDeduction) : "",
    claimReason: load.claimReason ?? "",
    detentionPay: load.detentionPay ? String(load.detentionPay) : "",
    extraLegs: (load.extraLegs ?? []).map((leg, index) => ({
      id: `leg-${index}`,
      pickupDate: leg.pickupDate,
      deliveryDate: leg.deliveryDate ?? "",
      originCity: leg.originCity,
      originState: leg.originState,
      destinationCity: leg.destinationCity,
      destinationState: leg.destinationState,
      miles: leg.miles ? String(leg.miles) : "",
      kind: leg.kind,
    })),
    jurisdictionMiles: load.jurisdictionMiles.map((row, index) => ({
      id: `${row.jurisdiction}-${index}`,
      jurisdiction: row.jurisdiction,
      totalMiles: String(row.totalMiles),
      nonTaxableMiles: row.nonTaxableMiles ? String(row.nonTaxableMiles) : "",
    })),
    notes: load.notes ?? "",
  };
}

/**
 * Values carried over from somewhere else -- the load calculator handing off
 * a quote it just priced, or a rate confirmation we just read. Only used when
 * adding, never when editing an existing load.
 *
 * A prefill is a starting point, not a saved value: every field lands in the
 * ordinary form, editable, and nothing reaches the ledger until the owner
 * presses save.
 */
export interface LoadPrefill {
  date?: string;
  deliveryDate?: string;
  originCity?: string;
  originState?: string;
  destinationCity?: string;
  destinationState?: string;
  broker?: string;
  brokerContact?: string;
  loadNumber?: string;
  equipmentType?: EquipmentType;
  equipmentLengthFt?: number;
  weightLbs?: number;
  commodity?: string;
  loadedMiles?: number;
  deadheadMiles?: number;
  grossRate?: number;
  fuelCost?: number;
  tolls?: number;
  dispatchFee?: number;
  factoringFee?: number;
  otherExpenses?: number;
}

function applyPrefill(state: FormState, prefill?: LoadPrefill): FormState {
  if (!prefill) return state;
  const put = (value: number | undefined) =>
    value !== undefined && Number.isFinite(value) && value > 0 ? String(roundMoney(value)) : "";
  const whole = (value: number | undefined) =>
    value !== undefined && Number.isFinite(value) && value > 0 ? String(Math.round(value)) : "";

  const grossRate = put(prefill.grossRate) || state.grossRate;
  const given = (value: number | undefined): value is number =>
    value !== undefined && Number.isFinite(value) && value > 0;

  return {
    ...state,
    date: prefill.date || state.date,
    deliveryDate: prefill.deliveryDate ?? state.deliveryDate,
    originCity: prefill.originCity ?? state.originCity,
    originState: prefill.originState ?? state.originState,
    destinationCity: prefill.destinationCity ?? state.destinationCity,
    destinationState: prefill.destinationState ?? state.destinationState,
    broker: prefill.broker ?? state.broker,
    brokerContact: prefill.brokerContact ?? state.brokerContact,
    loadNumber: prefill.loadNumber ?? state.loadNumber,
    equipmentType: prefill.equipmentType ?? state.equipmentType,
    equipmentLengthFt: whole(prefill.equipmentLengthFt) || state.equipmentLengthFt,
    weightLbs: whole(prefill.weightLbs) || state.weightLbs,
    commodity: prefill.commodity ?? state.commodity,
    loadedMiles: prefill.loadedMiles ? String(Math.round(prefill.loadedMiles)) : state.loadedMiles,
    deadheadMiles:
      prefill.deadheadMiles !== undefined
        ? String(Math.round(prefill.deadheadMiles))
        : state.deadheadMiles,
    grossRate,
    fuelCost: put(prefill.fuelCost) || state.fuelCost,
    tolls: put(prefill.tolls) || state.tolls,
    ...(given(prefill.dispatchFee) ? feeState("dispatch", prefill.dispatchFee, toNumber(grossRate)) : {}),
    ...(given(prefill.factoringFee) ? feeState("factoring", prefill.factoringFee, toNumber(grossRate)) : {}),
    otherExpenses: put(prefill.otherExpenses) || state.otherExpenses,
  };
}

/**
 * A stored fee shown the way it was most likely entered: as a percent when a
 * clean percentage of the rate reproduces it to the cent, otherwise dollars.
 */
function feeInput(fee: number, grossRate: number): { value: string; mode: FeeMode } {
  const pct = exactPercentOfRate(fee, grossRate);
  if (pct !== null) return { value: String(pct), mode: "pct" };
  if (fee > 0) return { value: String(roundMoney(fee)), mode: "amount" };
  return { value: "", mode: "pct" };
}

function feeState(kind: "dispatch", fee: number, grossRate: number): Pick<FormState, "dispatchFee" | "dispatchMode">;
function feeState(kind: "factoring", fee: number, grossRate: number): Pick<FormState, "factoringFee" | "factoringMode">;
function feeState(kind: "dispatch" | "factoring", fee: number, grossRate: number) {
  const { value, mode } = feeInput(fee, grossRate);
  return kind === "dispatch"
    ? { dispatchFee: value, dispatchMode: mode }
    : { factoringFee: value, factoringMode: mode };
}

/** A new load starts at the rates the owner used on their latest load. */
function withFeeDefaults(state: FormState, defaults?: FeeDefaults): FormState {
  if (!defaults) return state;
  return {
    ...state,
    dispatchFee: defaults.dispatchPct ? String(defaults.dispatchPct) : state.dispatchFee,
    dispatchMode: defaults.dispatchPct ? "pct" : state.dispatchMode,
    factoringFee: defaults.factoringPct ? String(defaults.factoringPct) : state.factoringFee,
    factoringMode: defaults.factoringPct ? "pct" : state.factoringMode,
  };
}

function feeAmount(input: string, mode: FeeMode, grossRate: number): number {
  return mode === "pct" ? feeFromPercent(grossRate, toNumber(input)) : roundMoney(toNumber(input));
}

function percentLabel(pct: number): string {
  return formatPercent(pct, Number.isInteger(pct) ? 0 : Number.isInteger(pct * 10) ? 1 : 2);
}

interface LoadFormDialogProps {
  load?: Load;
  brokers?: string[];
  dispatcherNames?: string[];
  /** Contacts already booked with, by broker name key (see broker-contacts.ts). */
  brokerContacts?: Record<string, string[]>;
  trucks?: Truck[];
  drivers?: Driver[];
  /** Preselects the unit the page is currently scoped to. */
  defaultTruckId?: string | null;
  defaultDate?: string;
  ratingThresholds?: RatingThresholds;
  /** Dispatch / factoring percentages a NEW load starts with. */
  feeDefaults?: FeeDefaults;
  /** Pass `null` for a form opened from elsewhere, with no button of its own. */
  trigger?: React.ReactNode;
  /** Seed values for a NEW load, e.g. handed over by the load calculator. */
  prefill?: LoadPrefill;
  /** Files staged for a NEW load, e.g. the rate confirmation it was read from. */
  initialAttachments?: PendingUpload[];
  /** Controlled open state, for a flow that hands off from another dialog. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * Add / edit a load. Optimised for speed: date and status are prefilled,
 * every derived number updates as you type, and only six fields are
 * required to save.
 */
export function LoadFormDialog({
  load,
  brokers = [],
  dispatcherNames = [],
  brokerContacts = {},
  trucks = [],
  drivers = [],
  defaultTruckId,
  defaultDate,
  feeDefaults,
  trigger,
  prefill,
  initialAttachments,
  open: openProp,
  onOpenChange,
}: LoadFormDialogProps) {
  const router = useRouter();
  const { locale, dictionary } = useLanguage();
  const { mode } = useViewMode();
  const simple = mode === "simple";
  const copy = dictionary.loads;
  const isEdit = Boolean(load);
  const prefillKey = JSON.stringify(prefill ?? null);
  const feeDefaultsKey = JSON.stringify(feeDefaults ?? null);

  /**
   * Which unit ran the load. A retired truck stays selectable only while an
   * existing load still points at it, so editing history never moves the
   * revenue onto a different unit.
   */
  const truckOptions = React.useMemo(
    () => orderedTrucks(trucks).filter((t) => t.active || t.id === load?.truckId),
    [trucks, load?.truckId],
  );
  // One truck ran it. Asking would be a question with a single answer.
  const showTruck = truckOptions.length > 1;
  const defaultTruck = defaultTruckId ?? truckOptions.find((t) => t.active)?.id ?? "";
  const driverOptions = React.useMemo(
    () => drivers.filter((driver) => driver.active || driver.id === load?.driverId),
    [drivers, load?.driverId],
  );

  const initial = React.useMemo(
    () =>
      load
        ? stateFromLoad(load)
        : applyPrefill(
            withFeeDefaults(
              emptyState(defaultDate ?? todayISO(), defaultTruck),
              (JSON.parse(feeDefaultsKey) as FeeDefaults | null) ?? undefined,
            ),
            prefillKey === "null" ? undefined : (JSON.parse(prefillKey) as LoadPrefill),
          ),
    // Serialised so a freshly built prefill object on every keystroke does not
    // re-seed the form while the dialog is open.
    [load, defaultDate, defaultTruck, prefillKey, feeDefaultsKey],
  );

  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(false);
  const open = openProp ?? uncontrolledOpen;
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (openProp === undefined) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [openProp, onOpenChange],
  );
  // Read through a ref, synced in its own effect declared before the reset
  // below so it is current when that one runs: a caller building this array
  // inline would otherwise re-seed the form on every render while open.
  const initialAttachmentsRef = React.useRef(initialAttachments);
  const [values, setValues] = React.useState<FormState>(initial);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [attachments, setAttachments] = React.useState<PendingUpload[]>([]);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    initialAttachmentsRef.current = initialAttachments;
  }, [initialAttachments]);

  const initialKey = JSON.stringify(initial);
  React.useEffect(() => {
    if (open) {
      setValues(JSON.parse(initialKey) as FormState);
      setErrors({});
      setAttachments(initialAttachmentsRef.current ?? []);
    }
  }, [open, initialKey]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  // A person's name in the Broker field ("Branden Elam") is a contact at a
  // broker. Offer the company instead of filing the person as one, and keep
  // contact names out of the company suggestions.
  const contactBroker = React.useMemo(() => {
    const byKey = new Map(brokers.map((broker) => [broker.trim().toLowerCase(), broker]));
    const owners = new Map<string, string>();
    for (const [brokerKey, contacts] of Object.entries(brokerContacts)) {
      const broker = byKey.get(brokerKey);
      if (!broker) continue;
      for (const contact of contacts) {
        const key = contact.trim().toLowerCase();
        if (key !== brokerKey && !owners.has(key)) owners.set(key, broker);
      }
    }
    return owners;
  }, [brokers, brokerContacts]);
  const brokerSuggestions = React.useMemo(
    () => brokers.filter((broker) => !contactBroker.has(broker.trim().toLowerCase())),
    [brokers, contactBroker],
  );
  const contactOwner = contactBroker.get(values.broker.trim().toLowerCase()) ?? null;

  const showIfta = truckOptions.find((truck) => truck.id === values.truckId)?.iftaReportingEnabled === true;

  const firstLegMiles = toNumber(values.loadedMiles);
  const loadedMiles = firstLegMiles + values.extraLegs.reduce((total, leg) => total + toNumber(leg.miles), 0);
  const deadheadMiles = toNumber(values.deadheadMiles);
  const grossRate = toNumber(values.grossRate);
  const detentionPay = toNumber(values.detentionPay);
  // What the broker pays in total: the rate con plus detention. Factoring is
  // charged on all of it; the dispatcher's commission on the rate only.
  const revenue = roundMoney(grossRate + detentionPay);
  const totalMiles = loadedMiles + deadheadMiles;
  const dispatchAmount = feeAmount(values.dispatchFee, values.dispatchMode, grossRate);
  const factoringAmount = feeAmount(values.factoringFee, values.factoringMode, revenue);
  const assignedJurisdictionMiles = values.jurisdictionMiles.reduce(
    (total, row) => total + toNumber(row.totalMiles),
    0,
  );

  function submit(event: React.FormEvent) {
    event.preventDefault();

    const payload = {
      // Empty when the business has one truck: the store bills the unit that
      // exists rather than the form guessing at an id.
      truckId: values.truckId || null,
      driverId: values.driverId === "UNASSIGNED" ? null : values.driverId,
      date: values.date,
      deliveryDate: values.deliveryDate || null,
      originCity: values.originCity,
      originState: values.originState,
      destinationCity: values.destinationCity,
      destinationState: values.destinationState,
      broker: values.broker || null,
      brokerContact: values.brokerContact || null,
      sourceKind: values.sourceKind === "UNSPECIFIED" ? null : values.sourceKind,
      sourceName: values.sourceKind === "UNSPECIFIED" || values.sourceKind === "SELF" ? null : values.sourceName || null,
      loadNumber: values.loadNumber || null,
      equipmentType: values.equipmentType === "UNSPECIFIED" ? null : values.equipmentType,
      loadCapacity: values.loadCapacity === "UNSPECIFIED" ? null : values.loadCapacity,
      equipmentLengthFt: values.equipmentLengthFt
        ? Math.round(toNumber(values.equipmentLengthFt))
        : null,
      weightLbs: values.weightLbs ? Math.round(toNumber(values.weightLbs)) : null,
      commodity: values.commodity || null,
      endingOdometer: values.endingOdometer
        ? Math.round(toNumber(values.endingOdometer))
        : null,
      loadedMiles,
      deadheadMiles,
      grossRate,
      fuelCost: toNumber(values.fuelCost),
      tolls: toNumber(values.tolls),
      dispatchFee: dispatchAmount,
      factoringFee: factoringAmount,
      otherExpenses: toNumber(values.otherExpenses),
      claimDeduction: toNumber(values.claimDeduction),
      claimReason: values.claimReason.trim() || null,
      detentionPay,
      extraLegs: chainDrops(
        {
          date: values.date,
          deliveryDate: values.deliveryDate || null,
          destinationCity: values.destinationCity.trim(),
          destinationState: values.destinationState.trim().toUpperCase(),
        },
        values.extraLegs.map((leg) => ({
          pickupDate: leg.pickupDate,
          deliveryDate: leg.deliveryDate || null,
          originCity: leg.originCity.trim(),
          originState: leg.originState.trim().toUpperCase(),
          destinationCity: leg.destinationCity.trim(),
          destinationState: leg.destinationState.trim().toUpperCase(),
          miles: Math.round(toNumber(leg.miles)),
          ...(leg.kind === "DROP" ? { kind: "DROP" as const } : {}),
        })),
      ),
      costsPosted: load?.costsPosted ?? true,
      // Preserve legacy metadata. Reporting a load already records its income.
      status: load?.status ?? "PENDING",
      jurisdictionMiles: values.jurisdictionMiles.map((row) => ({
        jurisdiction: row.jurisdiction,
        totalMiles: Math.round(toNumber(row.totalMiles)),
        nonTaxableMiles: Math.round(toNumber(row.nonTaxableMiles)),
      })),
      notes: values.notes || null,
    };

    const percentErrors: Record<string, string> = {};
    for (const [field, mode] of [["dispatchFee", values.dispatchMode], ["factoringFee", values.factoringMode]] as const) {
      const pct = toNumber(values[field]);
      if (mode === "pct" && (pct < 0 || pct > 100)) percentErrors[field] = copy.feePercentRange;
    }
    if (Object.keys(percentErrors).length > 0) {
      setErrors(percentErrors);
      toast.error(copy.feePercentRange);
      requestAnimationFrame(() => focusFirstError("load-form"));
      return;
    }

    const parsed = loadSchema.safeParse(payload);
    if (!parsed.success) {
      const next = fieldErrors(parsed.error);
      setErrors(next);
      // A failure the user cannot see is a dead button: announce it, name the
      // fields, and move focus to the first one.
      const fieldLabels = locale === "es" ? {
        ...FIELD_LABELS,
        broker: copy.broker, brokerContact: copy.brokerContact, loadNumber: copy.loadNumberLabel, notes: copy.notes,
        deliveryDate: copy.deliveryDate, endingOdometer: copy.endingOdometer,
        originCity: copy.originCity, destinationCity: copy.destinationCity,
        loadedMiles: copy.loadedMiles, deadheadMiles: copy.deadheadMiles,
        grossRate: copy.grossRate, fuelCost: copy.tripFuel, tolls: copy.tolls,
        dispatchFee: copy.dispatch, factoringFee: copy.factoring, otherExpenses: copy.other,
        claimDeduction: copy.brokerDeduction, claimReason: copy.deductionReason, detentionPay: copy.detention,
        date: copy.pickupDate, equipmentLengthFt: copy.lengthFeet, weightLbs: copy.weight, commodity: copy.commodity,
      } : FIELD_LABELS;
      toast.error(validationMessage(next, fieldLabels));
      requestAnimationFrame(() => focusFirstError("load-form"));
      return;
    }

    setErrors({});
    startTransition(async () => {
      const result = isEdit
        ? await updateLoadAction(load!.id, payload)
        : await createLoadAction(payload);

      if (result.ok) {
        const upload = result.id
          ? await uploadPending("LOAD", result.id, attachments)
          : { uploaded: 0, failed: 0 };
        toast.success(isEdit ? copy.updated : copy.added, {
          description:
            `${values.originCity} ${copy.to} ${values.destinationCity} - ${formatMoney(grossRate)}` +
            (upload.uploaded
              ? ` - ${interpolate(copy.attachedDocuments, { count: upload.uploaded, unit: upload.uploaded === 1 ? copy.document : copy.documentsPlural })}`
              : ""),
        });
        if (upload.failed > 0) {
          toast.error(interpolate(copy.uploadFailed, {
            count: upload.failed,
            unit: upload.failed === 1 ? copy.document : copy.documentsPlural,
            error: upload.error ?? "",
          }).trim());
        }
        setOpen(false);
        router.refresh();
      } else {
        setErrors(result.fieldErrors ?? {});
        requestAnimationFrame(() => focusFirstError("load-form"));
        toast.error(localizedClientError(result.error));
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger !== null && (
        <DialogTrigger asChild>
          {trigger ?? (
            <Button size="sm">
              <Plus />
              {copy.addLoad}
            </Button>
          )}
        </DialogTrigger>
      )}

      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? copy.editLoad : copy.addLoad}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {copy.formDescription}
          </DialogDescription>
          <ViewModeToggle />
        </DialogHeader>

        <DialogBody>
          <form id="load-form" onSubmit={submit} className="space-y-4" noValidate>
            {/* 1. The load: who it is, who booked it, who ran it. */}
            <FormGroup title={copy.sectionLoad}>
            <div className="grid grid-cols-2 gap-3">
              <Field label={copy.loadNumberLabel} htmlFor="load-number" error={errors.loadNumber}>
                <Input
                  id="load-number"
                  maxLength={60}
                  aria-invalid={Boolean(errors.loadNumber)}
                  value={values.loadNumber}
                  onChange={(e) => set("loadNumber", e.target.value)}
                  placeholder="38525680"
                />
              </Field>
            {showTruck ? (
              <Field
                label={copy.truck}
                htmlFor="load-truck"
                required
              >
                <Select value={values.truckId} onValueChange={(value) => set("truckId", value)}>
                  <SelectTrigger id="load-truck">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {truckOptions.map((truck) => (
                      <SelectItem key={truck.id} value={truck.id}>
                        {truck.name}
                        {truck.active ? "" : ` (${copy.retired})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={copy.loadSource} htmlFor="load-source" error={errors.sourceKind}>
                <Select value={values.sourceKind} onValueChange={(value) => setValues(prev => ({ ...prev, sourceKind: value as FormState["sourceKind"], sourceName: "" }))}>
                  <SelectTrigger id="load-source" aria-invalid={Boolean(errors.sourceKind)}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="UNSPECIFIED">{copy.notSpecified}</SelectItem>
                    {LOAD_SOURCE_KINDS.map(kind => <SelectItem key={kind} value={kind}>{copy.loadSourceKinds[kind]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              {values.sourceKind !== "UNSPECIFIED" && values.sourceKind !== "SELF" ? (
                <Field label={values.sourceKind === "DISPATCHER" ? copy.loadDispatcherName : copy.loadSourceName} required={values.sourceKind === "DISPATCHER"} htmlFor="load-source-name" error={errors.sourceName}>
                  <Input id="load-source-name" required={values.sourceKind === "DISPATCHER"} list={values.sourceKind === "DISPATCHER" ? "dispatcher-list" : undefined} maxLength={120} value={values.sourceName} onChange={e => set("sourceName", e.target.value)} aria-invalid={Boolean(errors.sourceName)} />
                  <datalist id="dispatcher-list">{dispatcherNames.map(name => <option key={name} value={name} />)}</datalist>
                </Field>
              ) : null}
            </div>
            {/* Who the load was booked through: the company, and the person there. */}
            <div className="grid grid-cols-2 gap-3">
              <Field label={copy.broker} htmlFor="load-broker" error={errors.broker}>
                <Input
                  id="load-broker"
                  list="broker-list"
                  maxLength={120}
                  aria-invalid={Boolean(errors.broker)}
                  value={values.broker}
                  onChange={(e) => set("broker", e.target.value)}
                  placeholder={copy.brokerPlaceholder}
                />
                <datalist id="broker-list">
                  {brokerSuggestions.map((broker) => (
                    <option key={broker} value={broker} />
                  ))}
                </datalist>
                {contactOwner ? (
                  <button
                    type="button"
                    className="mt-1 text-left text-2xs text-primary hover:underline"
                    onClick={() => {
                      const person = values.broker.trim();
                      set("broker", contactOwner);
                      if (!values.brokerContact.trim()) set("brokerContact", person);
                    }}
                  >
                    {interpolate(copy.brokerIsContact, { name: values.broker.trim(), broker: contactOwner })}
                  </button>
                ) : null}
              </Field>
              <Field label={copy.brokerContact} htmlFor="load-broker-contact" error={errors.brokerContact}>
                <Input
                  id="load-broker-contact"
                  list="broker-contact-list"
                  maxLength={120}
                  aria-invalid={Boolean(errors.brokerContact)}
                  value={values.brokerContact}
                  onChange={(e) => set("brokerContact", e.target.value)}
                  placeholder={copy.optional}
                />
                <datalist id="broker-contact-list">
                  {(brokerContacts[values.broker.trim().toLowerCase()] ?? []).map((contact) => (
                    <option key={contact} value={contact} />
                  ))}
                </datalist>
              </Field>
            </div>
            {driverOptions.length > 0 ? (
              <Field
                label={copy.driver}
                htmlFor="load-driver"
              >
                <Select value={values.driverId} onValueChange={(value) => set("driverId", value)}>
                  <SelectTrigger id="load-driver">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="UNASSIGNED">{copy.unassigned}</SelectItem>
                    {driverOptions.map((driver) => (
                      <SelectItem key={driver.id} value={driver.id}>
                        {driver.name}{driver.active ? "" : ` (${copy.inactive})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            </FormGroup>

            {/* 2. Route & miles: each leg carries its own dates, route and miles. */}
            <FormGroup title={copy.sectionRoute}>
            <div className={values.extraLegs.length ? "space-y-3 rounded-md border border-border p-3" : "space-y-3"}>
              {values.extraLegs.length ? <p className="text-sm font-semibold">{interpolate(copy.legTitle, { n: 1 })}</p> : null}
            <div className="grid grid-cols-2 gap-3">
              <Field label={copy.pickupDate} htmlFor="load-date" required error={errors.date}>
                <Input
                  id="load-date"
                  type="date"
                  value={values.date}
                  onChange={(e) => set("date", e.target.value)}
                  aria-invalid={Boolean(errors.date)}
                  required
                />
              </Field>
              <Field label={copy.deliveryDate} htmlFor="load-delivery-date" error={errors.deliveryDate}>
                <Input
                  id="load-delivery-date"
                  type="date"
                  min={values.date || undefined}
                  value={values.deliveryDate}
                  onChange={(e) => set("deliveryDate", e.target.value)}
                  aria-invalid={Boolean(errors.deliveryDate)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
              <LocationFields
                id="load-origin"
                label={copy.originCity}
                city={values.originCity}
                state={values.originState}
                cityError={errors.originCity}
                stateError={errors.originState}
                enabled={open}
                onCityChange={(value) => set("originCity", value)}
                onStateChange={(value) => set("originState", value)}
              />
              <LocationFields
                id="load-destination"
                label={copy.destinationCity}
                city={values.destinationCity}
                state={values.destinationState}
                cityError={errors.destinationCity}
                stateError={errors.destinationState}
                enabled={open}
                onCityChange={(value) => set("destinationCity", value)}
                onStateChange={(value) => set("destinationState", value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field
                label={copy.loadedMiles}
                htmlFor="load-loaded"
                required
                error={errors.loadedMiles}
                hint={values.extraLegs.length ? interpolate(copy.legsTotal, { miles: formatMiles(loadedMiles), count: values.extraLegs.length + 1 }) : undefined}
              >
                <Input
                  id="load-loaded"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={values.loadedMiles}
                  onChange={(e) => set("loadedMiles", e.target.value)}
                  aria-invalid={Boolean(errors.loadedMiles)}
                  required
                />
              </Field>
              <Field
                label={copy.deadheadMiles}
                htmlFor="load-deadhead"
                required
                error={errors.deadheadMiles}
              >
                <Input
                  id="load-deadhead"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={values.deadheadMiles}
                  onChange={(e) => set("deadheadMiles", e.target.value)}
                  aria-invalid={Boolean(errors.deadheadMiles)}
                  required
                />
              </Field>
            </div>
            </div>
            {/* More legs under the same PO and rate: the way back, a second drop. */}
            <div className="space-y-3">
              {values.extraLegs.map((leg, index) => {
                const prefix = `load-leg-${index}`;
                const setLeg = (patch: Partial<LegRow>) => setValues((prev) => ({
                  ...prev,
                  extraLegs: prev.extraLegs.map((row) => (row.id === leg.id ? { ...row, ...patch } : row)),
                }));
                const before = index === 0 ? values : values.extraLegs[index - 1];
                const drop = leg.kind === "DROP";
                const from = [before.destinationCity.trim(), before.destinationState.trim().toUpperCase()].filter(Boolean).join(", ");
                return (
                  <fieldset key={leg.id} className="space-y-3 rounded-md border border-border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <legend className="text-sm font-semibold">
                        {interpolate(drop ? copy.dropTitle : copy.legTitle, { n: index + 2 })}
                        {drop && from ? <span className="ml-2 font-normal text-muted-foreground">{interpolate(copy.dropFrom, { place: from })}</span> : null}
                      </legend>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground hover:text-neg"
                        aria-label={interpolate(copy.removeLeg, { n: index + 2 })}
                        onClick={() => setValues((prev) => ({ ...prev, extraLegs: prev.extraLegs.filter((row) => row.id !== leg.id) }))}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                    {drop ? (
                    <div className="grid grid-cols-2 gap-3">
                      <Field label={copy.deliveryDate} htmlFor={`${prefix}-delivery`}>
                        <Input id={`${prefix}-delivery`} type="date" min={("deliveryDate" in before && before.deliveryDate) || values.date || undefined} value={leg.deliveryDate} onChange={(e) => setLeg({ deliveryDate: e.target.value })} />
                      </Field>
                    </div>
                    ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <Field label={copy.pickupDate} htmlFor={`${prefix}-pickup`} required>
                        <Input id={`${prefix}-pickup`} type="date" required value={leg.pickupDate} onChange={(e) => setLeg({ pickupDate: e.target.value })} />
                      </Field>
                      <Field label={copy.deliveryDate} htmlFor={`${prefix}-delivery`}>
                        <Input id={`${prefix}-delivery`} type="date" min={leg.pickupDate || undefined} value={leg.deliveryDate} onChange={(e) => setLeg({ deliveryDate: e.target.value })} />
                      </Field>
                    </div>
                    )}
                    <div className={drop ? "grid grid-cols-[1fr_4.5rem] gap-3" : "grid grid-cols-[1fr_4.5rem] gap-3 sm:grid-cols-[1fr_4.5rem_1fr_4.5rem]"}>
                      {drop ? null : (<>
                      <Field label={copy.originCity} htmlFor={`${prefix}-origin`} required>
                        <Input id={`${prefix}-origin`} required maxLength={120} value={leg.originCity} onChange={(e) => setLeg({ originCity: e.target.value })} />
                      </Field>
                      <Field label={copy.stateCode} htmlFor={`${prefix}-origin-state`} required>
                        <Input id={`${prefix}-origin-state`} required maxLength={2} className="uppercase" value={leg.originState} onChange={(e) => setLeg({ originState: e.target.value.toUpperCase() })} />
                      </Field>
                      </>)}
                      <Field label={copy.destinationCity} htmlFor={`${prefix}-destination`} required>
                        <Input id={`${prefix}-destination`} required maxLength={120} autoFocus={drop && !leg.destinationCity} value={leg.destinationCity} onChange={(e) => setLeg({ destinationCity: e.target.value })} />
                      </Field>
                      <Field label={copy.stateCode} htmlFor={`${prefix}-destination-state`} required>
                        <Input id={`${prefix}-destination-state`} required maxLength={2} className="uppercase" value={leg.destinationState} onChange={(e) => setLeg({ destinationState: e.target.value.toUpperCase() })} />
                      </Field>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label={copy.loadedMiles} htmlFor={`${prefix}-miles`} required>
                        <Input id={`${prefix}-miles`} type="number" inputMode="numeric" min={1} step={1} required value={leg.miles} onChange={(e) => setLeg({ miles: e.target.value })} />
                      </Field>
                    </div>
                  </fieldset>
                );
              })}
              {errors.extraLegs ? <p className="text-xs text-neg">{errors.extraLegs}</p> : null}
              {values.extraLegs.length < 5 ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setValues((prev) => {
                      const last = prev.extraLegs[prev.extraLegs.length - 1];
                      // Same freight, next stop: leaves from the last delivery; the city ahead is new.
                      return {
                        ...prev,
                        extraLegs: [...prev.extraLegs, {
                          id: `leg-${Date.now()}`,
                          kind: "DROP",
                          pickupDate: last ? (last.deliveryDate || last.pickupDate) : (prev.deliveryDate || prev.date),
                          deliveryDate: "",
                          originCity: last?.destinationCity ?? prev.destinationCity,
                          originState: last?.destinationState ?? prev.destinationState,
                          destinationCity: "",
                          destinationState: "",
                          miles: "",
                        }],
                      };
                    })}
                  >
                    <Plus />
                    {copy.addDrop}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setValues((prev) => {
                      const last = prev.extraLegs[prev.extraLegs.length - 1];
                      // Start where the last leg ended and head back to the first pickup -- the usual shape.
                      return {
                        ...prev,
                        extraLegs: [...prev.extraLegs, {
                          id: `leg-${Date.now()}`,
                          pickupDate: last?.deliveryDate || prev.deliveryDate || prev.date,
                          deliveryDate: "",
                          originCity: last?.destinationCity ?? prev.destinationCity,
                          originState: last?.destinationState ?? prev.destinationState,
                          destinationCity: prev.originCity,
                          destinationState: prev.originState,
                          miles: "",
                        }],
                      };
                    })}
                  >
                    <Plus />
                    {copy.addLeg}
                  </Button>
                </div>
              ) : null}
            </div>
            </FormGroup>

            {/* 3. Pay: the rate con, what came on top, and what came off. */}
            <FormGroup title={copy.sectionPay}>
            <div className="grid grid-cols-2 gap-3">
              <Field label={copy.grossRate} htmlFor="load-rate" required error={errors.grossRate}>
                <Input
                  id="load-rate"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  value={values.grossRate}
                  onChange={(e) => set("grossRate", e.target.value)}
                  aria-invalid={Boolean(errors.grossRate)}
                  required
                />
              </Field>
              <Field
                label={copy.detention}
                htmlFor="load-detention"
                error={errors.detentionPay}
                hint={detentionPay > 0 && grossRate > 0
                  ? interpolate(copy.detentionTotal, { amount: formatMoney(revenue) })
                  : undefined}
              >
                <Input
                  id="load-detention"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  value={values.detentionPay}
                  onChange={(e) => set("detentionPay", e.target.value)}
                  aria-invalid={Boolean(errors.detentionPay)}
                  placeholder="0.00"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FeeField
                id="load-dispatch"
                label={copy.dispatch}
                value={values.dispatchFee}
                mode={values.dispatchMode}
                grossRate={grossRate}
                amount={dispatchAmount}
                error={errors.dispatchFee}
                onValueChange={(value) => set("dispatchFee", value)}
                onModeChange={(mode) => setValues((prev) => ({
                  ...prev,
                  dispatchMode: mode,
                  dispatchFee: convertFee(prev.dispatchFee, prev.dispatchMode, mode, grossRate),
                }))}
              />
              <FeeField
                id="load-factoring"
                label={copy.factoring}
                value={values.factoringFee}
                mode={values.factoringMode}
                grossRate={revenue}
                amount={factoringAmount}
                error={errors.factoringFee}
                onValueChange={(value) => set("factoringFee", value)}
                onModeChange={(mode) => setValues((prev) => ({
                  ...prev,
                  factoringMode: mode,
                  factoringFee: convertFee(prev.factoringFee, prev.factoringMode, mode, revenue),
                }))}
              />
            </div>
            {/* After delivery: what the broker took off the rate (damage, shortage). */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label={copy.brokerDeduction}
                htmlFor="load-claim"
                error={errors.claimDeduction}
                hint={toNumber(values.claimDeduction) > 0 && grossRate > 0
                  ? interpolate(copy.paidAfterDeduction, { amount: formatMoney(revenue - toNumber(values.claimDeduction)) })
                  : undefined}
              >
                <Input
                  id="load-claim"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  value={values.claimDeduction}
                  onChange={(e) => set("claimDeduction", e.target.value)}
                  aria-invalid={Boolean(errors.claimDeduction)}
                  placeholder="0.00"
                />
              </Field>
              <Field label={copy.deductionReason} htmlFor="load-claim-reason" error={errors.claimReason}>
                <Input
                  id="load-claim-reason"
                  maxLength={200}
                  value={values.claimReason}
                  onChange={(e) => set("claimReason", e.target.value)}
                  aria-invalid={Boolean(errors.claimReason)}
                  placeholder={copy.deductionReasonPlaceholder}
                />
              </Field>
            </div>
            {/* Live calculation strip -- the reason this form is fast. */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border border-border bg-surface-sunken px-3 py-2.5 sm:grid-cols-3">
              <Calc label={copy.totalMiles} value={formatMiles(totalMiles)} />
              {!simple && <Calc label={copy.perLoaded} value={formatRateValue(div(revenue, loadedMiles))} />}
              {!simple && <Calc label={copy.perTotal} value={formatRateValue(div(revenue, totalMiles))} />}
            </div>
            </FormGroup>

            {/* 4. Optional extras. Equipment is not asked: the truck is known. */}
            <FormSection
              title={copy.optionalDetails}
              expanded={Boolean(values.commodity || values.weightLbs || values.endingOdometer || values.notes)}
            >
            <div className="grid grid-cols-2 gap-3">
              <Field label={copy.commodity} htmlFor="load-commodity" error={errors.commodity}>
                <Input
                  id="load-commodity"
                  maxLength={120}
                  value={values.commodity}
                  onChange={(e) => set("commodity", e.target.value)}
                  aria-invalid={Boolean(errors.commodity)}
                  placeholder={copy.generalFreight}
                />
              </Field>
              <Field label={copy.weightPounds} htmlFor="load-weight" error={errors.weightLbs}>
                <Input
                  id="load-weight"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={200000}
                  step={1}
                  value={values.weightLbs}
                  onChange={(e) => set("weightLbs", e.target.value)}
                  aria-invalid={Boolean(errors.weightLbs)}
                  placeholder={copy.optional}
                />
              </Field>
            </div>
              <Field
                label={copy.endingOdometer}
                htmlFor="load-ending-odometer"
                error={errors.endingOdometer}
              >
                <Input
                  id="load-ending-odometer"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={5_000_000}
                  step={1}
                  value={values.endingOdometer}
                  onChange={(e) => set("endingOdometer", e.target.value)}
                  aria-invalid={Boolean(errors.endingOdometer)}
                  placeholder={copy.optional}
                />
              </Field>
            <Field label={copy.notes} htmlFor="load-notes" error={errors.notes}>
              <Textarea
                id="load-notes"
                maxLength={2000}
                aria-invalid={Boolean(errors.notes)}
                value={values.notes}
                onChange={(e) => set("notes", e.target.value)}
                placeholder={copy.notesPlaceholder}
                rows={2}
              />
            </Field>
            </FormSection>

            {showIfta ? <FormSection title={copy.iftaMiles} expanded={!simple}>
            <div className="space-y-2 rounded-md border border-border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="label-xs">{copy.iftaMiles}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    set("jurisdictionMiles", [
                      ...values.jurisdictionMiles,
                      {
                        id: `ifta-${Date.now()}`,
                        jurisdiction: values.originState.toUpperCase() || "VA",
                        totalMiles: "",
                        nonTaxableMiles: "",
                      },
                    ])
                  }
                >
                  <Plus /> {copy.addJurisdiction}
                </Button>
              </div>
              {values.jurisdictionMiles.map((row) => (
                <div key={row.id} className="grid grid-cols-[7rem_1fr_1fr_auto] gap-2">
                  <Select
                    value={row.jurisdiction}
                    onValueChange={(jurisdiction) =>
                      set(
                        "jurisdictionMiles",
                        values.jurisdictionMiles.map((item) =>
                          item.id === row.id ? { ...item, jurisdiction } : item,
                        ),
                      )
                    }
                  >
                    <SelectTrigger aria-label={copy.iftaJurisdiction}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {IFTA_JURISDICTIONS.map((jurisdiction) => (
                        <SelectItem key={jurisdiction} value={jurisdiction}>
                          {jurisdiction}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    aria-label={`${row.jurisdiction} total miles`}
                    type="number"
                    min={0}
                    step={1}
                    placeholder={copy.totalMiles}
                    value={row.totalMiles}
                    onChange={(event) =>
                      set(
                        "jurisdictionMiles",
                        values.jurisdictionMiles.map((item) =>
                          item.id === row.id ? { ...item, totalMiles: event.target.value } : item,
                        ),
                      )
                    }
                  />
                  <Input
                    aria-label={`${row.jurisdiction} non-taxable miles`}
                    type="number"
                    min={0}
                    step={1}
                    placeholder={copy.nonTaxable}
                    value={row.nonTaxableMiles}
                    onChange={(event) =>
                      set(
                        "jurisdictionMiles",
                        values.jurisdictionMiles.map((item) =>
                          item.id === row.id
                            ? { ...item, nonTaxableMiles: event.target.value }
                            : item,
                        ),
                      )
                    }
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={interpolate(copy.removeMileage, { jurisdiction: row.jurisdiction })}
                    onClick={() =>
                      set(
                        "jurisdictionMiles",
                        values.jurisdictionMiles.filter((item) => item.id !== row.id),
                      )
                    }
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
              <p className="text-2xs text-muted-foreground tnum">
                {interpolate(copy.assignedMiles, { assigned: formatMiles(assignedJurisdictionMiles), total: formatMiles(totalMiles) })}
              </p>
              {errors.jurisdictionMiles ? (
                <p className="text-2xs text-neg" data-error-anchor tabIndex={-1} role="alert">{errors.jurisdictionMiles}</p>
              ) : null}
            </div>

            </FormSection> : null}

            {/* Open whenever something is attached, e.g. the rate confirmation
                the form was read from, so the owner sees it will be filed. */}
            {!isEdit ? <FormSection title={copy.documents} expanded={!simple || attachments.length > 0}>
              <DocumentUploader
                owner="LOAD"
                pending={attachments}
                onPendingChange={setAttachments}
                compact
              />
            </FormSection> : null}

          </form>
        </DialogBody>

        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
            {dictionary.common.cancel}
          </Button>
          <Button type="submit" form="load-form" size="sm" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            {isEdit ? copy.saveChanges : copy.addLoad}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Calc({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "pos" | "neg";
}) {
  return (
    <div className="flex items-baseline justify-between gap-2 sm:block">
      <span className="label-xs">{label}</span>
      <span
        className={`block tnum text-sm font-semibold sm:mt-0.5 ${
          tone === "pos" ? "text-pos" : tone === "neg" ? "text-neg" : "text-foreground"
        }`}
      >
        {value}
      </span>
    </div>
  );
}

/** Re-expresses what was typed when the owner flips between % and $. */
function convertFee(input: string, from: FeeMode, to: FeeMode, grossRate: number): string {
  if (from === to || !input.trim()) return input;
  const amount = feeAmount(input, from, grossRate);
  if (to === "amount") return amount > 0 ? String(amount) : "";
  const pct = percentOfRate(amount, grossRate);
  return pct ? String(pct) : "";
}

function FeeField({
  id,
  label,
  value,
  mode,
  grossRate,
  amount,
  error,
  onValueChange,
  onModeChange,
}: {
  id: string;
  label: string;
  value: string;
  mode: FeeMode;
  grossRate: number;
  amount: number;
  error?: string;
  onValueChange: (value: string) => void;
  onModeChange: (mode: FeeMode) => void;
}) {
  const { dictionary } = useLanguage();
  const copy = dictionary.loads;
  const pct = percentOfRate(amount, grossRate);
  // Nothing to show until there is a rate to take the fee from.
  const hint = toNumber(value) > 0 && grossRate > 0
    ? mode === "pct"
      ? interpolate(copy.feeIsAmount, { amount: formatMoney(amount) })
      : pct !== null ? interpolate(copy.feeIsPercent, { pct: percentLabel(pct) }) : undefined
    : undefined;

  return (
    <Field label={label} htmlFor={id} error={error} hint={hint}>
      <div className="flex gap-1.5">
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          min={0}
          max={mode === "pct" ? 100 : undefined}
          step="0.01"
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          aria-invalid={Boolean(error)}
          placeholder="0"
          className="min-w-0 flex-1"
        />
        <div
          role="group"
          aria-label={label}
          className="flex shrink-0 overflow-hidden rounded-md border border-border"
        >
          {(["pct", "amount"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={mode === option}
              aria-label={interpolate(option === "pct" ? copy.feeAsPercent : copy.feeAsAmount, { fee: label })}
              onClick={() => onModeChange(option)}
              className={`min-w-9 px-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                mode === option
                  ? "bg-foreground text-background"
                  : "bg-transparent text-muted-foreground hover:bg-surface-sunken"
              }`}
            >
              {option === "pct" ? "%" : "$"}
            </button>
          ))}
        </div>
      </div>
    </Field>
  );
}

/** One titled step of the form, in the order an owner fills a load in. */
function FormGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 border-t border-border pt-4 first:border-t-0 first:pt-0">
      <h3 className="label-xs text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}
