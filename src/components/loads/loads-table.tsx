"use client";

import * as React from "react";
import Link from "next/link";
import { formatLoadReference } from "@/lib/load-reference";
import { useRouter } from "next/navigation";
import {
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Columns3,
  Package,
  Search,
  X,
} from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { FactoringCheck } from "@/components/loads/factoring-check";
import { useLanguage } from "@/components/shell/language-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  TableWrapper,
} from "@/components/ui/table";
import { div, isDeadheadElevated, loadRevenue, type RatingThresholds } from "@/lib/calculations";
import {
  formatMoney,
  formatNumber,
  formatRateValue,
} from "@/lib/formatters";
import { formatLocaleDate } from "@/lib/i18n-format";
import { interpolate } from "@/lib/i18n/dictionaries";
import { equipmentTypeLabel, loadCapacityLabel, loadRoute } from "@/lib/load-details";
import { SheetResizeHandle, useSheetColumns, type SheetColumn } from "@/components/ui/sheet-columns";
import type { Driver, LoadWithMetrics, Truck } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LoadFormDialog } from "./load-form-dialog";
import { RatingBadge } from "./rating-badge";
import { SimpleLoadCards } from "./simple-load-cards";

/** Sort order so "best loads first" is one click on the Rating column. */
const RATING_ORDER: Record<string, number> = { BAD: 0, MARGINAL: 1, GOOD: 2, GREAT: 3 };

const HIDDEN_COLUMNS_KEY = "onroadbooks:loads:columns:hidden:v1";

/** Columns the owner chose to hide, per browser. The route column is never hidden. */
function readHiddenColumns(): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(HIDDEN_COLUMNS_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((key): key is string => typeof key === "string" && DETAILED_COLUMNS.some((column) => column.key === key && key !== "date"))
      : [];
  } catch {
    return [];
  }
}

function writeHiddenColumns(keys: string[]) {
  try {
    window.localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify(keys));
  } catch {
    // Private mode or blocked storage: the choice resets next visit.
  }
}

type SortKey =
  | "date"
  | "broker"
  | "loadedMiles"
  | "deadheadMiles"
  | "totalMiles"
  | "grossRate"
  | "ratePerLoaded"
  | "ratePerTotal"
  | "expenses"
  | "profit"
  | "profitPerMile"
  | "rating"
  | "factoring";

/**
 * Detailed-table widths (see sheet-columns.tsx): drag a column's right
 * border to set its share. The table always takes the card's full width;
 * on a card too narrow for the numbers it scrolls sideways.
 */
const DETAILED_COLUMNS: SheetColumn[] = [
  // Defaults add up to ~1,080px so the table fits a laptop card untouched.
  { key: "date", width: 176, minWidth: 120 },
  { key: "broker", width: 96, minWidth: 48 },
  { key: "loadedMiles", width: 64, minWidth: 40 },
  { key: "deadheadMiles", width: 52, minWidth: 40 },
  { key: "totalMiles", width: 68, minWidth: 40 },
  { key: "grossRate", width: 104, minWidth: 48 },
  { key: "ratePerLoaded", width: 64, minWidth: 40 },
  { key: "ratePerTotal", width: 64, minWidth: 40 },
  { key: "expenses", width: 96, minWidth: 48 },
  { key: "profit", width: 104, minWidth: 48 },
  { key: "profitPerMile", width: 72, minWidth: 40 },
  { key: "rating", width: 96, minWidth: 48 },
  { key: "factoring", width: 72, minWidth: 48 },
];

interface Column {
  key: SortKey;
  label: string;
  numeric?: boolean;
  className?: string;
}

function valueFor(load: LoadWithMetrics, key: SortKey): string | number {
  switch (key) {
    case "date":
      return load.date;
    case "broker":
      return (load.broker ?? "").toLowerCase();
    case "loadedMiles":
      return load.loadedMiles;
    case "deadheadMiles":
      return load.deadheadMiles;
    case "totalMiles":
      return load.metrics.totalMiles;
    case "grossRate":
      return loadRevenue(load);
    case "ratePerLoaded":
      return load.metrics.revenuePerLoadedMile;
    case "ratePerTotal":
      return load.metrics.revenuePerTotalMile;
    case "expenses":
      return load.metrics.tripExpenses;
    case "profit":
      return load.metrics.tripProfit;
    case "profitPerMile":
      return load.metrics.profitPerMile;
    case "rating":
      return RATING_ORDER[load.metrics.rating];
    case "factoring":
      return load.factoringPaidDate ? 1 : 0;
    default:
      return 0;
  }
}

