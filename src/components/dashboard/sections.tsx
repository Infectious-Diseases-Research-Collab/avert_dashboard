"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Card, CollapsibleCard, SectionTitle, StatCard, EmptyState, fmtPct } from "@/components/ui";
import {
  MultiLine,
  MultiBar,
  MiniBar,
  MiniLine,
  ChartLegend,
  BandLegend,
  seriesMax,
  PALETTE,
  cycleColor,
} from "@/components/charts";
import { SiteMap } from "@/components/SiteMap";
import {
  DemographicsTable,
  MatchingTable,
  ConcordanceTable,
  VerificationParticipantsTable,
  DataQualityTable,
  DataQualityAuditTable,
  CorrectionsTable,
} from "@/components/dashboard/tables";
import {
  computeKpis,
  weeklyTrends,
  enrollmentByFacility,
  enrollmentTrendsBySite,
  enrollmentByVillage,
  pickTrendGranularity,
  ageDistribution,
  demographics,
  matchingStats,
  doseDistribution,
  coverageByWeek,
  coverageByAge,
  ageAtVaccination,
  timeSinceLastDose,
  timeBetweenDoses,
  concordance,
  microscopyCoverage,
  microscopyProgressByWeek,
  predictiveValuesOverTime,
  parasiteDensityByRdt,
  verificationSummary,
  verificationCandidates,
  cumulativeTrends,
  positivityTrends,
  positivityBySite,
  toCumulative,
  withTargetColumns,
  studyStartKey,
  studyEndKey,
  siteProgress,
  DAILY_TARGETS,
  SITE_WEEKLY_CASE_TARGET,
  SMC_ROUNDS,
  type TestType,
  type AgeDistributionBy,
  type TrendGranularity,
} from "@/lib/metrics";
import type {
  AppliedCorrection,
  Country,
  Enrollee,
  Facility,
  DataQualityIssue,
  DataQualityAuditEntry,
} from "@/lib/types";

interface SectionProps {
  enrollees: Enrollee[];
  testType: TestType;
  /** Current country filter. */
  country: Country;
  /** Facilities visible under the current country filter (carries coordinates). */
  facilities: Facility[];
  facilityNames: Map<string, string>;
  villageNames: Map<string, string>;
  completedBarcodes: Set<string>;
  /** uniqueids a clinic has decided don't need a vaccine-coverage visit. */
  waivedVerification: Set<string>;
  issues: DataQualityIssue[];
  auditLog: DataQualityAuditEntry[];
  /** Corrections applied centrally in avert_data, shown read-only. */
  corrections: AppliedCorrection[];
  downloadQuery: string;
  /** True when the facility filter has a specific site selected (not "all"). */
  siteSelected: boolean;
  /** mrc code of that site, or null when viewing all sites. */
  selectedMrc: string | null;
  /** Date through which every lab smear has been read, for this country. */
  microscopyThrough: string | null;
}

// ---------------------------------------------------------------------------

