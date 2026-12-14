import type { Country, Enrollee } from "@/lib/types";

export type TestType = "rdt" | "microscopy";

// ---------------------------------------------------------------------------
// Small date / binning helpers
// ---------------------------------------------------------------------------

const MS_DAY = 86_400_000;

function parseDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function daysBetween(a: Date, b: Date): number {
  return (a.getTime() - b.getTime()) / MS_DAY;
}

/** Sunday-start week floor (matches lubridate floor_date(x,"week")). */
export function weekStart(s: string | null): string | null {
  const d = parseDate(s);
  if (!d) return null;
  const shift = d.getUTCDay(); // 0 = Sunday
  const w = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - shift));
  return w.toISOString().slice(0, 10);
}

/** UTC-normalized calendar day (no floor beyond the day itself). */
export function dayStart(s: string | null): string | null {
  const d = parseDate(s);
  if (!d) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
    .toISOString()
    .slice(0, 10);
}

export type TrendGranularity = "day" | "week";

/**
 * Daily buckets read better than 1-2 sparse weekly points early in a study;
 * once there's enough history, weekly buckets are smoother. Base the choice
 * on the actual span of the data (not the from/to filter window) so it also
 * adapts correctly when a user manually narrows the date filter.
 */
/**
 * Above this span, daily buckets over the whole visible range would be too
 * many points to read as a trend line; switch to weekly. Below it, users can
 * still narrow the date-range filter to any recent window to force daily
 * view back on for that window — no separate toggle needed.
 */
const DAILY_VIEW_MAX_SPAN_DAYS = 56;

export function pickTrendGranularity(screened: Enrollee[]): TrendGranularity {
  const dates = screened.map((e) => parseDate(e.startdate)).filter((d): d is Date => d !== null);
  if (dates.length === 0) return "week";
  const min = Math.min(...dates.map((d) => d.getTime()));
  const max = Math.max(...dates.map((d) => d.getTime()));
  const spanDays = (max - min) / MS_DAY;
  return spanDays <= DAILY_VIEW_MAX_SPAN_DAYS ? "day" : "week";
}

