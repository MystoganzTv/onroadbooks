"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useLanguage } from "@/components/shell/language-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { updateProfitSplitAction } from "@/lib/actions/settings";
import { interpolate } from "@/lib/i18n/dictionaries";
import { localizedClientError } from "@/lib/i18n/errors";
import type { ProfitSplitKind, ProfitSplitLine } from "@/lib/types";
import { cn } from "@/lib/utils";

const SHARE_KINDS: ProfitSplitKind[] = ["PARTNER", "FUND", "DRIVER"];
const MAX_LINES = 12;
const NO_SPIN = "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

/** `value` is the percent on a share and the $/mile on a set-aside. */
interface Row { id: string; name: string; kind: ProfitSplitKind; value: string }

const toRows = (lines: ProfitSplitLine[]): Row[] =>
  lines.map((line) => ({
    id: line.id,
    name: line.name,
    kind: line.kind,
    value: String(line.kind === "MILE_FUND" ? (line.perMile ?? 0) : line.pct),
  }));

export function ProfitSplitEditor({ initialLines, configured }: { initialLines: ProfitSplitLine[]; configured: boolean }) {
  const { dictionary } = useLanguage();
  const copy = dictionary.profitSplit;
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [pending, startTransition] = React.useTransition();
  const [rows, setRows] = React.useState<Row[]>(() => toRows(initialLines));

  const setAsides = rows.filter((row) => row.kind === "MILE_FUND");
  const shares = rows.filter((row) => row.kind !== "MILE_FUND");
  const total = Math.round(shares.reduce((sum, row) => sum + (Number(row.value) || 0), 0) * 100) / 100;
  const over = total > 100;
  const missingName = rows.some((row) => row.name.trim() === "");
  const full = rows.length >= MAX_LINES;

  const update = (id: string, patch: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const remove = (id: string) => setRows((current) => current.filter((row) => row.id !== id));
  const add = (kind: ProfitSplitKind) =>
    setRows((current) => [...current, { id: `${kind === "MILE_FUND" ? "set-aside" : "share"}-${Date.now()}`, name: "", kind, value: "" }]);

  function save() {
    if (missingName) return void toast.error(copy.nameRequired);
    if (over) return void toast.error(copy.overHundred);
    const lines = rows.map((row) => {
      const value = Number(row.value) || 0;
      return row.kind === "MILE_FUND"
        ? { id: row.id, name: row.name.trim(), kind: row.kind, pct: 0, perMile: value }
        : { id: row.id, name: row.name.trim(), kind: row.kind, pct: value };
    });
    startTransition(async () => {
      const result = await updateProfitSplitAction({ lines });
      if (!result.ok) return void toast.error(localizedClientError(result.error));
      toast.success(copy.saved);
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(value) => { setOpen(value); if (value) setRows(toRows(initialLines)); }}>
      <DialogTrigger asChild>
        <Button size="sm" variant={configured ? "outline" : "default"} className="shrink-0">
          <Pencil /> {configured ? copy.edit : copy.setUp}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.editorDescription}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          <section className="space-y-2">
            <h4 className="text-2xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{copy.beforeSplit}</h4>
            {setAsides.map((row) => (
              <div key={row.id} className="grid grid-cols-[1fr_7rem_auto] items-center gap-2">
                <Input aria-label={copy.name} placeholder={copy.name} maxLength={40} value={row.name}
                  onChange={(event) => update(row.id, { name: event.target.value })} />
                <div className="relative">
                  <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">$</span>
                  <Input aria-label={copy.perMile} type="number" inputMode="decimal" min="0" max="10" step="0.01"
                    className={cn("pl-5 pr-8", NO_SPIN)} value={row.value} placeholder="0.20"
                    onChange={(event) => update(row.id, { value: event.target.value })} />
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">/mi</span>
                </div>
                <Button type="button" size="icon" variant="ghost" aria-label={copy.removeSetAside} onClick={() => remove(row.id)}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" disabled={full} onClick={() => add("MILE_FUND")}>
              <Plus /> {copy.addSetAside}
            </Button>
          </section>

          <section className="space-y-2">
            <h4 className="text-2xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{copy.shares}</h4>
            {shares.map((row) => (
              <div key={row.id} className="grid grid-cols-[1fr_7.5rem_5.5rem_auto] items-center gap-2">
                <Input aria-label={copy.name} placeholder={copy.name} maxLength={40} value={row.name}
                  onChange={(event) => update(row.id, { name: event.target.value })} />
                <Select value={row.kind} onValueChange={(value) => update(row.id, { kind: value as ProfitSplitKind })}>
                  <SelectTrigger aria-label={copy.type}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SHARE_KINDS.map((kind) => <SelectItem key={kind} value={kind}>{copy[`kind${kind}`]}</SelectItem>)}
                  </SelectContent>
                </Select>
                <div className="relative">
                  <Input aria-label={copy.percent} type="number" inputMode="decimal" min="0" max="100" step="0.01"
                    className={cn("pr-6", NO_SPIN)} value={row.value} onChange={(event) => update(row.id, { value: event.target.value })} />
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                </div>
                <Button type="button" size="icon" variant="ghost" aria-label={copy.removeShare} onClick={() => remove(row.id)}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3">
              <Button type="button" size="sm" variant="outline" disabled={full} onClick={() => add("PARTNER")}>
                <Plus /> {copy.addShare}
              </Button>
              <span className={cn("text-xs font-medium tnum", over ? "text-neg" : "text-muted-foreground")}>
                {interpolate(copy.total, { percent: `${total}%` })}
              </span>
            </div>
            {over ? <p className="text-xs text-neg">{copy.overHundred}</p> : null}
          </section>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>{dictionary.common.cancel}</Button>
          <Button onClick={save} disabled={pending || over}>{pending ? <Loader2 className="animate-spin" /> : null} {copy.save}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
