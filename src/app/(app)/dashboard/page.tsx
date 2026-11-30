import { brokerContactNames } from "@/lib/broker-contacts";
import { buildLoadEstimator } from "@/lib/load-estimates";
import { brokerNames as savedBrokerNames } from "@/lib/brokers";
import type { Metadata } from "next";
import Link from "next/link";
import { Calculator, Route } from "lucide-react";

import { ModeView, ViewModeToggle } from "@/components/shared/view-mode";
import { SimpleOverview } from "@/components/dashboard/simple-overview";
import { RevenueExpenseChart } from "@/components/charts/revenue-expense-chart";
import { BestWorstLoads } from "@/components/cockpit/best-worst-loads";
import { BrokerPanel } from "@/components/cockpit/broker-panel";
import { CostPerMileCard } from "@/components/cockpit/cost-per-mile-card";
import { DeadheadMonitor } from "@/components/cockpit/deadhead-monitor";
import { EmptyCockpit } from "@/components/cockpit/empty-cockpit";
import { GoalProgressCard } from "@/components/cockpit/goal-progress-card";
import { HeroMetrics } from "@/components/cockpit/hero-metrics";
import { InsightsPanel } from "@/components/cockpit/insights-panel";
import { LanePanel } from "@/components/cockpit/lane-panel";
import { MoneyFlow } from "@/components/cockpit/money-flow";
import { MoneyViewSwitch, moneyViewFromSearchParams } from "@/components/cockpit/money-view-switch";
import { ProfitSplitCard } from "@/components/cockpit/profit-split-card";
import { calculateProfitSplit } from "@/lib/finance/profit-split";
import { ReservesPanel } from "@/components/cockpit/reserves-panel";
import { Section } from "@/components/cockpit/section";
import { PlanningCard } from "@/components/cockpit/planning-card";
import { TruckHealthPanel } from "@/components/cockpit/truck-health-panel";
import { WorkedDaysCard } from "@/components/cockpit/worked-days-card";
import { MiniStat } from "@/components/dashboard/mini-stat";
import { PeriodControls } from "@/components/dashboard/period-controls";
import { RecentLoads } from "@/components/dashboard/recent-loads";
import { ExpenseFormDialog } from "@/components/expenses/expense-form-dialog";
import { LoadFormDialog } from "@/components/loads/load-form-dialog";
import { PageHeader } from "@/components/shared/page-header";
import {
  ActionableProblemList,
} from "@/components/shared/actionable-problem";
import { PlanGate } from "@/components/shared/plan-gate";
import { DashboardSubscriptionStatus } from "@/components/subscription/dashboard-subscription-status";
import { TruckSwitcher } from "@/components/fleet/truck-switcher";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireSession } from "@/lib/auth";
import {
  categoryTotals,
  expensesInPeriod,
  loadsInPeriod,
  pctChangeOrNull,
  roundMoney,
  thresholdsFromSettings,
  withMetricsAll,
} from "@/lib/calculations";
import { periodBuckets } from "@/lib/chart-data";
import { getDataset } from "@/lib/db";
import { latestFeeDefaults } from "@/lib/load-fees";
import { planAllows } from "@/lib/plans";
import {
  expensesForTruck,
  loadsForTruck,
  orderedTrucks,
  primaryTruck,
  truckById,
} from "@/lib/fleet";
import {
  bestAndWorst,
  buildCockpitInsights,
  calculateBrokerPerformance,
  buildFinancialSummary,
  calculateDeadheadCost,
  calculateGoalProgress,
  calculateLanePerformance,
  calculateMaintenanceHealth,
  calculateProjection,
  calculateReserveBalances,
  calculateTrueCostPerMile,
  calculateFinancialPlanning,
  trailingCostBasis,
  LANE_MIN_LOADS,
  reserveBalanceFor,
  scoreLoads,
  selectActionableFinancialProblems,
  selectOwnerMoneyPresentation,
} from "@/lib/finance";
import {
  formatMiles,
  formatMoneyCompact,
  formatNumber,
  formatPercent,
  formatRateValue,
} from "@/lib/formatters";
import { thresholdsFrom } from "@/lib/maintenance";
import { isOperatingExpense } from "@/lib/finance/terminology";
import {
  periodFromSearchParams,
  scopeQuery,
  truckFromSearchParams,
  type SearchParams,
} from "@/lib/period-params";
import { comparisonPeriod, defaultEntryDate, resolvePeriod, shiftMonth, todayISO } from "@/lib/periods";
import { roleCan } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { getWebDictionary } from "@/lib/i18n/dictionaries";
import { formatLocalePeriod } from "@/lib/i18n-format";
import { getAppLocale } from "@/lib/i18n-server";
import { workedDays } from "@/lib/worked-days";
import { driverPayForLoad } from "@/lib/finance/load-days";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getAppLocale();
  return { title: getWebDictionary(locale).dashboard.metadataTitle };
}