/** Every bucket key (day or week start) spanned by the given dates, in order. */
function bucketKeysInRange(dates: Date[], granularity: TrendGranularity): string[] {
  if (dates.length === 0) return [];
  const min = Math.min(...dates.map((d) => d.getTime()));
  const max = Math.max(...dates.map((d) => d.getTime()));
  const keys: string[] = [];
  const seen = new Set<string>();
  for (let t = min; t <= max; t += MS_DAY) {
    const s = new Date(t).toISOString().slice(0, 10);
    const key = granularity === "day" ? dayStart(s) : weekStart(s);
    if (key && !seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

export interface HistBin {
  x: number; // left edge
  label: string;
  [series: string]: number | string;
}

/**
 * Bin values into fixed-width buckets, one count column per series.
 *
 * `minMax`, when given, pads the bins out to at least that value (with
 * zero-count bins) even if no data reaches that far. Without it, a reference
 * line beyond the highest observed value has no matching bin to attach to on
 * the chart's category axis and silently fails to render.
 */
export function histogram(
  data: { value: number; series: string }[],
  binWidth: number,
  seriesOrder: string[],
  minMax?: number,
): HistBin[] {
  if (data.length === 0) return [];
  const min = Math.floor(Math.min(...data.map((d) => d.value)) / binWidth) * binWidth;
  const max = Math.max(Math.max(...data.map((d) => d.value)), minMax ?? -Infinity);
  const bins = new Map<number, HistBin>();
  for (let x = min; x <= max; x += binWidth) {
    const bin: HistBin = { x, label: `${x}` };
    seriesOrder.forEach((s) => (bin[s] = 0));
    bins.set(x, bin);
  }
  for (const { value, series } of data) {
    const x = Math.floor(value / binWidth) * binWidth;
    const bin = bins.get(x);
    if (bin) bin[series] = (bin[series] as number) + 1;
  }
  return [...bins.values()].sort((a, b) => a.x - b.x);
}

// ---------------------------------------------------------------------------
// Core record predicates (ported from R/data_loader.R + get_filtered_data)
// ---------------------------------------------------------------------------

/** Enrolled = eligible AND consent actually given. Being consent-eligible is
 *  not enough: refusals (consent = 0) and children whose form stopped before
 *  consent (re-enrolment within 14 days of a previous visit) are eligible but
 *  never enrolled, and get no barcode. Matches the "enrolled" filter in
 *  refresh_quality_issues() (supabase/migrations/20261127000000_*). */
export function isEnrolled(e: Enrollee): boolean {
  return (
    e.age_eligible === 1 && e.mal_test_eligible === 1 && e.consent_eligible === 1 && e.consent === 1
  );
}

/** Case-definition result: RDT `result` or microscopy `mic_positive`. */
export function testResult(e: Enrollee, testType: TestType): number | null {
  const v = testType === "microscopy" ? e.mic_positive : e.result;
  return v === 1 || v === 0 ? v : null;
}

// ---------------------------------------------------------------------------
// KPIs
// ---------------------------------------------------------------------------

export interface Kpis {
  screened: number;
  enrolled: number;
  cases: number;
  controls: number;
  cardPct: number;
  cardCount: number;
  microscopyPct: number;
  microscopyCount: number;
}

export function computeKpis(screened: Enrollee[], testType: TestType): Kpis {
  const enrolled = screened.filter(isEnrolled);
  const cases = enrolled.filter((e) => testResult(e, testType) === 1).length;
  const controls = enrolled.filter((e) => testResult(e, testType) === 0).length;
  const cardCount = enrolled.filter((e) => e.vx_card === 1).length;
  const micCount = enrolled.filter((e) => e.mic_positive === 1 || e.mic_positive === 0).length;
  const n = enrolled.length || 1;
  return {
    screened: screened.length,
    enrolled: enrolled.length,
    cases,
    controls,
    cardCount,
    cardPct: (cardCount / n) * 100,
    microscopyCount: micCount,
    microscopyPct: (micCount / n) * 100,
  };
}

// ---------------------------------------------------------------------------
// Weekly enrollment trends
// ---------------------------------------------------------------------------

export interface WeeklyPoint {
  week: string;
  Screened: number;
  Enrolled: number;
  "RDT+": number;
  "RDT-": number;
  "Micro+": number;
  "Micro-": number;
}

export function weeklyTrends(screened: Enrollee[], granularity: TrendGranularity = "week"): WeeklyPoint[] {
  const map = new Map<string, WeeklyPoint>();
  const get = (wk: string) => {
    let p = map.get(wk);
    if (!p) {
      p = { week: wk, Screened: 0, Enrolled: 0, "RDT+": 0, "RDT-": 0, "Micro+": 0, "Micro-": 0 };
      map.set(wk, p);
    }
    return p;
  };
  for (const e of screened) {
    const wk = granularity === "day" ? dayStart(e.startdate) : (e.enrollment_week ?? weekStart(e.startdate));
    if (!wk) continue;
    get(wk).Screened += 1;
    if (!isEnrolled(e)) continue;
    const p = get(wk);
    p.Enrolled += 1;
    if (e.result === 1) p["RDT+"] += 1;
    if (e.result === 0) p["RDT-"] += 1;
    if (e.mic_positive === 1) p["Micro+"] += 1;
    if (e.mic_positive === 0) p["Micro-"] += 1;
  }
  return [...map.values()].sort((a, b) => a.week.localeCompare(b.week));
}

// ---------------------------------------------------------------------------
// Enrollment by facility
// ---------------------------------------------------------------------------

export interface FacilityCount {
  mrc: string;
  name: string;
  enrolled: number;
  cases: number;
  controls: number;
}

export function enrollmentByFacility(
  screened: Enrollee[],
  testType: TestType,
  names: Map<string, string>,
): FacilityCount[] {
  const map = new Map<string, FacilityCount>();
  for (const e of screened.filter(isEnrolled)) {
    const mrc = e.mrc ?? "?";
    let f = map.get(mrc);
    if (!f) {
      f = { mrc, name: names.get(mrc) ?? `Site ${mrc}`, enrolled: 0, cases: 0, controls: 0 };
      map.set(mrc, f);
    }
    f.enrolled += 1;
    const r = testResult(e, testType);
    if (r === 1) f.cases += 1;
    if (r === 0) f.controls += 1;
  }
  return [...map.values()].sort((a, b) => b.enrolled - a.enrolled);
}

// ---------------------------------------------------------------------------
// Enrollment trends by site (one line per facility, over enrollment weeks)
// ---------------------------------------------------------------------------

export interface TrendsBySite {
  sites: { mrc: string; name: string }[];
  enrolled: Record<string, number | string>[];
  cases: Record<string, number | string>[];
  controls: Record<string, number | string>[];
}

/**
 * Weekly enrolled / cases / controls counts, one series (column) per facility.
 * Returns three week-indexed row-sets keyed by facility name, plus the ordered
 * site list for building chart series. Used in the all-sites Overview view.
 */
export function enrollmentTrendsBySite(
  screened: Enrollee[],
  testType: TestType,
  names: Map<string, string>,
  granularity: TrendGranularity = "week",
): TrendsBySite {
  const enrolled = screened.filter(isEnrolled);

  // Sites present, ordered by total enrollment (busiest first).
  const totals = new Map<string, number>();
  for (const e of enrolled) totals.set(e.mrc ?? "?", (totals.get(e.mrc ?? "?") ?? 0) + 1);
  const sites = [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([mrc]) => ({ mrc, name: names.get(mrc) ?? `Site ${mrc}` }));

  // Every metric shares the same bucket range so the three panels line up on
  // the same x-axis, even for buckets where one metric (e.g. cases) is zero.
  const buckets = bucketKeysInRange(
    enrolled.map((e) => parseDate(e.startdate)).filter((d): d is Date => d !== null),
    granularity,
  );

  // week -> { [siteName]: count } for each metric.
  const mk = () => {
    const m = new Map<string, Record<string, number | string>>();
    for (const wk of buckets) {
      const row: Record<string, number | string> = { week: wk };
      sites.forEach((s) => (row[s.name] = 0));
      m.set(wk, row);
    }
    return m;
  };
  const enrolledW = mk();
  const casesW = mk();
  const controlsW = mk();

  const bump = (
    m: Map<string, Record<string, number | string>>,
    week: string,
    name: string,
  ) => {
    const row = m.get(week);
    if (!row) return;
    row[name] = (row[name] as number) + 1;
  };

  for (const e of enrolled) {
    const wk = granularity === "day" ? dayStart(e.startdate) : (e.enrollment_week ?? weekStart(e.startdate));
    if (!wk) continue;
    const name = names.get(e.mrc ?? "?") ?? `Site ${e.mrc}`;
    bump(enrolledW, wk, name);
    const r = testResult(e, testType);
    if (r === 1) bump(casesW, wk, name);
    if (r === 0) bump(controlsW, wk, name);
  }

  const sortByWeek = (m: Map<string, Record<string, number | string>>) =>
    [...m.values()].sort((a, b) => String(a.week).localeCompare(String(b.week)));

  return {
    sites,
    enrolled: sortByWeek(enrolledW),
    cases: sortByWeek(casesW),
    controls: sortByWeek(controlsW),
  };
}

// ---------------------------------------------------------------------------
// Cumulative trends, enrollment targets, and test positivity
// ---------------------------------------------------------------------------

export interface CountryTarget {
  /** Column the target is written to on chart rows (e.g. "Target"). */
  key: string;
  /** Which legend label to use: an enrolled-based rate, or a primary /
   *  secondary analysis case target. */
  label: "enrolled" | "casesPrimary" | "casesSecondary";
  /** Flat target shown on the daily-view (non-cumulative) chart. */
  perDay: number;
  /** Flat target shown on the weekly-view (non-cumulative) chart. */
  perWeek: number;
  /** Rate (per calendar day) the cumulative target line slopes upward at. */
  cumulativeRatePerDay: number;
  /** "data" anchors the cumulative line to the earliest enrollment day
   *  present in the visible data; a fixed ISO date anchors it to that
   *  calendar date regardless of when data starts. */
  anchor: "data" | string;
}

/**
 * Study-wide enrollment targets, drawn on the overall (all-sites) charts only.
 *
 * Burkina Faso (recalculated power, Nov 2026) has two CASE targets, both
 * enrolling 5 days/week and anchored to the week of 2026-07-13:
 *   - primary analysis: 880 cases — 6/day, 30/week;
 *   - secondary analysis: 1760 cases — 12/day, 60.8/week (figure as given).
 * Cumulative lines slope at the weekly rate spread over all 7 calendar days
 * so they rise smoothly across weekends.
 *
 * Uganda enrolls 5 days/week (21.8 enrolled/day, 109.3/week); its cumulative
 * line is anchored to 2026-09-07 (when every site went live). Pending updated
 * numbers after the expansion.
 */
export const DAILY_TARGETS: Record<Country, CountryTarget[]> = {
  BF: [
    { key: "Target", label: "casesPrimary", perDay: 6, perWeek: 30, cumulativeRatePerDay: 30 / 7, anchor: "2026-07-13" },
    {
      key: "TargetSecondary",
      label: "casesSecondary",
      perDay: 12,
      perWeek: 60.8,
      cumulativeRatePerDay: 60.8 / 7,
      anchor: "2026-07-13",
    },
  ],
  UG: [
    { key: "Target", label: "enrolled", perDay: 21.8, perWeek: 109.3, cumulativeRatePerDay: 109.3 / 7, anchor: "2026-09-07" },
  ],
};

/** Per-site goal for the map: cases enrolled per week at each site. */
export const SITE_WEEKLY_CASE_TARGET = 2;
/** Trailing window (in weeks) the map's per-site weekly average is taken over. */
export const SITE_PACE_WINDOW_WEEKS = 3;

/** A dated period shaded on trend charts. `start`/`end` are inclusive days. */
export interface DateBand {
  label: string;
  start: string;
  end: string;
}

/**
 * Seasonal Malaria Chemoprevention (SMC / CPS) campaign rounds, shaded on the
 * enrollment trend charts so dips in attendance and positivity can be read
 * against them. Burkina Faso only; dates from the BF team (2026 season).
 */
export const SMC_ROUNDS: Record<Country, DateBand[]> = {
  BF: [
    { label: "R0", start: "2026-06-25", end: "2026-06-28" },
    { label: "R1", start: "2026-07-23", end: "2026-07-26" },
    { label: "R2", start: "2026-08-20", end: "2026-08-23" },
    { label: "R3", start: "2026-09-17", end: "2026-09-20" },
    { label: "R4", start: "2026-10-15", end: "2026-10-18" },
  ],
  UG: [],
};

/** Earliest enrollment day present in the data — day 1 of the study. */
export function studyStartKey(screened: Enrollee[]): string | null {
  let min: string | null = null;
  for (const e of screened) {
    const k = dayStart(e.startdate);
    if (k && (min === null || k < min)) min = k;
  }
  return min;
}

/** Latest enrollment day present in the data. */
export function studyEndKey(screened: Enrollee[]): string | null {
  let max: string | null = null;
  for (const e of screened) {
    const k = dayStart(e.startdate);
    if (k && (max === null || k > max)) max = k;
  }
  return max;
}

/**
 * Days of study elapsed at the END of a bucket, 1-based (first day = 1).
 * Weekly buckets are credited through their last day, clamped to the last day
 * that actually has data so the final partial week doesn't inflate its target.
 */
export function studyDayIndex(
  bucketKey: string,
  startKey: string,
  granularity: TrendGranularity,
  maxDataKey: string,
): number {
  const start = parseDate(startKey);
  const bucket = parseDate(bucketKey);
  const maxData = parseDate(maxDataKey);
  if (!start || !bucket || !maxData) return 0;
  let end = bucket;
  if (granularity === "week") {
    const weekEnd = new Date(bucket.getTime() + 6 * MS_DAY);
    end = weekEnd.getTime() > maxData.getTime() ? maxData : weekEnd;
  }
  return Math.max(1, Math.round(daysBetween(end, start)) + 1);
}

/**
 * Calendar days elapsed between a fixed anchor date and the END of a bucket,
 * 0-based (the anchor date itself = 0 days elapsed). Weekly buckets are
 * credited through their last day, clamped to the last day that actually has
 * data so the final partial week doesn't inflate its target. Sibling of
 * `studyDayIndex`, for targets anchored to a fixed date instead of the data.
 */
export function daysSinceAnchor(
  bucketKey: string,
  anchorKey: string,
  granularity: TrendGranularity,
  maxDataKey: string,
): number {
  const anchor = parseDate(anchorKey);
  const bucket = parseDate(bucketKey);
  const maxData = parseDate(maxDataKey);
  if (!anchor || !bucket || !maxData) return 0;
  let end = bucket;
  if (granularity === "week") {
    const weekEnd = new Date(bucket.getTime() + 6 * MS_DAY);
    end = weekEnd.getTime() > maxData.getTime() ? maxData : weekEnd;
  }
  return Math.max(0, Math.round(daysBetween(end, anchor)));
}

/** Running sum of the named columns, leaving other fields untouched. */
export function toCumulative<T extends object>(rows: T[], keys: string[]): T[] {
  const running = new Map<string, number>();
  return rows.map((row) => {
    const src = row as Record<string, unknown>;
    const out = { ...src };
    for (const k of keys) {
      const v = src[k];
      const next = (running.get(k) ?? 0) + (typeof v === "number" ? v : 0);
      running.set(k, next);
      out[k] = next;
    }
    return out as T;
  });
}

export interface CumulativePoint {
  week: string;
  Enrolled: number;
  Cases: number;
  Controls: number;
  [target: string]: number | string;
}

/**
 * Cumulative enrolled / cases / controls over time. Buckets with no enrollment
 * are still emitted (carrying the previous running total) so the line doesn't
 * jump across gaps and the target comparison stays honest.
 */
export function cumulativeTrends(
  screened: Enrollee[],
  testType: TestType,
  granularity: TrendGranularity = "week",
): CumulativePoint[] {
  const enrolled = screened.filter(isEnrolled);
  const dates = enrolled.map((e) => parseDate(e.startdate)).filter((d): d is Date => d !== null);
  const buckets = bucketKeysInRange(dates, granularity);

  const per = new Map<string, { Enrolled: number; Cases: number; Controls: number }>();
  for (const b of buckets) per.set(b, { Enrolled: 0, Cases: 0, Controls: 0 });
  for (const e of enrolled) {
    const key = granularity === "day" ? dayStart(e.startdate) : weekStart(e.startdate);
    const row = key ? per.get(key) : undefined;
    if (!row) continue;
    row.Enrolled += 1;
    const r = testResult(e, testType);
    if (r === 1) row.Cases += 1;
    if (r === 0) row.Controls += 1;
  }

  const flat = buckets.map((b) => ({ week: b, ...per.get(b)! }));
  return toCumulative(flat, ["Enrolled", "Cases", "Controls"]) as CumulativePoint[];
}

export interface PositivityPoint {
  week: string;
  Positivity: number | null;
}

/**
 * Test positivity (cases / enrolled, as a percentage) per bucket. Buckets with
 * no enrollees yield null rather than 0 so the line breaks instead of dropping
 * to the axis, which would read as "positivity was zero that day".
 */
/**
 * Per-bucket (not cumulative): cases / enrolled for that day or week alone,
 * as asked for. Daily buckets are noisy at typical daily counts, but once the
 * dashboard's granularity switches to weekly (see pickTrendGranularity) a
 * bucket's N is large enough for the ratio to read as an actual trend — and
 * unlike a cumulative running average, a per-bucket ratio still shows a real
 * recent shift instead of diluting it with all prior history. Null (not 0)
 * for a bucket with no test results, so the line breaks rather than diving to
 * the axis.
 */
export function positivityTrends(
  screened: Enrollee[],
  testType: TestType,
  granularity: TrendGranularity = "week",
): PositivityPoint[] {
  const enrolled = screened.filter(isEnrolled);
  const dates = enrolled.map((e) => parseDate(e.startdate)).filter((d): d is Date => d !== null);
  const buckets = bucketKeysInRange(dates, granularity);

  const per = new Map<string, { n: number; cases: number }>();
  for (const b of buckets) per.set(b, { n: 0, cases: 0 });
  for (const e of enrolled) {
    const key = granularity === "day" ? dayStart(e.startdate) : weekStart(e.startdate);
    const row = key ? per.get(key) : undefined;
    if (!row) continue;
    const r = testResult(e, testType);
    if (r === null) continue; // untested records can't inform positivity
    row.n += 1;
    if (r === 1) row.cases += 1;
  }

  return buckets.map((b) => {
    const row = per.get(b)!;
    return {
      week: b,
      Positivity: row.n ? Math.round((row.cases / row.n) * 1000) / 10 : null,
    };
  });
}

/**
 * Per-site, per-bucket positivity, derived from an existing
 * enrollmentTrendsBySite result. Same per-bucket rationale as
 * positivityTrends — noisy at low daily counts, but usable once the
 * dashboard is on weekly buckets.
 */
export function positivityBySite(trends: TrendsBySite): Record<string, number | string | null>[] {
  const casesByWeek = new Map(trends.cases.map((r) => [String(r.week), r]));
  return trends.enrolled.map((row) => {
    const out: Record<string, number | string | null> = { week: String(row.week) };
    for (const s of trends.sites) {
      const n = (row[s.name] as number) || 0;
      const c = (casesByWeek.get(String(row.week))?.[s.name] as number) || 0;
      out[s.name] = n ? Math.round((c / n) * 1000) / 10 : null;
    }
    return out;
  });
}

/**
 * Add one column per target (named by `target.key`) to a bucketed row-set.
 * Flat (non-cumulative) targets use the per-day or per-week rate directly
 * (weekly isn't just daily x7, since enrollment runs 5 days/week); cumulative
 * targets are `cumulativeRatePerDay x days elapsed`, so they slope upward —
 * counted from the earliest enrollment day in the data ("data" anchor) or
 * from a fixed calendar date, per `target.anchor`.
 */
export function withTargetColumns<T extends object>(
  rows: T[],
  targets: CountryTarget[],
  granularity: TrendGranularity,
  startKey: string | null,
  maxDataKey: string | null,
  cumulative: boolean,
): (T & Record<string, number>)[] {
  return rows.map((row) => {
    const out = { ...row } as Record<string, unknown>;
    for (const target of targets) {
      out[target.key] = targetValue(row, target, granularity, startKey, maxDataKey, cumulative);
    }
    return out as T & Record<string, number>;
  });
}

function targetValue(
  row: object,
  target: CountryTarget,
  granularity: TrendGranularity,
  startKey: string | null,
  maxDataKey: string | null,
  cumulative: boolean,
): number {
  if (!cumulative) {
    const raw = granularity === "week" ? target.perWeek : target.perDay;
    return Math.round(raw * 10) / 10;
  }
  const anchorKey = target.anchor === "data" ? startKey : target.anchor;
  if (!anchorKey || !maxDataKey) return 0;
  const week = String((row as Record<string, unknown>).week ?? "");
  const days =
    target.anchor === "data"
      ? studyDayIndex(week, anchorKey, granularity, maxDataKey)
      : daysSinceAnchor(week, anchorKey, granularity, maxDataKey);
  return Math.round(target.cumulativeRatePerDay * days * 10) / 10;
}

export interface SiteProgress {
  mrc: string;
  name: string;
  latitude: number;
  longitude: number;
  /** Cases enrolled in the trailing window. */
  cases: number;
  /** Average cases per week over the trailing window. */
  weeklyAvg: number;
  /** Per-site weekly case goal. */
  target: number;
  /** weeklyAvg / target; 1 means exactly on pace. */
  ratio: number;
}

/**
 * Recent per-site pace for the map: average CASES per week over the last
 * SITE_PACE_WINDOW_WEEKS weeks, against a goal of SITE_WEEKLY_CASE_TARGET
 * cases/week/site. The window is the trailing 21 days ending at the last day
 * of visible data, so it follows the date filter. Sites that opened within
 * the window are still averaged over the full window. Only facilities with
 * coordinates are returned.
 */
export function siteProgress(
  screened: Enrollee[],
  facilities: { mrc: string; name: string; latitude?: number | null; longitude?: number | null }[],
  testType: TestType,
): SiteProgress[] {
  const end = parseDate(studyEndKey(screened) ?? "");
  const windowDays = SITE_PACE_WINDOW_WEEKS * 7;

  const counts = new Map<string, number>();
  if (end) {
    for (const e of screened.filter(isEnrolled)) {
      if (testResult(e, testType) !== 1) continue;
      const d = parseDate(dayStart(e.startdate) ?? "");
      if (!d) continue;
      const ago = Math.round(daysBetween(end, d));
      if (ago < 0 || ago >= windowDays) continue;
      const mrc = e.mrc ?? "?";
      counts.set(mrc, (counts.get(mrc) ?? 0) + 1);
    }
  }

  return facilities
    .filter((f) => typeof f.latitude === "number" && typeof f.longitude === "number")
    .map((f) => {
      const cases = counts.get(f.mrc) ?? 0;
      const weeklyAvg = cases / SITE_PACE_WINDOW_WEEKS;
      return {
        mrc: f.mrc,
        name: f.name,
        latitude: f.latitude as number,
        longitude: f.longitude as number,
        cases,
        weeklyAvg,
        target: SITE_WEEKLY_CASE_TARGET,
        ratio: weeklyAvg / SITE_WEEKLY_CASE_TARGET,
      };
    });
}

// ---------------------------------------------------------------------------
// Enrollment by village (site-specific view; needs the villages name lookup)
// ---------------------------------------------------------------------------

// The villages lookup keys on countryid (1=UG, 2=BF) + district/subcounty/
// parish/village ids (bigint), while enrollee stores country as 'UG'/'BF' and
// the geo codes as zero-padded text ('02'). Normalize both sides to one key.
function normCountry(c: string | number | null | undefined): string {
  const s = String(c ?? "");
  if (s === "UG") return "1";
  if (s === "BF") return "2";
  return s;
}
function normCode(x: string | number | null | undefined): string {
  const n = parseInt(String(x ?? ""), 10);
  return Number.isNaN(n) ? "" : String(n);
}

/** Canonical geo key joining an enrollee (or a villages row) to a village name. */
export function villageGeoKey(
  country: string | number | null | undefined,
  district: string | number | null | undefined,
  subcounty: string | number | null | undefined,
  parish: string | number | null | undefined,
  village: string | number | null | undefined,
): string {
  return [normCountry(country), normCode(district), normCode(subcounty), normCode(parish), normCode(village)].join("|");
}

export interface VillageCount {
  key: string;
  name: string;
  enrolled: number;
  cases: number;
  controls: number;
}

export function enrollmentByVillage(
  screened: Enrollee[],
  testType: TestType,
  villageNames: Map<string, string>,
): VillageCount[] {
  const map = new Map<string, VillageCount>();
  for (const e of screened.filter(isEnrolled)) {
    const key = villageGeoKey(e.country, e.district, e.subcounty, e.parish, e.village);
    let v = map.get(key);
    if (!v) {
      v = {
        key,
        name: villageNames.get(key) ?? `Village ${e.village ?? "?"}`,
        enrolled: 0,
        cases: 0,
        controls: 0,
      };
      map.set(key, v);
    }
    v.enrolled += 1;
    const r = testResult(e, testType);
    if (r === 1) v.cases += 1;
    if (r === 0) v.controls += 1;
  }
  return [...map.values()].sort((a, b) => b.enrolled - a.enrolled);
}

// ---------------------------------------------------------------------------
// Age distribution (stacked by sex, binwidth 2)
// ---------------------------------------------------------------------------

/** How to split the age histogram: by sex, or by case/control status. */
export type AgeDistributionBy = "sex" | "caseControl";

export function ageDistribution(
  screened: Enrollee[],
  by: AgeDistributionBy = "sex",
  testType: TestType = "rdt",
): HistBin[] {
  const enrolled = screened
    .filter(isEnrolled)
    .filter((e) => e.agemonths_calculated != null);

  // Records that can't be classified (no sex recorded, or no test result under
  // the active case definition) are dropped rather than bucketed as "Unknown".
  if (by === "caseControl") {
    const data = enrolled
      .map((e) => {
        const r = testResult(e, testType);
        return {
          value: e.agemonths_calculated as number,
          series: r === 1 ? "Cases" : r === 0 ? "Controls" : "Unknown",
        };
      })
      .filter((d) => d.series !== "Unknown");
    return histogram(data, 2, ["Cases", "Controls"]);
  }

  const data = enrolled
    .map((e) => ({
      value: e.agemonths_calculated as number,
      series: e.sex === 1 ? "Male" : e.sex === 0 ? "Female" : "Unknown",
    }))
    .filter((d) => d.series !== "Unknown");
  return histogram(data, 2, ["Male", "Female"]);
}

// ---------------------------------------------------------------------------
// Demographics summary table
// ---------------------------------------------------------------------------

export interface DemogColumn {
  n: number;
  male: number;
  female: number;
  meanAge: number | null;
  medianAge: number | null;
  minAge: number | null;
  maxAge: number | null;
}

function summarize(rows: Enrollee[]): DemogColumn {
  const ages = rows.map((e) => e.agemonths_calculated).filter((a): a is number => a != null);
  const sorted = [...ages].sort((a, b) => a - b);
  const median = sorted.length
    ? sorted.length % 2
      ? sorted[(sorted.length - 1) / 2]
      : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
    : null;
  return {
    n: rows.length,
    male: rows.filter((e) => e.sex === 1).length,
    female: rows.filter((e) => e.sex === 0).length,
    meanAge: ages.length ? ages.reduce((a, b) => a + b, 0) / ages.length : null,
    medianAge: median,
    minAge: sorted.length ? sorted[0] : null,
    maxAge: sorted.length ? sorted[sorted.length - 1] : null,
  };
}

export function demographics(screened: Enrollee[], testType: TestType) {
  const enrolled = screened.filter(isEnrolled);
  return {
    overall: summarize(enrolled),
    cases: summarize(enrolled.filter((e) => testResult(e, testType) === 1)),
    controls: summarize(enrolled.filter((e) => testResult(e, testType) === 0)),
  };
}

// ---------------------------------------------------------------------------
// Case-control matching (greedy 1:1, 3 scenarios)
// ---------------------------------------------------------------------------

export interface MatchScenario {
  scenario: string;
  matchedPairs: number;
  unmatchedCases: number;
  unusedControls: number;
  /** Share of ALL enrolled participants left unpaired by this scenario. */
  fractionDiscarded: number;
  /** Share of CASES specifically left unmatched — the loss that actually costs
   * analytic power, since every discarded case is an unrecoverable event. */
  fractionCasesDiscarded: number;
}

function greedyMatch(
  cases: Enrollee[],
  controls: Enrollee[],
  ok: (c: Enrollee, k: Enrollee) => boolean,
): number {
  const used = new Set<number>();
  let matched = 0;
  for (const c of cases) {
    for (let i = 0; i < controls.length; i++) {
      if (used.has(i)) continue;
      if (ok(c, controls[i])) {
        used.add(i);
        matched += 1;
        break;
      }
    }
  }
  return matched;
}

export function matchingStats(screened: Enrollee[], testType: TestType): MatchScenario[] {
  const enrolled = screened.filter(isEnrolled);
  const total = enrolled.length;
  const cases = enrolled.filter((e) => testResult(e, testType) === 1);
  const controls = enrolled.filter((e) => testResult(e, testType) === 0);

  const sameSite = (c: Enrollee, k: Enrollee) => c.mrc === k.mrc && c.village === k.village;
  const dateOk = (c: Enrollee, k: Enrollee) => {
    const a = parseDate(c.startdate);
    const b = parseDate(k.startdate);
    return a != null && b != null && Math.abs(daysBetween(a, b)) <= 14;
  };
  const ageOk = (c: Enrollee, k: Enrollee) =>
    c.agemonths_calculated != null &&
    k.agemonths_calculated != null &&
    Math.abs(c.agemonths_calculated - k.agemonths_calculated) <= 2;

  const scenarios: [string, (c: Enrollee, k: Enrollee) => boolean][] = [
    ["Site + village + date (±14d) + age (±2mo)", (c, k) => sameSite(c, k) && dateOk(c, k) && ageOk(c, k)],
    ["Site + village + date (±14d)", (c, k) => sameSite(c, k) && dateOk(c, k)],
    ["Site + village", sameSite],
  ];

  return scenarios.map(([scenario, ok]) => {
    const matched = greedyMatch(cases, controls, ok);
    return {
      scenario,
      matchedPairs: matched,
      unmatchedCases: cases.length - matched,
      unusedControls: controls.length - matched,
      fractionDiscarded: total ? (total - 2 * matched) / total : 0,
      fractionCasesDiscarded: cases.length ? (cases.length - matched) / cases.length : 0,
    };
  });
}

// ---------------------------------------------------------------------------
// Vaccine coverage charts
// ---------------------------------------------------------------------------

export function doseDistribution(screened: Enrollee[]) {
  const enrolled = screened.filter(isEnrolled);
  const counts = new Map<number, number>();
  for (const e of enrolled) {
    const d = e.vx_doses_received ?? 0;
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  const total = enrolled.length || 1;
  return [...counts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([doses, count]) => ({
      doses: String(doses),
      count,
      pct: (count / total) * 100,
    }));
}

export function coverageByWeek(screened: Enrollee[], granularity: TrendGranularity = "week") {
  const map = new Map<string, { week: string; n: number; d1: number; d3: number }>();
  for (const e of screened.filter(isEnrolled)) {
    const wk = granularity === "day" ? dayStart(e.startdate) : (e.enrollment_week ?? weekStart(e.startdate));
    if (!wk) continue;
    let p = map.get(wk);
    if (!p) {
      p = { week: wk, n: 0, d1: 0, d3: 0 };
      map.set(wk, p);
    }
    p.n += 1;
    const doses = e.vx_doses_received ?? 0;
    if (doses >= 1) p.d1 += 1;
    if (doses >= 3) p.d3 += 1;
  }
  return [...map.values()]
    .sort((a, b) => a.week.localeCompare(b.week))
    .map((p) => ({
      week: p.week,
      "≥1 Dose": p.n ? (p.d1 / p.n) * 100 : 0,
      "≥3 Doses": p.n ? (p.d3 / p.n) * 100 : 0,
    }));
}

export interface CoverageByAgeBin {
  x: number;        // bin left edge, in months
  label: string;    // e.g. "6–7"
  n: number;        // enrolled participants in this age bin
  covered: number;  // of those, how many received >= 1 dose
  pct: number;      // covered / n, as a percentage
  // Share of the bin at each dose count, as percentages. Stacked, these sum to
  // `pct` — the zero-dose remainder is deliberately left off the chart, so the
  // height of each bar still reads as "coverage", now split by dose count.
  d1: number;
  d2: number;
  d3: number;
  d4: number;
}

/**
 * Vaccine coverage by age at enrollment, bucketed into fixed-width age bins and
 * broken down by number of doses received. Bins with no participants are
 * omitted rather than plotted as 0% — an empty bin has no coverage to report,
 * and drawing it as zero would read as "nobody here was vaccinated".
 */
export function coverageByAge(screened: Enrollee[], binWidth = 2): CoverageByAgeBin[] {
  const enrolled = screened
    .filter(isEnrolled)
    .filter((e) => e.agemonths_calculated != null);
  if (enrolled.length === 0) return [];

  const bins = new Map<number, { n: number; doses: number[] }>();
  for (const e of enrolled) {
    const x = Math.floor((e.agemonths_calculated as number) / binWidth) * binWidth;
    let b = bins.get(x);
    if (!b) {
      b = { n: 0, doses: [0, 0, 0, 0, 0] };
      bins.set(x, b);
    }
    b.n += 1;
    // Anything above 4 is clamped into the top bucket rather than dropped.
    const d = Math.min(4, Math.max(0, e.vx_doses_received ?? 0));
    b.doses[d] += 1;
  }

  // Rounded so tooltips read "71.4", not "71.42857142857143".
  const share = (count: number, n: number) => Math.round((count / n) * 1000) / 10;

  return [...bins.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([x, b]) => {
      const covered = b.n - b.doses[0];
      return {
        x,
        label: binWidth === 1 ? `${x}` : `${x}–${x + binWidth - 1}`,
        n: b.n,
        covered,
        pct: share(covered, b.n),
        d1: share(b.doses[1], b.n),
        d2: share(b.doses[2], b.n),
        d3: share(b.doses[3], b.n),
        d4: share(b.doses[4], b.n),
      };
    });
}

export function ageAtVaccination(screened: Enrollee[]): HistBin[] {
  const doseFields: (keyof Enrollee)[] = [
    "vx_dose1_date",
    "vx_dose2_date",
    "vx_dose3_date",
    "vx_dose4_date",
  ];
  const data: { value: number; series: string }[] = [];
  for (const e of screened.filter((x) => isEnrolled(x) && x.vx_any === 1)) {
    const dob = parseDate(e.dob);
    if (!dob) continue;
    doseFields.forEach((f, i) => {
      const d = parseDate(e[f] as string | null);
      if (d) data.push({ value: daysBetween(d, dob) / 30.44, series: `Dose ${i + 1}` });
    });
  }
  // Floor of 20 months so the 18-month booster reference line always has a
  // bin to attach to, even for a country/date range where no child has
  // reached that age yet (e.g. Uganda early in the study).
  return histogram(data, 1, ["Dose 1", "Dose 2", "Dose 3", "Dose 4"], 20);
}

export function timeSinceLastDose(screened: Enrollee[]): HistBin[] {
  const data: { value: number; series: string }[] = [];
  for (const e of screened.filter((x) => isEnrolled(x) && x.vx_any === 1)) {
    const start = parseDate(e.startdate);
    if (!start) continue;
    const doses = [e.vx_dose1_date, e.vx_dose2_date, e.vx_dose3_date, e.vx_dose4_date]
      .map(parseDate)
      .filter((d): d is Date => d != null);
    if (!doses.length) continue;
    const last = new Date(Math.max(...doses.map((d) => d.getTime())));
    const weeks = daysBetween(start, last) / 7;
    if (weeks >= 0) data.push({ value: weeks, series: "Weeks" });
  }
  return histogram(data, 2, ["Weeks"]);
}

export function timeBetweenDoses(screened: Enrollee[]): HistBin[] {
  const data: { value: number; series: string }[] = [];
  for (const e of screened.filter((x) => isEnrolled(x) && (x.vx_doses_received ?? 0) >= 2)) {
    const dates = [e.vx_dose1_date, e.vx_dose2_date, e.vx_dose3_date, e.vx_dose4_date].map(parseDate);
    const pairs: [number, number, string][] = [
      [0, 1, "Dose 1→2"],
      [1, 2, "Dose 2→3"],
      [2, 3, "Dose 3→4"],
    ];
    for (const [a, b, label] of pairs) {
      const da = dates[a];
      const db = dates[b];
      if (da && db) {
        const weeks = daysBetween(db, da) / 7;
        if (weeks > 0) data.push({ value: weeks, series: label });
      }
    }
  }
  return histogram(data, 1, ["Dose 1→2", "Dose 2→3", "Dose 3→4"]);
}

// ---------------------------------------------------------------------------
// Microscopy: crosstab + concordance (empty-safe)
// ---------------------------------------------------------------------------

export interface Concordance {
  hasData: boolean;
  tp: number;
  tn: number;
  fp: number;
  fn: number;
  sensitivity: number | null;
  specificity: number | null;
  ppv: number | null;
  npv: number | null;
  agreement: number | null;
}

export function concordance(screened: Enrollee[]): Concordance {
  const both = screened.filter(
    (e) => isEnrolled(e) && (e.mic_positive === 0 || e.mic_positive === 1) && (e.result === 0 || e.result === 1),
  );
  const tp = both.filter((e) => e.result === 1 && e.mic_positive === 1).length;
  const tn = both.filter((e) => e.result === 0 && e.mic_positive === 0).length;
  const fp = both.filter((e) => e.result === 1 && e.mic_positive === 0).length;
  const fn = both.filter((e) => e.result === 0 && e.mic_positive === 1).length;
  const pct = (num: number, den: number) => (den ? (num / den) * 100 : null);
  return {
    hasData: both.length > 0,
    tp,
    tn,
    fp,
    fn,
    sensitivity: pct(tp, tp + fn),
    specificity: pct(tn, tn + fp),
    ppv: pct(tp, tp + fp),
    npv: pct(tn, tn + fn),
    agreement: pct(tp + tn, both.length),
  };
}

export interface MicroscopyCoverage {
  /** Every enrolled participant in the current filters. */
  eligible: number;
  /** Of those, how many the lab has a smear result for. */
  withResult: number;
  pct: number | null;
}

/** Share of all enrolled participants the lab has a smear result for. Counts
 *  every reading, including those past the complete-through date that the
 *  other microscopy figures leave out (see mic_read). */
export function microscopyCoverage(screened: Enrollee[]): MicroscopyCoverage {
  const eligible = screened.filter(isEnrolled);
  const withResult = eligible.filter((e) => e.mic_read).length;
  return {
    eligible: eligible.length,
    withResult,
    pct: eligible.length ? (withResult / eligible.length) * 100 : null,
  };
}

export interface MicroscopyProgressPoint {
  week: string;
  /** Enrolled that week with a smear result (any reading, cutoff ignored). */
  read: number;
  /** Enrolled that week the lab has no result for yet. */
  notRead: number;
  /** read as a % of everyone enrolled that week. */
  pct: number;
}

/** Enrolled participants per enrollment week, split by whether the lab has a
 *  smear result for them -- the week-by-week view of microscopyCoverage(), so
 *  like it this counts readings past the complete-through date. Every week in
 *  the range is listed, so a week with no enrollment shows as an empty bar. */
export function microscopyProgressByWeek(screened: Enrollee[]): MicroscopyProgressPoint[] {
  const enrolled = screened.filter(isEnrolled);
  const dates = enrolled.map((e) => parseDate(e.startdate)).filter((d): d is Date => d !== null);
  const per = new Map<string, { read: number; notRead: number }>();
  for (const b of bucketKeysInRange(dates, "week")) per.set(b, { read: 0, notRead: 0 });
  for (const e of enrolled) {
    const key = weekStart(e.startdate);
    const row = key ? per.get(key) : undefined;
    if (!row) continue;
    if (e.mic_read) row.read += 1;
    else row.notRead += 1;
  }
  return [...per.entries()].map(([week, r]) => ({
    week,
    read: r.read,
    notRead: r.notRead,
    pct: r.read + r.notRead ? Math.round((r.read / (r.read + r.notRead)) * 1000) / 10 : 0,
  }));
}

export interface PredictiveValuePoint {
  week: string;
  /** % of RDT+ that are microscopy+ (null when no RDT+ that week). */
  PPV: number | null;
  /** % of RDT− that are microscopy− (null when no RDT− that week). */
  NPV: number | null;
  rdtPos: number;
  rdtNeg: number;
}

/** Weekly RDT positive/negative predictive value against microscopy, by
 *  enrollment week -- the same bucketing as the R mock's
 *  calculate_concordance_by_week(). Covers only the weeks spanned by records
 *  that have both results, so weeks the lab hasn't read yet don't show as
 *  gaps running to today. */
export function predictiveValuesOverTime(screened: Enrollee[]): PredictiveValuePoint[] {
  const both = screened.filter(
    (e) => isEnrolled(e) && (e.mic_positive === 0 || e.mic_positive === 1) && (e.result === 0 || e.result === 1),
  );
  const dates = both.map((e) => parseDate(e.startdate)).filter((d): d is Date => d !== null);
  const buckets = bucketKeysInRange(dates, "week");
  const per = new Map<string, { tp: number; fp: number; tn: number; fn: number }>();
  for (const b of buckets) per.set(b, { tp: 0, fp: 0, tn: 0, fn: 0 });
  for (const e of both) {
    const key = weekStart(e.startdate);
    const row = key ? per.get(key) : undefined;
    if (!row) continue;
    if (e.result === 1) {
      if (e.mic_positive === 1) row.tp += 1;
      else row.fp += 1;
    } else if (e.mic_positive === 0) row.tn += 1;
    else row.fn += 1;
  }
  const pct = (num: number, den: number) => (den ? Math.round((num / den) * 1000) / 10 : null);
  return buckets.map((week) => {
    const r = per.get(week)!;
    return {
      week,
      PPV: pct(r.tp, r.tp + r.fp),
      NPV: pct(r.tn, r.tn + r.fn),
      rdtPos: r.tp + r.fp,
      rdtNeg: r.tn + r.fn,
    };
  });
}

/** log10 parasite density of microscopy-positive enrollees, split by RDT
 *  result, in half-log bins (the R mock's plot_parasite_density_by_rdt). */
export function parasiteDensityByRdt(screened: Enrollee[]): HistBin[] {
  const data = screened
    .filter(
      (e) =>
        isEnrolled(e) &&
        e.parasitedensity != null &&
        e.parasitedensity > 0 &&
        (e.result === 0 || e.result === 1),
    )
    .map((e) => ({
      value: Math.log10(e.parasitedensity as number),
      series: e.result === 1 ? "RDT+" : "RDT-",
    }));
  return histogram(data, 0.5, ["RDT+", "RDT-"]).map((b) => ({ ...b, label: b.x.toFixed(1) }));
}

// ---------------------------------------------------------------------------
// Vaccine-verification (coverage-visit) tracking
// ---------------------------------------------------------------------------

export interface VerificationSummary {
  needed: number;
  completed: number;
  outstanding: number;
}

/** Everyone the app flagged for a vaccine-coverage visit, waived or not. The
 *  table shows all of them (a waived one under "Not required", so the decision
 *  stays reviewable); only the summary cards drop the waived ones. */
export function verificationCandidates(screened: Enrollee[]): Enrollee[] {
  return screened.filter((e) => e.need_vac_cov === 1 && e.barcode);
}

export type VerificationState = "outstanding" | "done" | "not_required";

/** The single definition of a participant's verification state, so the table,
 *  the summary cards and the CSV export can't drift apart. A waiver wins over
 *  a completed visit, which wins over an outstanding one. */
export function verificationState(
  e: Enrollee,
  completedBarcodes: Set<string>,
  waived: Set<string>,
): VerificationState {
  if (waived.has(e.uniqueid)) return "not_required";
  if (e.barcode && completedBarcodes.has(e.barcode)) return "done";
  return "outstanding";
}

export function verificationSummary(
  screened: Enrollee[],
  completedBarcodes: Set<string>,
  waived: Set<string> = new Set(),
): VerificationSummary {
  const need = verificationCandidates(screened).filter((e) => !waived.has(e.uniqueid));
  const completed = need.filter((e) => completedBarcodes.has(e.barcode as string)).length;
  return { needed: need.length, completed, outstanding: need.length - completed };
}