export function OverviewSection({
  enrollees,
  testType,
  country,
  facilities,
  facilityNames,
  villageNames,
  siteSelected,
  selectedMrc,
}: SectionProps) {
  const t = useTranslations();
  const kpis = useMemo(() => computeKpis(enrollees, testType), [enrollees, testType]);
  const autoGranularity = useMemo(() => pickTrendGranularity(enrollees), [enrollees]);
  // This deliberately lives only in component state: a fresh page load always
  // returns to Auto, while staff can still inspect a longer period day by day.
  const [manualGranularity, setManualGranularity] = useState<TrendGranularity | null>(null);
  const granularity = manualGranularity ?? autoGranularity;
  const granularityBadge = (
    <span className="muted text-xs rounded-full border border-[var(--border)] px-2 py-0.5 whitespace-nowrap">
      {t(granularity === "day" ? "charts.dailyView" : "charts.weeklyView")}
    </span>
  );

  // Study day 1 = the earliest enrollment day in the visible data; target lines
  // are anchored to it.
  const smcBands = SMC_ROUNDS[country];
  const smcLegend = smcBands.length > 0 && <BandLegend label={t("charts.smcRounds")} />;
  const startKey = useMemo(() => studyStartKey(enrollees), [enrollees]);
  const endKey = useMemo(() => studyEndKey(enrollees), [enrollees]);

  const [trendMode, setTrendMode] = useState<"enrollment" | "cumulative" | "positivity">("enrollment");

  // Target lines are study-wide, so they're only drawn on the overall
  // (all-sites) charts — a single site's data has no target line.
  const mainTargets = useMemo(
    () => (siteSelected ? [] : DAILY_TARGETS[country]),
    [siteSelected, country],
  );
  const targetSeries = useMemo(
    () =>
      mainTargets.map((tg, i) => {
        const weekly = granularity === "week";
        const rate = weekly ? tg.perWeek : tg.perDay;
        const name =
          tg.label === "enrolled"
            ? t("charts.targetRate", { rate: tg.perDay })
            : t(tg.label === "casesPrimary" ? "charts.targetCasesPrimary" : "charts.targetCasesSecondary", {
                rate,
                period: t(weekly ? "charts.perWeek" : "charts.perDay"),
              });
        return { key: tg.key, name, color: i === 0 ? PALETTE.green : PALETTE.orange, dashed: true };
      }),
    [mainTargets, granularity, t],
  );

  const weekly = useMemo(() => weeklyTrends(enrollees, granularity), [enrollees, granularity]);
  const dailyWithTargets = useMemo(
    () => withTargetColumns(weekly, mainTargets, granularity, startKey, endKey, false),
    [weekly, mainTargets, granularity, startKey, endKey],
  );
  const cumulative = useMemo(
    () =>
      withTargetColumns(
        cumulativeTrends(enrollees, testType, granularity),
        mainTargets,
        granularity,
        startKey,
        endKey,
        true,
      ),
    [enrollees, testType, mainTargets, granularity, startKey, endKey],
  );
  const positivity = useMemo(
    () => positivityTrends(enrollees, testType, granularity),
    [enrollees, testType, granularity],
  );

  // Map: recent weekly case pace per site vs the per-site weekly goal.
  const progress = useMemo(
    () => siteProgress(enrollees, facilities, testType),
    [enrollees, facilities, testType],
  );

  const facilityCounts = useMemo(
    () => enrollmentByFacility(enrollees, testType, facilityNames),
    [enrollees, testType, facilityNames],
  );
  const trendsBySite = useMemo(
    () => enrollmentTrendsBySite(enrollees, testType, facilityNames, granularity),
    [enrollees, testType, facilityNames, granularity],
  );
  const siteSeries = useMemo(
    () => trendsBySite.sites.map((s, i) => ({ key: s.name, color: cycleColor(i) })),
    [trendsBySite],
  );
  const [trendView, setTrendView] = useState<"grid" | "line" | "stacked">("grid");
  const [siteMetric, setSiteMetric] = useState<"all" | "cases" | "cumulative" | "positivity">("all");
  // Stacking is only meaningful for the count metrics: cumulative totals would
  // double-count and percentages don't sum. Fall back to the line view.
  const stackable = siteMetric === "all" || siteMetric === "cases";
  const effectiveView = !stackable && trendView === "stacked" ? "line" : trendView;
  const siteNames = useMemo(() => trendsBySite.sites.map((s) => s.name), [trendsBySite]);
  const trendMax = useMemo(
    () => ({
      enrolled: seriesMax(trendsBySite.enrolled, siteNames),
      cases: seriesMax(trendsBySite.cases, siteNames),
      controls: seriesMax(trendsBySite.controls, siteNames),
    }),
    [trendsBySite, siteNames],
  );

  // Grid view: one stacked chart per site. Enrolled is exactly cases +
  // controls, so plotting all three separately drew the same information
  // twice; stack them instead and let the bar height carry the total.
  // Re-shape the three site-keyed row-sets into one {Cases, Controls} series
  // per site, joined on the bucket key (all three share the same buckets).
  const perSiteStacks = useMemo(() => {
    const controlsByWeek = new Map(trendsBySite.controls.map((r) => [String(r.week), r]));
    return trendsBySite.sites.map((site) => {
      const data = trendsBySite.cases.map((r) => ({
        week: String(r.week),
        Cases: (r[site.name] as number) || 0,
        Controls: (controlsByWeek.get(String(r.week))?.[site.name] as number) || 0,
      }));
      return {
        site,
        data,
        caseTotal: data.reduce((s, d) => s + d.Cases, 0),
        total: data.reduce((s, d) => s + d.Cases + d.Controls, 0),
      };
    });
  }, [trendsBySite]);

  // Shared domain across every cell so bar heights stay comparable site to site.
  const stackMax = useMemo(() => {
    let max = 0;
    for (const s of perSiteStacks) {
      for (const d of s.data) max = Math.max(max, d.Cases + d.Controls);
    }
    return max || 1;
  }, [perSiteStacks]);

  // Cases sit on the axis (first in the stack): baseline-anchored segments are
  // much easier to compare than floating ones, and cases are the scarce signal.
  const stackSeries = useMemo(
    () => [
      { key: "Cases", name: t("charts.casesSeries"), color: PALETTE.pos },
      { key: "Controls", name: t("charts.controlsSeries"), color: PALETTE.neg },
    ],
    [t],
  );

  // Per-site cumulative Enrolled — drives the full-width "line" view (one
  // line per site, comparing sites to each other). Cases/Controls aren't
  // added here: 11 sites x 3 metrics would be 33 overlaid lines, unreadable
  // in that layout. No target lines on per-site plots.
  const cumulativeBySite = useMemo(
    () => toCumulative(trendsBySite.enrolled, siteNames),
    [trendsBySite, siteNames],
  );
  const cumulativeMax = useMemo(
    () => seriesMax(cumulativeBySite, siteNames),
    [cumulativeBySite, siteNames],
  );

  // Per-site cumulative Enrolled/Cases/Controls, each keyed by week, for the
  // grid cells — one small multiple per site, mirroring the main Cumulative
  // chart's 3-line composition instead of just one metric in isolation.
  const cumulativeCasesBySite = useMemo(() => toCumulative(trendsBySite.cases, siteNames), [trendsBySite, siteNames]);
  const cumulativeControlsBySite = useMemo(
    () => toCumulative(trendsBySite.controls, siteNames),
    [trendsBySite, siteNames],
  );

  const positivityBySiteRows = useMemo(() => positivityBySite(trendsBySite), [trendsBySite]);

  /** Rows + series for whichever metric the by-site card is showing. */
  const siteMetricView = useMemo(() => {
    if (siteMetric === "cumulative") {
      return {
        rows: cumulativeBySite as unknown as Record<string, unknown>[],
        series: siteSeries,
        domainMax: cumulativeMax,
        percent: false,
      };
    }
    if (siteMetric === "positivity") {
      return {
        rows: positivityBySiteRows as unknown as Record<string, unknown>[],
        series: siteSeries,
        domainMax: 100,
        percent: true,
      };
    }
    return null;
  }, [siteMetric, cumulativeBySite, cumulativeMax, positivityBySiteRows, siteSeries]);
  const villages = useMemo(
    () => enrollmentByVillage(enrollees, testType, villageNames),
    [enrollees, testType, villageNames],
  );
  const [ageBy, setAgeBy] = useState<AgeDistributionBy>("sex");
  const ages = useMemo(
    () => ageDistribution(enrollees, ageBy, testType),
    [enrollees, ageBy, testType],
  );
  const demog = useMemo(() => demographics(enrollees, testType), [enrollees, testType]);
  const matching = useMemo(() => matchingStats(enrollees, testType), [enrollees, testType]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label={t("kpi.screened")} value={kpis.screened} accent={PALETTE.grey} />
        <StatCard label={t("kpi.enrolled")} value={kpis.enrolled} accent={PALETTE.primary} />
        <StatCard label={t("kpi.cases")} value={kpis.cases} accent={PALETTE.pos} />
        <StatCard label={t("kpi.controls")} value={kpis.controls} accent={PALETTE.neg} />
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2">
          <SectionTitle
            title={t(
              trendMode === "cumulative"
                ? "charts.cumulativeTrends"
                : trendMode === "positivity"
                  ? "charts.positivityTrends"
                  : granularity === "day"
                    ? "charts.dailyTrends"
                    : "charts.weeklyTrends",
            )}
            subtitle={t(
              trendMode === "cumulative"
                ? siteSelected
                  ? "charts.cumulativeTrendsSubSite"
                  : "charts.cumulativeTrendsSub"
                : trendMode === "positivity"
                  ? "charts.positivityTrendsSub"
                  : siteSelected
                    ? "charts.dailyTrendsSubSite"
                    : "charts.dailyTrendsSub",
            )}
            action={
              <div className="flex flex-wrap items-center justify-end gap-2">
                <div className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap">
                  <span className="muted text-xs">{t("charts.grouping")}</span>
                  <div className="inline-flex rounded-lg border border-[var(--border)] overflow-hidden">
                    {(["day", "week"] as const).map((value) => (
                      <button
                        key={value}
                        onClick={() => setManualGranularity(value)}
                        className={`px-3 py-1.5 ${
                          granularity === value
                            ? "bg-[var(--primary)] text-[var(--primary-fg)]"
                            : "hover:bg-[var(--surface-2)]"
                        }`}
                      >
                        {t(value === "day" ? "charts.daily" : "charts.weekly")}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="inline-flex rounded-lg border border-[var(--border)] overflow-hidden text-sm">
                  {(["enrollment", "cumulative", "positivity"] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => setTrendMode(m)}
                      className={`px-3 py-1.5 whitespace-nowrap ${
                        trendMode === m
                          ? "bg-[var(--primary)] text-[var(--primary-fg)]"
                          : "hover:bg-[var(--surface-2)]"
                      }`}
                    >
                      {t(
                        m === "enrollment"
                          ? "charts.modeEnrollment"
                          : m === "cumulative"
                            ? "charts.modeCumulative"
                            : "charts.modePositivity",
                      )}
                    </button>
                  ))}
                </div>
                {granularityBadge}
              </div>
            }
          />

          {trendMode === "enrollment" && (
            <MultiLine
              data={dailyWithTargets}
              xKey="week"
              dateX
              bands={smcBands}
              series={[
                { key: "Screened", name: t("kpi.screened"), color: PALETTE.grey },
                { key: "Enrolled", name: t("charts.enrolledSeries"), color: PALETTE.primary },
                // Only the lines for the selected case definition, so the
                // chart stays readable.
                ...(testType === "microscopy"
                  ? [
                      { key: "Micro+", name: t("charts.microPositive"), color: PALETTE.purple },
                      { key: "Micro-", name: t("charts.microNegative"), color: PALETTE.brown },
                    ]
                  : [
                      { key: "RDT+", name: t("charts.rdtPositive"), color: PALETTE.pos },
                      { key: "RDT-", name: t("charts.rdtNegative"), color: PALETTE.neg },
                    ]),
                ...targetSeries,
              ]}
            />
          )}

          {trendMode === "cumulative" && (
            <MultiLine
              data={cumulative}
              xKey="week"
              dateX
              bands={smcBands}
              series={[
                { key: "Enrolled", name: t("charts.enrolledSeries"), color: PALETTE.primary },
                { key: "Cases", name: t("charts.casesSeries"), color: PALETTE.pos },
                { key: "Controls", name: t("charts.controlsSeries"), color: PALETTE.neg },
                ...targetSeries,
              ]}
            />
          )}

          {trendMode === "positivity" && (
            <MultiLine
              data={positivity}
              xKey="week"
              dateX
              bands={smcBands}
              percent
              series={[
                { key: "Positivity", name: t("charts.positivitySeries"), color: PALETTE.pos },
              ]}
            />
          )}
          {smcLegend}
        </Card>

        <Card>
          <SectionTitle
            title={t("map.title")}
            subtitle={t("map.subtitle", { rate: SITE_WEEKLY_CASE_TARGET })}
          />
          <SiteMap sites={progress} highlightMrc={selectedMrc} />
        </Card>
      </div>

      {/* Enrollment by facility — all-sites view only (one bar per site). */}
      {!siteSelected && (
        <Card>
          <SectionTitle
            title={t("charts.enrollmentByFacility")}
            subtitle={t("charts.enrollmentByFacilitySub")}
          />
          <MultiBar
            data={facilityCounts as unknown as Record<string, unknown>[]}
            xKey="name"
            angledX
            series={[
              { key: "enrolled", name: t("charts.enrolledSeries"), color: PALETTE.primary },
              { key: "cases", name: t("charts.casesSeries"), color: PALETTE.pos },
              { key: "controls", name: t("charts.controlsSeries"), color: PALETTE.neg },
            ]}
          />
        </Card>
      )}

      {/* Enrollment trends by site — all-sites view only. */}
      {!siteSelected && siteSeries.length > 0 && (
        <Card>
          <SectionTitle
            title={t("charts.enrollmentTrendsBySite")}
            subtitle={t(
              siteMetric === "cumulative"
                ? "charts.enrollmentTrendsBySiteSubCumulative"
                : siteMetric === "positivity"
                  ? "charts.enrollmentTrendsBySiteSubPositivity"
                  : effectiveView === "grid"
                    ? siteMetric === "cases"
                      ? "charts.enrollmentTrendsBySiteSubGridCases"
                      : "charts.enrollmentTrendsBySiteSubGrid"
                    : effectiveView === "stacked"
                      ? "charts.enrollmentTrendsBySiteSubStacked"
                      : "charts.enrollmentTrendsBySiteSub",
            )}
            action={
              <div className="flex flex-wrap items-center justify-end gap-2">
                <div className="inline-flex rounded-lg border border-[var(--border)] overflow-hidden text-sm">
                  {(["all", "cases", "cumulative", "positivity"] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => setSiteMetric(m)}
                      className={`px-3 py-1.5 whitespace-nowrap ${
                        siteMetric === m
                          ? "bg-[var(--primary)] text-[var(--primary-fg)]"
                          : "hover:bg-[var(--surface-2)]"
                      }`}
                    >
                      {t(
                        m === "all"
                          ? "charts.gridAll"
                          : m === "cases"
                            ? "charts.gridCasesOnly"
                            : m === "cumulative"
                              ? "charts.modeCumulative"
                              : "charts.modePositivity",
                      )}
                    </button>
                  ))}
                </div>
                <div className="inline-flex rounded-lg border border-[var(--border)] overflow-hidden text-sm">
                  {(["grid", "line", "stacked"] as const)
                    // Stacking can't represent cumulative totals or percentages.
                    .filter((v) => v !== "stacked" || stackable)
                    .map((v) => (
                      <button
                        key={v}
                        onClick={() => setTrendView(v)}
                        className={`px-3 py-1.5 ${
                          effectiveView === v
                            ? "bg-[var(--primary)] text-[var(--primary-fg)]"
                            : "hover:bg-[var(--surface-2)]"
                        }`}
                      >
                        {t(
                          v === "grid" ? "charts.viewGrid" : v === "line" ? "charts.viewLine" : "charts.viewStacked",
                        )}
                      </button>
                    ))}
                </div>
                {granularityBadge}
              </div>
            }
          />

          {/* Cumulative / positivity: one full-width chart, all sites overlaid. */}
          {siteMetricView && effectiveView === "line" && (
            <>
              <MultiLine
                data={siteMetricView.rows}
                xKey="week"
                dateX
                percent={siteMetricView.percent}
                legend={false}
                series={siteMetricView.series}
                bands={smcBands}
              />
              <ChartLegend series={siteMetricView.series} />
            </>
          )}

          {!siteMetricView && effectiveView === "line" && (
            <>
              <div className="grid lg:grid-cols-3 gap-4">
                {(
                  [
                    [t("charts.enrolledSeries"), trendsBySite.enrolled],
                    [t("charts.casesSeries"), trendsBySite.cases],
                    [t("charts.controlsSeries"), trendsBySite.controls],
                  ] as const
                ).map(([label, data]) => (
                  <div key={label}>
                    <div className="muted text-xs font-medium mb-1">{label}</div>
                    <MultiLine
                      data={data}
                      xKey="week"
                      dateX
                      height={220}
                      legend={false}
                      series={siteSeries}
                      bands={smcBands}
                    />
                  </div>
                ))}
              </div>
              <ChartLegend series={siteSeries} />
            </>
          )}

          {effectiveView === "stacked" && (
            <>
              <div className="grid lg:grid-cols-3 gap-4">
                {(
                  [
                    [t("charts.enrolledSeries"), trendsBySite.enrolled],
                    [t("charts.casesSeries"), trendsBySite.cases],
                    [t("charts.controlsSeries"), trendsBySite.controls],
                  ] as const
                ).map(([label, data]) => (
                  <div key={label}>
                    <div className="muted text-xs font-medium mb-1">{label}</div>
                    <MultiBar
                      data={data as unknown as Record<string, unknown>[]}
                      xKey="week"
                      dateX
                      stacked
                      height={220}
                      legend={false}
                      series={siteSeries}
                      bands={smcBands}
                    />
                  </div>
                ))}
              </div>
              <ChartLegend series={siteSeries} />
            </>
          )}

          {effectiveView === "grid" && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2">
                {perSiteStacks.map(({ site, data, caseTotal, total }) => {
                  // Cumulative cells show all three metrics together, just like
                  // the main Cumulative chart — a single metric in isolation
                  // (e.g. Cases alone, often flat at 0) wasn't informative on
                  // its own. Positivity cells still read one column, since
                  // there's only one series to show.
                  const cumulativeRows =
                    siteMetric === "cumulative"
                      ? cumulativeBySite.map((r, i) => ({
                          week: r.week,
                          Enrolled: (r[site.name] as number) ?? 0,
                          Cases: (cumulativeCasesBySite[i]?.[site.name] as number) ?? 0,
                          Controls: (cumulativeControlsBySite[i]?.[site.name] as number) ?? 0,
                        }))
                      : null;
                  const positivityRows =
                    siteMetric === "positivity"
                      ? positivityBySiteRows.map((r) => ({
                          week: r.week as string,
                          [site.name]: (r[site.name] as number | null) ?? null,
                        }))
                      : null;
                  const cumulativeCellSeries = [
                    { key: "Enrolled", name: t("charts.enrolledSeries"), color: PALETTE.primary },
                    { key: "Cases", name: t("charts.casesSeries"), color: PALETTE.pos },
                    { key: "Controls", name: t("charts.controlsSeries"), color: PALETTE.neg },
                  ];
                  const finalCumulative = cumulativeRows?.length ? cumulativeRows[cumulativeRows.length - 1] : null;
                  const lastPositivity = positivityRows?.length
                    ? positivityRows[positivityRows.length - 1][site.name]
                    : null;

                  return (
                    <div key={site.mrc} className="rounded-lg border border-[var(--border)] p-2">
                      <div className="flex items-center justify-between gap-2 text-xs mb-1">
                        <span className="font-medium truncate" title={site.name}>
                          {site.name}
                        </span>
                        {siteMetric === "all" ? (
                          <span
                            className="tabular-nums shrink-0"
                            title={t("charts.siteTotals", { cases: caseTotal, total })}
                          >
                            <span style={{ color: PALETTE.pos }}>{caseTotal}</span>
                            <span className="muted">/{total}</span>
                          </span>
                        ) : siteMetric === "cases" ? (
                          <span className="muted tabular-nums shrink-0">{caseTotal}</span>
                        ) : siteMetric === "cumulative" ? (
                          <span
                            className="tabular-nums shrink-0"
                            title={t("charts.siteTotals", {
                              cases: finalCumulative?.Cases ?? 0,
                              total: finalCumulative?.Enrolled ?? 0,
                            })}
                          >
                            <span style={{ color: PALETTE.pos }}>{finalCumulative?.Cases ?? 0}</span>
                            <span className="muted">/{finalCumulative?.Enrolled ?? 0}</span>
                          </span>
                        ) : (
                          <span className="muted tabular-nums shrink-0">
                            {lastPositivity == null ? "—" : `${lastPositivity}%`}
                          </span>
                        )}
                      </div>
                      {cumulativeRows ? (
                        <MiniLine
                          data={cumulativeRows}
                          xKey="week"
                          series={cumulativeCellSeries}
                          domainMax={cumulativeMax}
                          bands={smcBands}
                        />
                      ) : positivityRows ? (
                        <MiniLine
                          data={positivityRows}
                          xKey="week"
                          series={[{ key: site.name, color: cycleColor(0) }]}
                          percent
                          domainMax={100}
                          bands={smcBands}
                        />
                      ) : (
                        <MiniBar
                          data={data}
                          xKey="week"
                          stacked={siteMetric === "all"}
                          series={siteMetric === "all" ? stackSeries : [stackSeries[0]]}
                          domainMax={siteMetric === "all" ? stackMax : trendMax.cases}
                          bands={smcBands}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              {siteMetric === "all" && <ChartLegend series={stackSeries} />}
              {siteMetric === "cumulative" && (
                <ChartLegend
                  series={[
                    { key: "Enrolled", name: t("charts.enrolledSeries"), color: PALETTE.primary },
                    { key: "Cases", name: t("charts.casesSeries"), color: PALETTE.pos },
                    { key: "Controls", name: t("charts.controlsSeries"), color: PALETTE.neg },
                  ]}
                />
              )}
            </>
          )}
          {smcLegend}
        </Card>
      )}

      {/* Enrollment by village — site-specific view only. */}
      {siteSelected && villages.length > 0 && (
        <Card>
          <SectionTitle
            title={t("charts.enrollmentByVillage")}
            subtitle={t("charts.enrollmentByVillageSub")}
          />
          <MultiBar
            data={villages as unknown as Record<string, unknown>[]}
            xKey="name"
            angledX
            series={[
              { key: "enrolled", name: t("charts.enrolledSeries"), color: PALETTE.primary },
              { key: "cases", name: t("charts.casesSeries"), color: PALETTE.pos },
              { key: "controls", name: t("charts.controlsSeries"), color: PALETTE.neg },
            ]}
          />
        </Card>
      )}

      <div className="grid lg:grid-cols-2 gap-5">
        <Card>
          <SectionTitle
            title={t("charts.ageDistribution")}
            subtitle={t(ageBy === "sex" ? "charts.ageDistributionSub" : "charts.ageDistributionSubCaseControl")}
            action={
              <div className="inline-flex rounded-lg border border-[var(--border)] overflow-hidden text-sm">
                {(["sex", "caseControl"] as const).map((v) => (
                  <button
                    key={v}
                    onClick={() => setAgeBy(v)}
                    className={`px-3 py-1.5 whitespace-nowrap ${
                      ageBy === v
                        ? "bg-[var(--primary)] text-[var(--primary-fg)]"
                        : "hover:bg-[var(--surface-2)]"
                    }`}
                  >
                    {t(v === "sex" ? "charts.bySex" : "charts.byCaseControl")}
                  </button>
                ))}
              </div>
            }
          />
          <MultiBar
            data={ages as unknown as Record<string, unknown>[]}
            xKey="label"
            stacked
            series={
              ageBy === "sex"
                ? [
                    { key: "Male", name: t("charts.male"), color: PALETTE.neg },
                    { key: "Female", name: t("charts.female"), color: PALETTE.grey },
                  ]
                : [
                    { key: "Cases", name: t("charts.casesSeries"), color: PALETTE.pos },
                    { key: "Controls", name: t("charts.controlsSeries"), color: PALETTE.neg },
                  ]
            }
          />
        </Card>
        <Card>
          <SectionTitle title={t("tables.demographics")} />
          <DemographicsTable data={demog} />
        </Card>
      </div>

      <Card>
        <SectionTitle title={t("tables.matching")} />
        <MatchingTable data={matching} />
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * Scheduled dose ages in months, by country: Burkina Faso runs the primary
 * series a month earlier than Uganda and boosts at 15 months rather than 18.
 * There is deliberately no "ALL" entry — the two schedules overlap at 6 and 7
 * months, so plotting both sets at once draws doubled lines readers can't
 * attribute to either country. The chart drops the reference lines instead
 * (see the subtitle) when both countries are in view.
 */
const DOSE_SCHEDULE: Record<Country, number[]> = {
  BF: [5, 6, 7, 15],
  UG: [6, 7, 8, 18],
};

export function VaccineCoverageSection({ enrollees, country }: SectionProps) {
  const t = useTranslations();
  const kpis = useMemo(() => computeKpis(enrollees, "rdt"), [enrollees]);
  const granularity = useMemo(() => pickTrendGranularity(enrollees), [enrollees]);
  const granularityBadge = (
    <span className="muted text-xs rounded-full border border-[var(--border)] px-2 py-0.5 whitespace-nowrap">
      {t(granularity === "day" ? "charts.dailyView" : "charts.weeklyView")}
    </span>
  );
  const doses = useMemo(() => doseDistribution(enrollees), [enrollees]);
  const coverage = useMemo(() => coverageByWeek(enrollees, granularity), [enrollees, granularity]);
  const covByAge = useMemo(() => coverageByAge(enrollees), [enrollees]);
  const ageVax = useMemo(() => ageAtVaccination(enrollees), [enrollees]);
  const schedule = DOSE_SCHEDULE[country];
  const sinceLast = useMemo(() => timeSinceLastDose(enrollees), [enrollees]);
  const between = useMemo(() => timeBetweenDoses(enrollees), [enrollees]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label={t("kpi.withCard")}
          value={fmtPct(kpis.cardPct)}
          sub={`${kpis.cardCount}/${kpis.enrolled}`}
          accent={PALETTE.primary}
        />
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <Card>
          <SectionTitle title={t("charts.doses")} />
          <MultiBar
            data={doses as unknown as Record<string, unknown>[]}
            xKey="doses"
            series={[{ key: "count", name: t("charts.count"), color: PALETTE.primary }]}
          />
        </Card>
        <Card>
          <SectionTitle
            title={t(granularity === "day" ? "charts.coverageByDay" : "charts.coverageByWeek")}
            action={granularityBadge}
          />
          <MultiLine
            data={coverage}
            xKey="week"
            dateX
            percent
            series={[
              { key: "≥1 Dose", color: PALETTE.primary },
              { key: "≥3 Doses", color: PALETTE.pos },
            ]}
          />
        </Card>
      </div>

      <Card>
        <SectionTitle title={t("charts.coverageByAge")} subtitle={t("charts.coverageByAgeSub")} />
        <MultiBar
          data={covByAge as unknown as Record<string, unknown>[]}
          xKey="label"
          percent
          stacked
          series={[
            { key: "d1", name: t("charts.doses1"), color: PALETTE.primary },
            { key: "d2", name: t("charts.doses2"), color: PALETTE.pos },
            { key: "d3", name: t("charts.doses3"), color: PALETTE.orange },
            { key: "d4", name: t("charts.doses4"), color: PALETTE.purple },
          ]}
        />
      </Card>

      <Card>
        <SectionTitle
          title={t("charts.ageAtVaccination")}
          subtitle={t("charts.ageAtVaccinationSub", { lines: schedule.join(", ") })}
        />
        <MultiBar
          data={ageVax as unknown as Record<string, unknown>[]}
          xKey="x"
          refLines={schedule.map((x) => ({ x, label: `${x}` }))}
          series={[
            { key: "Dose 1", name: t("charts.dose1"), color: PALETTE.primary },
            { key: "Dose 2", name: t("charts.dose2"), color: PALETTE.pos },
            { key: "Dose 3", name: t("charts.dose3"), color: PALETTE.orange },
            { key: "Dose 4", name: t("charts.dose4"), color: PALETTE.purple },
          ]}
        />
      </Card>

      <div className="grid lg:grid-cols-2 gap-5">
        <Card>
          <SectionTitle title={t("charts.timeSinceLastDose")} />
          <MultiBar
            data={sinceLast as unknown as Record<string, unknown>[]}
            xKey="x"
            series={[{ key: "Weeks", name: t("charts.weeks"), color: PALETTE.primary }]}
          />
        </Card>
        <Card>
          <SectionTitle title={t("charts.timeBetweenDoses")} />
          <MultiBar
            data={between as unknown as Record<string, unknown>[]}
            xKey="x"
            refLines={[{ x: 4, label: "4" }]}
            series={[
              { key: "Dose 1→2", name: t("charts.dose1to2"), color: PALETTE.primary },
              { key: "Dose 2→3", name: t("charts.dose2to3"), color: PALETTE.pos },
              { key: "Dose 3→4", name: t("charts.dose3to4"), color: PALETTE.orange },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

/** Long date ("25 September 2026" / "25 septembre 2026") in the dashboard's
 *  language; pass next-intl's useLocale(). */
export function fmtLongDate(iso: string, locale?: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Which clinic diagnostic the Microscopy tab is restricted to. `diagnostic`
 *  is the test the clinic diagnosed with (1 = RDT, 0 = microscopy); `result`
 *  is that test's outcome, so every "test+" figure follows this choice. */
type DiagnosticMode = "overall" | "rdt" | "microscopy";
const DIAGNOSTIC_MODES: DiagnosticMode[] = ["overall", "rdt", "microscopy"];

export function MicroscopySection({ enrollees: all, microscopyThrough }: SectionProps) {
  const t = useTranslations();
  const locale = useLocale();
  const [mode, setMode] = useState<DiagnosticMode>("overall");
  // Children with no diagnostic recorded only count in Overall.
  const enrollees = useMemo(
    () =>
      mode === "overall"
        ? all
        : all.filter((e) => e.diagnostic === (mode === "rdt" ? 1 : 0)),
    [all, mode],
  );
  const c = useMemo(() => concordance(enrollees), [enrollees]);
  const cAll = useMemo(() => concordance(all), [all]);
  const coverage = useMemo(() => microscopyCoverage(enrollees), [enrollees]);
  const pv = useMemo(() => predictiveValuesOverTime(enrollees), [enrollees]);
  const density = useMemo(() => parasiteDensityByRdt(enrollees), [enrollees]);
  const progress = useMemo(() => microscopyProgressByWeek(enrollees), [enrollees]);
  const testPos = t(`microscopy.testPos.${mode}`);
  const testNeg = t(`microscopy.testNeg.${mode}`);

  // Shade enrollment after the complete-through date: readings there are
  // partial, which is why the other microscopy figures stop at it.
  const progressBands = useMemo(() => {
    if (!microscopyThrough || progress.length === 0) return [];
    const day = (iso: string, n: number) => {
      const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + n);
      return d.toISOString().slice(0, 10);
    };
    const start = day(microscopyThrough, 1);
    const end = day(progress[progress.length - 1].week, 6);
    return start <= end ? [{ label: t("charts.microscopyProgressBand"), start, end }] : [];
  }, [microscopyThrough, progress, t]);

  const progressCard = progress.length > 0 && (
    <Card>
      <SectionTitle title={t("charts.microscopyProgress")} subtitle={t("charts.microscopyProgressSub")} />
      <MultiBar
        data={progress}
        xKey="week"
        dateX
        stacked
        bands={progressBands}
        series={[
          { key: "read", name: t("charts.smearRead"), color: PALETTE.primary },
          { key: "notRead", name: t("charts.smearNotRead"), color: PALETTE.grey },
        ]}
        tooltipValue={(v, key, row) =>
          key === "read" ? `${v} (${row.pct}%)` : String(v)
        }
      />
    </Card>
  );

  const header = (
    <>
      {microscopyThrough && (
        <p className="muted text-sm italic">
          {t("microscopy.throughNote", { date: fmtLongDate(microscopyThrough, locale) })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <span className="muted text-sm font-medium">{t("microscopy.diagnosticLabel")}</span>
        <div className="inline-flex rounded-lg border border-[var(--border)] overflow-hidden text-sm">
          {DIAGNOSTIC_MODES.map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`px-3 py-1.5 ${
                mode === m ? "bg-[var(--primary)] text-[var(--primary-fg)]" : "hover:bg-[var(--surface-2)]"
              }`}
            >
              {t(`microscopy.diagnosticMode.${m}`)}
            </button>
          ))}
        </div>
        {mode !== "overall" && cAll.hasData && (
          <span className="muted text-sm">
            {t("microscopy.diagnosticCount", {
              n: c.tp + c.fp + c.fn + c.tn,
              total: cAll.tp + cAll.fp + cAll.fn + cAll.tn,
              test: t(`microscopy.diagnosticBy.${mode}`),
            })}
          </span>
        )}
      </div>
    </>
  );

  if (!c.hasData) {
    return (
      <div className="space-y-5">
        {header}
        <Card>
          <SectionTitle title={t("microscopy.title")} />
          <EmptyState title={t("microscopy.noData")} hint={t("microscopy.noDataHint")} />
        </Card>
        {progressCard}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {header}
      <div className="grid sm:grid-cols-3 gap-4">
        <StatCard
          label={t("microscopy.coverage")}
          value={fmtPct(coverage.pct)}
          sub={t("microscopy.coverageSub", { n: coverage.withResult, total: coverage.eligible })}
        />
        <StatCard label={t("tables.ppv")} value={fmtPct(c.ppv)} sub={t("microscopy.ppvSubTest", { test: testPos })} />
        <StatCard label={t("tables.npv")} value={fmtPct(c.npv)} sub={t("microscopy.npvSubTest", { test: testNeg })} />
      </div>
      {progressCard}
      <div className="grid lg:grid-cols-2 gap-5">
        <Card>
          <SectionTitle title={t(`microscopy.crosstab.${mode}`)} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="px-3 py-2 border-b border-[var(--border)]" />
                  <th className="px-3 py-2 border-b border-[var(--border)] text-right muted font-medium">
                    Micro+
                  </th>
                  <th className="px-3 py-2 border-b border-[var(--border)] text-right muted font-medium">
                    Micro−
                  </th>
                  <th className="px-3 py-2 border-b border-[var(--border)] text-right muted font-medium">
                    {t("microscopy.total")}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="px-3 py-2 border-b border-[var(--border)]">{testPos}</td>
                  <td className="px-3 py-2 border-b border-[var(--border)] text-right tabular-nums">{c.tp}</td>
                  <td className="px-3 py-2 border-b border-[var(--border)] text-right tabular-nums">{c.fp}</td>
                  <td className="px-3 py-2 border-b border-[var(--border)] text-right tabular-nums">
                    {c.tp + c.fp}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 border-b border-[var(--border)]">{testNeg}</td>
                  <td className="px-3 py-2 border-b border-[var(--border)] text-right tabular-nums">{c.fn}</td>
                  <td className="px-3 py-2 border-b border-[var(--border)] text-right tabular-nums">{c.tn}</td>
                  <td className="px-3 py-2 border-b border-[var(--border)] text-right tabular-nums">
                    {c.fn + c.tn}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 muted">{t("microscopy.total")}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.tp + c.fn}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.fp + c.tn}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.tp + c.fp + c.fn + c.tn}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
        <Card>
          <SectionTitle title={t("tables.concordanceMetrics")} />
          <ConcordanceTable c={c} />
        </Card>
      </div>
      <div className="grid lg:grid-cols-2 gap-5">
        <Card>
          <SectionTitle
            title={t(`microscopy.pvTitle.${mode}`)}
            subtitle={t("charts.predictiveValuesSub")}
          />
          <MultiLine
            data={pv}
            xKey="week"
            dateX
            percent
            series={[
              { key: "PPV", name: t("tables.ppv"), color: PALETTE.pos },
              { key: "NPV", name: t("tables.npv"), color: PALETTE.neg },
            ]}
            tooltipValue={(v, key, row) =>
              v == null
                ? "—"
                : `${v}% (n=${key === "PPV" ? row.rdtPos : row.rdtNeg} ${key === "PPV" ? testPos : testNeg})`
            }
          />
        </Card>
        <Card>
          <SectionTitle title={t(`microscopy.densityTitle.${mode}`)} subtitle={t("charts.parasiteDensitySub")} />
          <MultiBar
            data={density as unknown as Record<string, unknown>[]}
            xKey="label"
            series={[
              { key: "RDT+", name: testPos, color: PALETTE.pos },
              { key: "RDT-", name: testNeg, color: PALETTE.neg },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

export function VerificationSection({
  enrollees,
  facilityNames,
  completedBarcodes,
  waivedVerification,
  downloadQuery,
}: SectionProps) {
  const t = useTranslations();
  // Waivers toggled this session (uniqueid -> required). Held here rather than
  // in the table so the summary cards and the rows move together; the server
  // data only refreshes on a reload.
  const [overrides, setOverrides] = useState<Map<string, boolean>>(new Map());
  const effWaived = useMemo(() => {
    const s = new Set(waivedVerification);
    for (const [id, required] of overrides) {
      if (required) s.delete(id);
      else s.add(id);
    }
    return s;
  }, [waivedVerification, overrides]);

  const summary = useMemo(
    () => verificationSummary(enrollees, completedBarcodes, effWaived),
    [enrollees, completedBarcodes, effWaived],
  );
  const participants = useMemo(() => verificationCandidates(enrollees), [enrollees]);

  return (
    <div className="space-y-5">
      <Card>
        <SectionTitle title={t("verification.title")} subtitle={t("verification.intro")} />
        <div className="grid grid-cols-3 gap-3">
          <StatCard label={t("kpi.needed")} value={summary.needed} accent={PALETTE.orange} />
          <StatCard label={t("kpi.completed")} value={summary.completed} accent={PALETTE.primary} />
          <StatCard label={t("kpi.outstanding")} value={summary.outstanding} accent={PALETTE.pos} />
        </div>
        <a
          href={`/api/download/verification?${downloadQuery}`}
          className="inline-flex mt-4 items-center gap-2 rounded-lg bg-[var(--primary)] text-[var(--primary-fg)] px-4 py-2 text-sm font-medium"
        >
          {t("verification.downloadOutstanding")}
        </a>
      </Card>

      <Card>
        <SectionTitle title={t("verification.participants")} subtitle={t("verification.participantsIntro")} />
        <VerificationParticipantsTable
          rows={participants}
          facilityNames={facilityNames}
          completedBarcodes={completedBarcodes}
          waived={effWaived}
          onToggled={(uniqueid, required) =>
            setOverrides((m) => new Map(m).set(uniqueid, required))
          }
        />
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------

export function DataQualitySection({
  issues,
  auditLog,
  corrections,
  facilityNames,
  downloadQuery,
}: SectionProps) {
  const t = useTranslations();
  return (
    <div className="space-y-5">
      <CollapsibleCard
        defaultOpen
        title={t("dataQuality.title")}
        subtitle={t("dataQuality.intro")}
        action={
          <div className="flex flex-wrap justify-end gap-2">
            <a
              href={`/api/download/correction_template?${downloadQuery}`}
              className="text-sm rounded-lg border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--surface-2)] whitespace-nowrap"
              title={t("dataQuality.downloadTemplateHint")}
            >
              {t("dataQuality.downloadTemplate")}
            </a>
            <a
              href={`/api/download/data_quality?${downloadQuery}`}
              className="text-sm rounded-lg border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--surface-2)] whitespace-nowrap"
            >
              {t("dataQuality.downloadErrors")}
            </a>
          </div>
        }
      >
        <DataQualityTable issues={issues} facilityNames={facilityNames} />
      </CollapsibleCard>

      <CollapsibleCard
        title={t("dataQuality.correctionsTitle")}
        subtitle={t("dataQuality.correctionsIntro")}
        action={
          <a
            href={`/api/download/corrections?${downloadQuery}`}
            className="text-sm rounded-lg border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--surface-2)] whitespace-nowrap"
          >
            {t("dataQuality.downloadCorrections")}
          </a>
        }
      >
        <CorrectionsTable corrections={corrections} />
      </CollapsibleCard>

      <CollapsibleCard
        title={t("dataQuality.auditTitle")}
        subtitle={t("dataQuality.auditIntro")}
        action={
          <a
            href={`/api/download/data_quality_audit?${downloadQuery}`}
            className="text-sm rounded-lg border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--surface-2)] whitespace-nowrap"
          >
            {t("dataQuality.downloadAudit")}
          </a>
        }
      >
        <DataQualityAuditTable entries={auditLog} facilityNames={facilityNames} />
      </CollapsibleCard>
    </div>
  );
}

// ---------------------------------------------------------------------------

export function DownloadSection({ downloadQuery }: SectionProps) {
  const t = useTranslations();
  const items = [
    { key: "enrollee", label: t("download.enrollee"), href: `/api/download/enrollee?${downloadQuery}` },
    {
      key: "vaccination_status",
      label: t("download.vaccinationStatus"),
      href: `/api/download/vaccination_status?${downloadQuery}`,
    },
    {
      key: "barcodes",
      label: t("download.barcodes"),
      href: `/api/download/barcodes?${downloadQuery}`,
    },
    {
      key: "screening_check",
      label: t("download.screeningCheck"),
      href: `/api/download/screening_check?${downloadQuery}`,
    },
  ];
  return (
    <Card>
      <SectionTitle title={t("download.title")} subtitle={t("download.intro")} />
      <div className="grid sm:grid-cols-2 gap-4">
        {items.map((it) => (
          <div key={it.key} className="border border-[var(--border)] rounded-lg p-4 flex items-center justify-between">
            <span className="font-medium">{it.label}</span>
            <a
              href={it.href}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--primary)] text-[var(--primary-fg)] px-4 py-2 text-sm font-medium"
            >
              {t("download.button")}
            </a>
          </div>
        ))}
      </div>
    </Card>
  );
}
