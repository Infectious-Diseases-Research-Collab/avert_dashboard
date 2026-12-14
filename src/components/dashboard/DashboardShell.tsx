"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { createClient } from "@/lib/supabase/client";
import {
  OverviewSection,
  VaccineCoverageSection,
  MicroscopySection,
  VerificationSection,
  DataQualitySection,
  DownloadSection,
  fmtLongDate,
} from "@/components/dashboard/sections";
import { AdminSection } from "@/components/dashboard/AdminSection";
import type { TestType } from "@/lib/metrics";
import type {
  AppliedCorrection,
  Country,
  DataQualityIssue,
  DataQualityAuditEntry,
  Enrollee,
  Facility,
  Profile,
} from "@/lib/types";

type SectionKey =
  | "overview"
  | "vaccineCoverage"
  | "microscopy"
  | "verification"
  | "dataQuality"
  | "download"
  | "admin";

const SECTIONS: Record<SectionKey, React.ComponentType<React.ComponentProps<typeof OverviewSection>>> = {
  overview: OverviewSection,
  vaccineCoverage: VaccineCoverageSection,
  microscopy: MicroscopySection,
  verification: VerificationSection,
  dataQuality: DataQualitySection,
  download: DownloadSection,
  // Takes no section props — it fetches its own data (admin-only server
  // routes), unlike every other section which reads from the filtered
  // enrollee list. A component accepting fewer props than the record's
  // type still satisfies it structurally.
  admin: AdminSection,
};

function daysAgoISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Format a run timestamp in UTC so it reads the same for every viewer. */
function fmtDataPull(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`
  );
}

export function DashboardShell({
  profile,
  facilities,
  enrollees,
  completedBarcodes,
  waivedVerification,
  issues,
  auditLog,
  corrections,
  villageLookup,
  lastDataPull,
  microscopyThrough,
}: {
  profile: Profile;
  facilities: Facility[];
  enrollees: Enrollee[];
  completedBarcodes: string[];
  waivedVerification: string[];
  issues: DataQualityIssue[];
  auditLog: DataQualityAuditEntry[];
  corrections: AppliedCorrection[];
  villageLookup: [string, string][];
  lastDataPull: string | null;
  /** Per country, the date through which every lab smear has been read. */
  microscopyThrough: Partial<Record<Country, string>>;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const canSwitchCountry = profile.country_access === "BOTH";
  const supabase = useMemo(() => createClient(), []);

  const [section, setSection] = useState<SectionKey>("overview");
  const [country, setCountry] = useState<Country>(
    canSwitchCountry ? "UG" : (profile.country_access as Country),
  );
  const [mrc, setMrc] = useState<string>("all");
  const [from, setFrom] = useState<string>(daysAgoISO(180));
  const [to, setTo] = useState<string>(new Date().toISOString().slice(0, 10));
  // Date-of-birth window, empty by default (no restriction). Separate from the
  // enrollment date range above: this narrows to a birth cohort, e.g. only
  // children born on or after 2025-01-01. Burkina Faso data is only
  // meaningful from 2025-01-01 onward, so default dobFrom accordingly.
  const [dobFrom, setDobFrom] = useState<string>(country === "BF" ? "2025-01-01" : "");
  const [dobTo, setDobTo] = useState<string>("");
  const [testType, setTestType] = useState<TestType>("rdt");

  const completedSet = useMemo(() => new Set(completedBarcodes), [completedBarcodes]);
  const waivedSet = useMemo(() => new Set(waivedVerification), [waivedVerification]);

  // Facilities available for the current country filter.
  const facilityOptions = useMemo(
    () => facilities.filter((f) => f.country === country),
    [facilities, country],
  );
  // mrc codes are only unique within a country (UG and BF both have a 027), so
  // this has to be built from the current country's facilities alone. Everything
  // it's looked up against in sectionProps is scoped to the same country.
  const facilityNames = useMemo(
    () => new Map(facilityOptions.map((f) => [f.mrc, f.name])),
    [facilityOptions],
  );
  const villageNames = useMemo(() => new Map(villageLookup), [villageLookup]);

  const filtered = useMemo(() => {
    return enrollees.filter((e) => {
      if (e.country !== country) return false;
      if (mrc !== "all" && e.mrc !== mrc) return false;
      if (e.startdate) {
        if (from && e.startdate < from) return false;
        if (to && e.startdate > to) return false;
      }
      if (e.dob) {
        if (dobFrom && e.dob < dobFrom) return false;
        if (dobTo && e.dob > dobTo) return false;
      }
      return true;
    });
  }, [enrollees, country, mrc, from, to, dobFrom, dobTo]);

  const filteredIssues = useMemo(
    () => issues.filter((i) => i.country === country),
    [issues, country],
  );
  const filteredAuditLog = useMemo(
    () => auditLog.filter((a) => a.country === country),
    [auditLog, country],
  );
  const filteredCorrections = useMemo(
    () => corrections.filter((c) => c.country === country),
    [corrections, country],
  );

  const downloadQuery = useMemo(() => {
    const p = new URLSearchParams();
    p.set("country", country);
    if (mrc !== "all") p.set("mrc", mrc);
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    // Deliberately excludes the date-of-birth filter: that narrows the figures
    // shown on screen only, and does not scope the downloadable dataset.
    return p.toString();
  }, [country, mrc, from, to]);

  const Section = SECTIONS[section];
  const sectionProps = {
    enrollees: filtered,
    testType,
    country,
    // Country-scoped so the map only plots sites the current filter covers.
    facilities: facilityOptions,
    facilityNames,
    villageNames,
    completedBarcodes: completedSet,
    waivedVerification: waivedSet,
    issues: filteredIssues,
    auditLog: filteredAuditLog,
    corrections: filteredCorrections,
    downloadQuery,
    siteSelected: mrc !== "all",
    selectedMrc: mrc === "all" ? null : mrc,
    microscopyThrough: microscopyThrough[country] ?? null,
  };

  const navItems: SectionKey[] = [
    "overview",
    "vaccineCoverage",
    "microscopy",
    "verification",
    "dataQuality",
    "download",
    ...(profile.is_admin ? (["admin"] as const) : []),
  ];

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top bar */}
      <header className="sticky top-0 z-20 bg-[var(--surface)] border-b border-[var(--border)]">
        <div className="flex items-center justify-between px-5 h-14">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 shrink-0 rounded-lg bg-[var(--primary)] text-[var(--primary-fg)] grid place-items-center font-bold text-sm">
              A
            </div>
            <div className="min-w-0">
              <div className="font-semibold leading-none">{t("app.title")}</div>
              <div className="muted text-xs truncate">{t("app.subtitle")}</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <LanguageSwitcher />
            <span className="muted text-sm hidden sm:block">{profile.full_name ?? profile.email}</span>
            <a
              href="/reset-password"
              className="text-sm rounded-lg border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--surface-2)] hidden sm:inline-block"
            >
              {t("auth.changePassword")}
            </a>
            <form action="/auth/signout" method="post">
              <button className="text-sm rounded-lg border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--surface-2)]">
                {t("nav.signOut")}
              </button>
            </form>
          </div>
        </div>

        {/* Nav tabs */}
        <nav className="px-3 flex gap-1 overflow-x-auto">
          {navItems.map((key) => (
            <button
              key={key}
              onClick={() => {
                // Usage logging (see supabase/schema.sql `access_log`) — fire
                // and forget, must never block or break tab navigation.
                if (key !== section) {
                  void supabase
                    .rpc("log_access_event", { p_event: "section_view", p_section: key })
                    .then(
                      () => {},
                      () => {},
                    );
                }
                setSection(key);
              }}
              className={`px-3 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition-colors ${
                section === key
                  ? "border-[var(--primary)] text-[var(--primary)]"
                  : "border-transparent muted hover:text-[var(--text)]"
              }`}
            >
              {t(`nav.${key}`)}
            </button>
          ))}
        </nav>
      </header>

      {/* Filter bar */}
      <div className="bg-[var(--surface-2)] border-b border-[var(--border)] px-5 py-3">
        <div className="flex flex-wrap items-end gap-3 text-sm">
          {canSwitchCountry && (
            <Field label={t("filters.country")}>
              <select
                value={country}
                onChange={(e) => {
                  const next = e.target.value as Country;
                  setCountry(next);
                  setMrc("all");
                  setDobFrom(next === "BF" ? "2025-01-01" : "");
                }}
                className="select"
              >
                <option value="UG">{t("countries.UG")}</option>
                <option value="BF">{t("countries.BF")}</option>
              </select>
            </Field>
          )}
          <Field label={t("filters.facility")}>
            <select value={mrc} onChange={(e) => setMrc(e.target.value)} className="select">
              <option value="all">{t("filters.allFacilities")}</option>
              {facilityOptions.map((f) => (
                <option key={`${f.country}-${f.mrc}`} value={f.mrc}>
                  {f.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("filters.from")}>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="select" />
          </Field>
          <Field label={t("filters.to")}>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="select" />
          </Field>
          <Field label={t("filters.dobFrom")}>
            <input
              type="date"
              value={dobFrom}
              onChange={(e) => setDobFrom(e.target.value)}
              className="select"
            />
          </Field>
          <Field label={t("filters.dobTo")}>
            <input type="date" value={dobTo} onChange={(e) => setDobTo(e.target.value)} className="select" />
          </Field>
          <Field label={t("filters.caseDefinition")}>
            <select
              value={testType}
              onChange={(e) => setTestType(e.target.value as TestType)}
              className="select"
            >
              <option value="rdt">{t("filters.rdt")}</option>
              <option value="microscopy">{t("filters.microscopy")}</option>
            </select>
          </Field>
          {/* Microscopy figures stop at the lab's complete-through date
              (see page.tsx); say so wherever microscopy defines cases. */}
          {testType === "microscopy" && microscopyThrough[country] && (
            <div className="self-end pb-2 muted text-xs italic">
              {t("filters.microscopyThrough", { date: fmtLongDate(microscopyThrough[country]!, locale) })}
            </div>
          )}
          <div className="ml-auto self-end muted text-xs">
            {t("app.lastDataPull")}:{" "}
            <span className="font-medium text-[var(--text)]">
              {lastDataPull ? fmtDataPull(lastDataPull) : "—"}
            </span>
          </div>
        </div>
      </div>

      {/* Content */}
      <main className="flex-1 p-5 max-w-[1400px] w-full mx-auto">
        <Section {...sectionProps} />
      </main>

      <style>{`
        .select {
          background: var(--surface);
          border: 1px solid var(--border);
          border-radius: 8px;
          padding: 6px 10px;
          color: var(--text);
          outline: none;
        }
        .select:focus { border-color: var(--primary); }
      `}</style>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="muted text-xs font-medium">{label}</span>
      {children}
    </label>
  );
}