interface LoadsTableProps {
  simple?: boolean;
  loads: LoadWithMetrics[];
  brokers: string[];
  brokerContacts?: Record<string, string[]>;
  trucks?: Truck[];
  drivers?: Driver[];
  defaultTruckId?: string | null;
  /** Same default the page header uses, so both entry points agree. */
  defaultDate?: string;
  ratingThresholds?: RatingThresholds;
  deadheadWarnPct?: number;
  /** Shown when filters are cleared and there is genuinely no data. */
  emptyDescription?: string;
}

export function LoadsTable({
  loads,
  brokers,
  brokerContacts,
  trucks = [],
  drivers = [],
  defaultTruckId,
  defaultDate,
  ratingThresholds,
  deadheadWarnPct = 20,
  emptyDescription,
  simple = false,
}: LoadsTableProps) {
  const { dictionary, locale } = useLanguage();
  const copy = dictionary.loads;
  const columns: Column[] = [
    { key: "date", label: copy.pickup }, { key: "broker", label: copy.broker },
    { key: "loadedMiles", label: copy.loaded, numeric: true },
    { key: "deadheadMiles", label: copy.deadheadShort, numeric: true },
    { key: "totalMiles", label: copy.totalMilesShort, numeric: true },
    { key: "grossRate", label: copy.rate, numeric: true },
    { key: "ratePerLoaded", label: copy.perLoaded, numeric: true },
    { key: "ratePerTotal", label: copy.perTotal, numeric: true },
    { key: "expenses", label: copy.directTripCosts, numeric: true },
    { key: "profit", label: copy.contributionProfit, numeric: true },
    { key: "profitPerMile", label: copy.contributionPerMile, numeric: true },
    { key: "rating", label: copy.rating },
    { key: "factoring", label: copy.factoring },
  ];
  // Only worth a line on the row once there is more than one unit it could
  // have been.
  const showTruck = trucks.length > 1;
  const truckName = (id: string) => trucks.find((t) => t.id === id)?.name ?? copy.unknownTruck;
  const router = useRouter();
  const [hidden, setHidden] = React.useState<string[]>([]);
  React.useEffect(() => setHidden(readHiddenColumns()), []);
  const visibleColumns = React.useMemo(
    () => DETAILED_COLUMNS.filter((column) => !hidden.includes(column.key)),
    [hidden],
  );
  const shows = (key: string) => !hidden.includes(key);
  const toggleColumn = (key: string, visible: boolean) => {
    const next = visible ? hidden.filter((row) => row !== key) : [...hidden, key];
    setHidden(next);
    writeHiddenColumns(next);
  };
  const resize = useSheetColumns({
    storageKey: "onroadbooks:loads:columns:sheet:v1",
    columns: DETAILED_COLUMNS,
  });
  const sheetWidth = resize.totalWidth(visibleColumns.map((column) => column.key)) || 1;
  // Narrower than ~88% of the default widths, numbers start being cut; past
  // that point the table scrolls instead. A laptop card (~1,000px) fits.
  const sheetMinWidth = Math.round(visibleColumns.reduce((total, column) => total + column.width, 0) * 0.88);
  const [search, setSearch] = React.useState("");
  const [broker, setBroker] = React.useState("all");
  const [rating, setRating] = React.useState("all");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [sort, setSort] = React.useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "date",
    dir: "desc",
  });

  const filtered = React.useMemo(() => {
    const query = search.trim().toLowerCase();

    const rows = loads.filter((load) => {
      if (broker !== "all" && load.broker !== broker) return false;
      if (rating !== "all" && load.metrics.rating !== rating) return false;
      if (from && load.date < from) return false;
      if (to && load.date > to) return false;
      if (!query) return true;

      return [
        load.originCity,
        load.originState,
        load.destinationCity,
        load.destinationState,
        load.broker ?? "",
        load.loadNumber ?? "",
        load.commodity ?? "",
        equipmentTypeLabel(load.equipmentType, locale),
        loadCapacityLabel(load.loadCapacity, locale),
        load.notes ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });

    return rows.sort((a, b) => {
      const av = valueFor(a, sort.key);
      const bv = valueFor(b, sort.key);
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [loads, search, broker, rating, from, to, sort, locale]);

  const totals = React.useMemo(
    () =>
      filtered.reduce(
        (acc, load) => ({
          loaded: acc.loaded + load.loadedMiles,
          deadhead: acc.deadhead + load.deadheadMiles,
          total: acc.total + load.metrics.totalMiles,
          rate: acc.rate + loadRevenue(load),
          expenses: acc.expenses + load.metrics.tripExpenses,
          profit: acc.profit + load.metrics.tripProfit,
        }),
        { loaded: 0, deadhead: 0, total: 0, rate: 0, expenses: 0, profit: 0 },
      ),
    [filtered],
  );
  const factoringTotals = React.useMemo(
    () => ({
      uses: filtered.filter((load) => load.factoringFee > 0 || load.factoringPaidDate).length,
      paid: filtered.filter((load) => load.factoringPaidDate).length,
    }),
    [filtered],
  );

  const hasFilters =
    search !== "" ||
    broker !== "all" ||
    rating !== "all" ||
    from !== "" ||
    to !== "";

  function toggleSort(key: SortKey) {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "date" || key === "broker" ? "asc" : "desc" },
    );
  }

  function clearFilters() {
    setSearch("");
    setBroker("all");
    setRating("all");
    setFrom("");
    setTo("");
  }

  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-2.5">
        <div className="relative min-w-[11.25rem] flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={copy.searchPlaceholder}
            className="pl-7"
            aria-label={copy.searchLoads}
          />
        </div>

        <Select value={broker} onValueChange={setBroker}>
          <SelectTrigger className="w-[12.5rem]" aria-label={copy.filterBroker}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{copy.allBrokers}</SelectItem>
            {brokers.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {!simple ? <>
        <Select value={rating} onValueChange={setRating}>
          <SelectTrigger className="w-[9.5rem]" aria-label={copy.filterRating}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{copy.allRatings}</SelectItem>
            <SelectItem value="GREAT">{copy.great}</SelectItem>
            <SelectItem value="GOOD">{copy.good}</SelectItem>
            <SelectItem value="MARGINAL">{copy.marginal}</SelectItem>
            <SelectItem value="BAD">{copy.bad}</SelectItem>
          </SelectContent>
        </Select>

        <div className="flex items-center gap-1">
          <Input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="w-[9.5rem]"
            aria-label={copy.fromDate}
          />
          <span className="text-xs text-muted-foreground">{copy.to}</span>
          <Input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="w-[9.5rem]"
            aria-label={copy.toDate}
          />
        </div>

        </> : null}

        {hasFilters ? (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            <X />
            {copy.clear}
          </Button>
        ) : null}

        <span className="ml-auto whitespace-nowrap text-2xs text-muted-foreground tnum">
          {interpolate(copy.shownLoads, { shown: filtered.length, total: loads.length })}
        </span>

        {!simple ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <Columns3 />
                {copy.columnsButton}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {columns.filter((column) => column.key !== "date").map((column) => (
                <DropdownMenuCheckboxItem
                  key={column.key}
                  checked={shows(column.key)}
                  onCheckedChange={(checked) => toggleColumn(column.key, checked === true)}
                  onSelect={(event) => event.preventDefault()}
                >
                  {column.label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Package}
          title={hasFilters ? copy.noMatch : copy.noLoadsYet}
          description={
            hasFilters
              ? copy.widenFilters
              : (emptyDescription ??
                copy.firstLoad)
          }
          action={
            hasFilters ? (
              <Button variant="outline" size="sm" onClick={clearFilters}>
                {copy.clearFilters}
              </Button>
            ) : (
              <LoadFormDialog
                brokers={brokers}
                brokerContacts={brokerContacts}
                trucks={trucks}
                drivers={drivers}
                defaultTruckId={defaultTruckId}
                defaultDate={defaultDate}
                ratingThresholds={ratingThresholds}
              />
            )
          }
        />
      ) : simple ? (
        <>
          <SimpleLoadCards loads={filtered} trucks={trucks} totals={totals} />
          <TableWrapper className="hidden sm:block">
            <Table>
              <TableHeader><TableRow>
                <TableHead>{copy.pickup}</TableHead>
                <TableHead>{dictionary.dashboard.route}</TableHead>
                <TableHead className="text-right">{copy.rate}</TableHead>
                <TableHead className="text-right">{dictionary.viewMode.tripProfit}</TableHead>
              </TableRow></TableHeader>
              <TableBody>{filtered.map((load) => (
                <TableRow key={load.id} className="cursor-pointer" onClick={() => router.push(`/loads/${load.id}`)}>
                  <TableCell className="text-muted-foreground">{formatLocaleDate(load.date, locale, "short")}</TableCell>
                  <TableCell className="whitespace-normal min-w-40">
                    <Link href={`/loads/${load.id}`} onClick={(event) => event.stopPropagation()} className="rounded-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {formatLoadReference(load.loadNumber) ? <span className="block font-semibold tnum">{formatLoadReference(load.loadNumber)}</span> : null}
                      <span className={formatLoadReference(load.loadNumber) ? "block text-sm font-normal" : undefined}>{loadRoute(load)}</span>
                    </Link>
                    <span className="mt-1 block text-xs text-muted-foreground">{[load.broker, showTruck ? truckName(load.truckId) : null].filter(Boolean).join(" · ")}</span>
                  </TableCell>
                  <TableCell className="text-right font-medium tnum">{formatMoney(loadRevenue(load))}{load.detentionPay ? <span className="block text-2xs font-normal text-muted-foreground">{interpolate(copy.inclDetention, { amount: formatMoney(load.detentionPay) })}</span> : null}</TableCell>
                  <TableCell className={cn("text-right font-medium tnum", load.metrics.tripProfit >= 0 ? "text-pos" : "text-neg")}>{formatMoney(load.metrics.tripProfit)}</TableCell>
                </TableRow>
              ))}</TableBody>
              <TableFooter><TableRow>
                <TableCell colSpan={2}>{copy.totals}</TableCell>
                <TableCell className="text-right tnum">{formatMoney(totals.rate)}</TableCell>
                <TableCell className={cn("text-right tnum", totals.profit >= 0 ? "text-pos" : "text-neg")}>{formatMoney(totals.profit)}</TableCell>
              </TableRow></TableFooter>
            </Table>
          </TableWrapper>
        </>
      ) : (
        <TableWrapper>
          <Table
            // Always exactly the card's width: the set widths are shared out
            // in proportion, wider or narrower. It scrolls sideways only on a
            // card too narrow for the numbers (sheetMinWidth).
            className="table-fixed [&_td]:overflow-hidden [&_td]:text-ellipsis"
            style={{ width: "100%", minWidth: sheetMinWidth }}
          >
            <colgroup>
              {/* Percentages, not px: a fixed table can never be narrower
                  than the sum of px column widths. */}
              {visibleColumns.map((column) => (
                <col key={column.key} style={{ width: `${(resize.widthOf(column.key) / sheetWidth) * 100}%` }} />
              ))}
            </colgroup>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {columns.filter((column) => shows(column.key)).map((column, index, shown) => {
                  const active = sort.key === column.key;
                  const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ChevronUp : ChevronDown;
                  return (
                    <TableHead
                      key={column.key}
                      className={cn("relative", column.numeric && "text-right", column.className)}
                      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(column.key)}
                        className={cn(
                          "inline-flex max-w-full items-center gap-1 rounded-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active && "text-foreground",
                          column.numeric && "flex-row-reverse",
                        )}
                      >
                        <span className="truncate" title={column.label}>{column.label}</span>
                        {active ? <Icon className="size-3 shrink-0 opacity-60" /> : null}
                      </button>
                      <SheetResizeHandle
                        state={resize}
                        columnKey={column.key}
                        label={copy.resizeColumn}
                        last={index === shown.length - 1}
                      />
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>

            <TableBody>
              {filtered.map((load) => (
                <TableRow
                  key={load.id}
                  className="group cursor-pointer"
                  onClick={() => router.push(`/loads/${load.id}`)}
                >
                  <TableCell className="whitespace-normal py-2 text-muted-foreground">
                    {/* Date above, route below: the route wraps to the column
                        width the owner chose instead of being cut off. */}
                    <Link
                      href={`/loads/${load.id}`}
                      onClick={(event) => event.stopPropagation()}
                      className="block rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      title={loadRoute(load)}
                    >
                      <span className="block text-2xs group-hover:text-foreground">
                        {formatLocaleDate(load.date, locale, "short")}
                        {showTruck ? ` · ${truckName(load.truckId)}` : ""}
                      </span>
                      <span className="line-clamp-2 break-words text-foreground group-hover:underline">
                        {loadRoute(load)}
                      </span>
                    </Link>
                  </TableCell>
                  {shows("broker") ? (
                    <TableCell className="text-muted-foreground">
                      <span className="block truncate">{load.broker ?? "--"}</span>
                      {load.commodity ? (
                        <span className="block truncate text-2xs text-muted-foreground/80">{load.commodity}</span>
                      ) : null}
                    </TableCell>
                  ) : null}
                  {shows("loadedMiles") ? (
                    <TableCell className="text-right tnum">
                      {formatNumber(load.loadedMiles)}
                    </TableCell>
                  ) : null}
                  {shows("deadheadMiles") ? (
                    <TableCell
                      className={cn(
                        "text-right tnum",
                        isDeadheadElevated(load.metrics.deadheadPct, deadheadWarnPct)
                          ? "text-warn"
                          : "text-muted-foreground",
                      )}
                    >
                      {formatNumber(load.deadheadMiles)}
                    </TableCell>
                  ) : null}
                  {shows("totalMiles") ? (
                    <TableCell className="text-right tnum">
                      {formatNumber(load.metrics.totalMiles)}
                    </TableCell>
                  ) : null}
                  {shows("grossRate") ? (
                    <TableCell className="text-right tnum font-medium">
                      {formatMoney(loadRevenue(load))}
                      {load.detentionPay ? (
                        <span className="block truncate text-2xs font-normal text-muted-foreground">
                          {interpolate(copy.inclDetention, { amount: formatMoney(load.detentionPay) })}
                        </span>
                      ) : null}
                    </TableCell>
                  ) : null}
                  {shows("ratePerLoaded") ? (
                    <TableCell className="text-right tnum text-muted-foreground">
                      {formatRateValue(load.metrics.revenuePerLoadedMile)}
                    </TableCell>
                  ) : null}
                  {shows("ratePerTotal") ? (
                    <TableCell className="text-right tnum text-muted-foreground">
                      {formatRateValue(load.metrics.revenuePerTotalMile)}
                    </TableCell>
                  ) : null}
                  {shows("expenses") ? (
                    <TableCell className="text-right tnum text-neg">
                      {load.metrics.tripExpenses > 0
                        ? `-${formatMoney(load.metrics.tripExpenses)}`
                        : formatMoney(0)}
                    </TableCell>
                  ) : null}
                  {shows("profit") ? (
                    <TableCell
                      className={cn(
                        "text-right tnum font-medium",
                        load.metrics.tripProfit >= 0 ? "text-pos" : "text-neg",
                      )}
                    >
                      {formatMoney(load.metrics.tripProfit)}
                    </TableCell>
                  ) : null}
                  {shows("profitPerMile") ? (
                    <TableCell
                      className={cn(
                        "text-right tnum",
                        load.metrics.profitPerMile >= 0 ? "text-pos" : "text-neg",
                      )}
                    >
                      {formatRateValue(load.metrics.profitPerMile)}
                    </TableCell>
                  ) : null}
                  {shows("rating") ? (
                    <TableCell className="overflow-hidden">
                      <RatingBadge rating={load.metrics.rating} />
                    </TableCell>
                  ) : null}
                  {shows("factoring") ? (
                    <TableCell className="text-center">
                      <FactoringCheck
                        loadId={load.id}
                        paidDate={load.factoringPaidDate ?? null}
                        usesFactoring={load.factoringFee > 0}
                      />
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>

            <TableFooter>
              <TableRow className="hover:bg-transparent">
                <TableCell className="text-2xs uppercase tracking-wider text-muted-foreground">
                  {copy.totals}
                </TableCell>
                {shows("broker") ? (
                  <TableCell />
                ) : null}
                {shows("loadedMiles") ? (
                  <TableCell className="text-right tnum">{formatNumber(totals.loaded)}</TableCell>
                ) : null}
                {shows("deadheadMiles") ? (
                  <TableCell className="text-right tnum">{formatNumber(totals.deadhead)}</TableCell>
                ) : null}
                {shows("totalMiles") ? (
                  <TableCell className="text-right tnum">{formatNumber(totals.total)}</TableCell>
                ) : null}
                {shows("grossRate") ? (
                  <TableCell className="text-right tnum">{formatMoney(totals.rate)}</TableCell>
                ) : null}
                {shows("ratePerLoaded") ? (
                  <TableCell />
                ) : null}
                {shows("ratePerTotal") ? (
                  <TableCell />
                ) : null}
                {shows("expenses") ? (
                  <TableCell className="text-right tnum text-neg">
                    {totals.expenses > 0 ? `-${formatMoney(totals.expenses)}` : formatMoney(0)}
                  </TableCell>
                ) : null}
                {shows("profit") ? (
                  <TableCell
                    className={cn(
                      "text-right tnum",
                      totals.profit >= 0 ? "text-pos" : "text-neg",
                    )}
                  >
                    {formatMoney(totals.profit)}
                  </TableCell>
                ) : null}
                {shows("profitPerMile") ? (
                  <TableCell className="text-right tnum">
                    {formatRateValue(div(totals.profit, totals.total))}
                  </TableCell>
                ) : null}
                {shows("rating") ? (
                  <TableCell />
                ) : null}
                {shows("factoring") ? (
                  <TableCell className="text-center text-2xs tnum text-muted-foreground">
                    {factoringTotals.uses > 0 ? `${factoringTotals.paid}/${factoringTotals.uses}` : null}
                  </TableCell>
                ) : null}
              </TableRow>
            </TableFooter>
          </Table>
        </TableWrapper>
      )}
    </div>
  );
}