/**
 * THE COCKPIT
 * ===========
 *
 * Read top to bottom, this page answers, in order:
 *
 *   Am I making money?              the hero band
 *   Where is my money?              the money flow
 *   What does a mile cost, and am I on track?   business health
 *   How did revenue and costs change?         the daily chart
 *   Which loads were worth it?      load performance
 *   Who and where pays?             operations intelligence
 *   Am I saving enough?             reserves and truck health
 *   What changed?                   insights
 *
 * Every figure is recomputed from the rows dated inside the selected period.
 * Nothing is prorated, and no number on this page is calculated here -- the
 * page composes lib/finance, it does not do arithmetic.
 */
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const [session, locale] = await Promise.all([requireSession(), getAppLocale()]);
  const dictionary = getWebDictionary(locale);
  const copy = dictionary.dashboard;
  const role = session.role ?? "VIEWER";
  const ownerPlanning = roleCan(role, "manage_owner_finances");
  const dataset = await getDataset(session.businessId);
  const period = periodFromSearchParams(params);
  const periodDisplayLabel = formatLocalePeriod(period, locale);

  const {
    loads: allLoads,
    expenses: allExpenses,
    settings,
    goals,
    trucks,
    maintenanceRecords,
    reserveAccounts,
    reserveTransactions,
    drivers,
    paymentEvents,
    financialObligations,
  } = dataset;

  // PeriodControls sends the browser's calendar date for "Today", so that
  // period is authoritative; otherwise fall back to the server's date.
  const today = period.key === "today" ? period.start : todayISO();
  // Like for like: a quarter or year still in progress is compared with the
  // same number of days of the previous one, not the whole of it.
  const prior = comparisonPeriod(period, today);

  // Scope. Null means the whole fleet; a truck id narrows every figure below
  // to that unit's own loads and its own direct costs.
  const truckId = truckFromSearchParams(params, trucks);
  const loads = truckId ? loadsForTruck(allLoads, truckId) : allLoads;
  const expenses = truckId ? expensesForTruck(allExpenses, truckId) : allExpenses;

  const ratingThresholds = thresholdsFromSettings(settings);
  const summary = buildFinancialSummary(
    loads,
    expenses,
    paymentEvents,
    period,
    settings,
    reserveAccounts,
  );
  const priorSummary = buildFinancialSummary(
    loads,
    expenses,
    paymentEvents,
    prior,
    settings,
    reserveAccounts,
  );

  const ownerPay = summary;

  // The cockpit is the decision layer. Without it the dashboard is still the
  // whole ledger -- revenue, profit, miles, what a mile cost, the chart and
  // the loads -- and the panels that answer "what should I do next" are
  // replaced by one panel that says where they live.
  const cockpit = planAllows(dataset.subscription, "cockpit");

  const periodLoads = scoreLoads(
    withMetricsAll(loadsInPeriod(loads, period), ratingThresholds, expenses, buildLoadEstimator(dataset, today)),
    ratingThresholds,
    settings.deadheadWarnPct,
  );
  const periodExpenses = expensesInPeriod(expenses, period);
  const categories = categoryTotals(periodExpenses.filter(isOperatingExpense), settings);
  // A second reading of the same money: pay every business bill first, then
  // share what is left. Owner-only, like Safe to Pay; the current view stays
  // the default and is untouched.
  const canSplit = cockpit && ownerPlanning;
  const moneyView = canSplit ? moneyViewFromSearchParams(params) : "current";
  const profitSplitLines = settings.profitSplit ?? [];
  const profitSplit = moneyView === "split"
    ? calculateProfitSplit({ ...summary, categories, lines: profitSplitLines })
    : null;
  const profitSplitCard = profitSplit ? (
    <ProfitSplitCard
      split={profitSplit}
      lines={profitSplitLines}
      periodLabel={periodDisplayLabel}
      canEdit={ownerPlanning}
      copy={dictionary.profitSplit}
      className="min-w-0"
    />
  ) : null;
  const costBasis = calculateTrueCostPerMile(loads, expenses, period, settings, period.label);
  const deadhead = calculateDeadheadCost(summary, costBasis, settings, goals.maxDeadheadPct);
  const goalProgress = calculateGoalProgress(summary, goals, period);
  const projection = calculateProjection(summary, period, goals, today);
  const planning = calculateFinancialPlanning(
    goals,
    trailingCostBasis(loads, expenses, settings, today),
    truckId
      ? financialObligations.filter((obligation) => obligation.truckId === truckId)
      : financialObligations,
  );

  const brokers = calculateBrokerPerformance(periodLoads, ratingThresholds);
  const lanes = calculateLanePerformance(periodLoads, ratingThresholds);
  const { best, worst } = bestAndWorst(periodLoads);

  const balances = ownerPlanning
    ? calculateReserveBalances(reserveAccounts, reserveTransactions, period)
    : [];
  const moneyPresentation = selectOwnerMoneyPresentation({
    ...summary,
    reserveTotal: cockpit && ownerPlanning ? summary.reserveTotal : null,
    safeToPay: cockpit && ownerPlanning ? summary.safeToPay : null,
  });
  const actionableProblems = selectActionableFinancialProblems({
    unallocatedDebtService: ownerPlanning ? summary.unallocatedDebtService : 0,
  });
  const maintenanceReserve = reserveBalanceFor(balances, "MAINTENANCE");
  // Health is reported for one unit at a time, because "miles remaining" is a
  // fact about a specific odometer.
  const healthTruck = truckById(trucks, truckId) ?? primaryTruck(trucks);
  const maintenance = calculateMaintenanceHealth(
    maintenanceRecords.filter((record) => record.truckId === healthTruck.id),
    healthTruck,
    today,
    thresholdsFrom(settings),
    maintenanceReserve?.balance ?? 0,
    locale,
  );

  const insights = buildCockpitInsights({
    period: { ...period, label: periodDisplayLabel },
    summary,
    previous: priorSummary,
    previousLabel: formatLocalePeriod(prior, locale),
    categories,
    costBasis,
    deadhead,
    ownerPay,
    goals,
    projection,
    brokers,
    lanes,
    maintenance,
    includeOwnerPlanning: ownerPlanning,
    includeCockpit: cockpit,
    locale,
  });

  const buckets = periodBuckets(loads, expenses, period);
  // The days-worked calendar can be paged month by month on its own
  // (?days=YYYY-MM); without it, it follows the dashboard period.
  const daysParam = typeof params.days === "string" && /^\d{4}-\d{2}$/.test(params.days) ? params.days : null;
  const daysRange = daysParam ? resolvePeriod(daysParam, "full", { today }) : period;
  const daysWorked = workedDays(loads, daysRange, today);
  const daysLoads = daysParam
    ? withMetricsAll(loadsInPeriod(loads, daysRange), ratingThresholds, expenses, buildLoadEstimator(dataset, today))
    : periodLoads;
  // Profit after trip costs and driver pay, as the load page's per-day view counts it.
  const workedDaysProfit = roundMoney(daysLoads.reduce((total, load) => total + load.metrics.tripProfit - driverPayForLoad(load, drivers), 0));
  const query = scopeQuery(period, truckId);
  const daysHref = (month: string) => `/dashboard?${query}&days=${month}`;
  const daysNav = {
    label: formatLocalePeriod(daysRange, locale),
    previousHref: daysHref(shiftMonth(daysRange.start.slice(0, 7), -1)),
    nextHref: daysHref(shiftMonth(daysRange.end.slice(0, 7), 1)),
  };
  const brokerNames = savedBrokerNames(loads, dataset.brokers);
  const hasLedgerHistory = allLoads.length > 0 || allExpenses.length > 0;

  const loadAction = roleCan(role, "manage_loads") ? (
    <LoadFormDialog
      brokers={brokerNames}
      brokerContacts={brokerContactNames(loads, dataset.brokers)}
      trucks={trucks}
      drivers={drivers}
      defaultTruckId={truckId}
      defaultDate={defaultEntryDate(period)}
      ratingThresholds={ratingThresholds}
      feeDefaults={latestFeeDefaults(loads)}
    />
  ) : null;
  const expenseAction = roleCan(role, "manage_expenses") ? (
    <ExpenseFormDialog
      defaultDate={defaultEntryDate(period)}
      loads={periodLoads}
      trucks={trucks}
      defaultTruckId={truckId}
    />
  ) : null;
  const subscriptionStatus = (
    <DashboardSubscriptionStatus
      subscription={dataset.subscription}
      today={today}
      canManage={role === "OWNER"}
      locale={locale}
    />
  );

  if (!hasLedgerHistory) {
    return (
      <div className="space-y-5 p-4 lg:p-6">
        <PageHeader
          title={copy.title}
          description={copy.description}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link href="/calculator">
                <Calculator className="size-4" />
                {copy.loadCalculator}
              </Link>
            </Button>
          }
        />
        {subscriptionStatus}
        <ViewModeToggle />
        <EmptyCockpit
          businessName={dataset.business.name}
          loadAction={loadAction}
          expenseAction={expenseAction}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5 p-4 lg:p-6">
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/calculator">
                <Calculator className="size-4" />
                {copy.loadCalculator}
              </Link>
            </Button>
            {expenseAction}
            {loadAction}
          </>
        }
      />
      {subscriptionStatus}

      <div className="flex flex-wrap items-center gap-2">
        <PeriodControls period={period} />
        <TruckSwitcher trucks={orderedTrucks(trucks)} selectedId={truckId} />
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {canSplit ? <MoneyViewSwitch params={params} active={moneyView} copy={dictionary.profitSplit} /> : null}
          <ViewModeToggle />
        </div>
      </div>


      <ActionableProblemList problems={actionableProblems} />


      <ModeView simple={
        <>
          <SimpleOverview summary={summary} presentation={moneyPresentation} dictionary={dictionary} showOwnerPlanning={ownerPlanning} />
          {profitSplitCard}
          <RecentLoads loads={periodLoads.slice(0, 8)} simple />
          <p className="text-xs text-muted-foreground">{dictionary.viewMode.tripProfitHint}</p>
        </>
      }>
        {/* ---- The bottom line ------------------------------------------- */}
        <Section
          title={copy.bottomLine}
          description={`${periodDisplayLabel} · ${summary.loadCount} ${summary.loadCount === 1 ? copy.load : copy.loads} · ${formatMiles(summary.totalMiles)}`}
        >
          <HeroMetrics
            summary={summary}
            presentation={moneyPresentation}
            previousLabel={prior.shortLabel}
            deltas={{
              revenue: pctChangeOrNull(summary.bookedRevenue, priorSummary.bookedRevenue),
              profit: pctChangeOrNull(summary.operatingProfit, priorSummary.operatingProfit),
              profitPerMile: pctChangeOrNull(summary.profitPerMile, priorSummary.profitPerMile),
            }}
            showOwnerPlanning={ownerPlanning}
          />
          {ownerPlanning && !cockpit ? (
            <PlanGate
              capability="cockpit"
              what={copy.cockpitGate}
            />
          ) : null}
        </Section>

        {/* ---- Money flow (or the profit-split perspective) -------------- */}
        {profitSplitCard ?? (
          <MoneyFlow
            ownerPay={ownerPay}
            categories={categories}
            periodLabel={periodDisplayLabel}
            showOwnerPlanning={ownerPlanning}
            locale={locale}
            copy={copy}
            className="min-w-0"
          />
        )}

        {/* ---- Business health -------------------------------------------- */}
        <Section
          title={copy.businessHealth}
          description={copy.healthDescription}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <MiniStat label={copy.totalMiles} value={formatNumber(summary.totalMiles)} sub="mi" />
            <MiniStat label={copy.loadedMiles} value={formatNumber(summary.loadedMiles)} sub="mi" />
            <MiniStat
              label={copy.deadheadMiles}
              value={formatNumber(summary.deadheadMiles)}
              sub={formatPercent(summary.deadheadPct)}
              tone={deadhead.elevated ? "warning" : "neutral"}
            />
            <MiniStat
              label={copy.actualCostMile}
              value={costBasis.sufficient ? formatRateValue(costBasis.trueCostPerMile) : "—"}
              sub={copy.actualNotProrated}
              tone="negative"
            />
            <MiniStat
              label={copy.revenueMile}
              value={formatRateValue(summary.revenuePerMile)}
              sub={copy.allMiles}
              tone="info"
            />
            <MiniStat
              label={copy.loadsCompleted}
              value={formatNumber(summary.loadCount)}
              sub={`${formatMoneyCompact(summary.collectedRevenue)} ${copy.collected}`}
              tone="neutral"
            />
          </div>

          <div className="grid gap-3 lg:grid-cols-3">
            <CostPerMileCard
              cost={costBasis}
              revenuePerMile={summary.revenuePerMile}
              href={`/analytics/cost-per-mile?${query}`}
              className="min-w-0"
            />
            {cockpit ? (
              <GoalProgressCard
                goals={goalProgress}
                projection={projection}
                periodLabel={periodDisplayLabel}
                className="min-w-0"
              />
            ) : null}
            {cockpit ? <DeadheadMonitor report={deadhead} className="min-w-0" /> : null}
            {cockpit ? <PlanningCard planning={planning} /> : null}
          </div>
        </Section>

        {/* ---- Days worked ------------------------------------------------- */}
        <Section title={copy.daysWorkedTitle} description={daysNav.label}>
          <WorkedDaysCard report={daysWorked} profit={workedDaysProfit} nav={daysNav} />
        </Section>

        {/* ---- Revenue and expenses ---------------------------------------- */}
        <Section title={copy.moneyWent} description={periodDisplayLabel}>
            <Card className="min-w-0">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Route className="size-3.5 text-muted-foreground" />
                  <CardTitle>{copy.earnedVsExpenses}</CardTitle>
                </div>
                <span className="text-2xs text-muted-foreground">
                  {period.days > 62 ? copy.byMonth : copy.byDay}
                </span>
              </CardHeader>
              <CardContent className="px-2 py-3">
                <RevenueExpenseChart data={buckets} />
              </CardContent>
            </Card>
        </Section>

        {/* ---- Load performance ------------------------------------------- */}
        <Section
          title={copy.loadPerformance}
          description={copy.loadPerformanceDescription}
        >
          <BestWorstLoads
            best={best}
            worst={worst}
            periodQuery={query}
            periodLabel={periodDisplayLabel}
          />
          <RecentLoads loads={periodLoads.slice(0, 8)} />
        </Section>

        {/* ---- Operations intelligence ------------------------------------ */}
        {cockpit ? (
          <Section title={copy.operations} description={copy.operationsDescription}>
            <div className="grid gap-3 lg:grid-cols-2">
              <BrokerPanel
                brokers={brokers}
                href={`/analytics/brokers?${query}`}
                className="min-w-0"
              />
              <LanePanel
                lanes={lanes}
                minLoads={LANE_MIN_LOADS}
                href={`/analytics/lanes?${query}`}
                className="min-w-0"
              />
            </div>
          </Section>
        ) : null}

        {/* ---- Reserves and the truck ------------------------------------- */}
        <Section
          title={ownerPlanning ? copy.reservesTruck : copy.truckCondition}
          description={ownerPlanning ? copy.reservesDescription : copy.conditionDescription}
        >
          <div className="grid gap-3 lg:grid-cols-2">
            {cockpit && ownerPlanning ? (
              <ReservesPanel
                balances={balances}
                planned={ownerPay.reserves}
                periodLabel={periodDisplayLabel}
                className="min-w-0"
              />
            ) : null}
            <TruckHealthPanel
              health={maintenance}
              showReserve={ownerPlanning}
              className={cn("min-w-0", !ownerPlanning && "lg:col-span-2")}
            />
          </div>
        </Section>

        {/* ---- Insights ---------------------------------------------------- */}
        <Section
          title={copy.insights}
          description={copy.insightsDescription}
        >
          <InsightsPanel insights={insights} />
        </Section>
      </ModeView>
    </div>
  );
}
