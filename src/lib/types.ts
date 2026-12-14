export type Country = "UG" | "BF";
export type CountryAccess = Country | "BOTH";
export type Locale = "en" | "fr";

export interface Profile {
  email: string;
  country_access: CountryAccess;
  is_admin: boolean;
  default_locale: Locale;
  full_name: string | null;
}

export interface Facility {
  country: Country;
  mrc: string;
  name: string;
  district: string | null;
  region: string | null;
  transmission_zone: string | null;
  /** Null until the coordinate seed has been run (Uganda sites have none yet). */
  latitude: number | null;
  longitude: number | null;
}

export interface Enrollee {
  uniqueid: string;
  country: Country;
  subjid: string | null;
  barcode: string | null;
  mrc: string | null;
  district: string | null;
  subcounty: string | null;
  parish: string | null;
  village: string | null;
  startdate: string | null;
  enrollment_week: string | null;
  dob: string | null;
  agemonths_calculated: number | null;
  age_eligible: number | null;
  mal_test_eligible: number | null;
  consent_eligible: number | null;
  /** Main consent given (1) or refused (0); null when the form stopped
   *  before the consent question. Generated from raw->>'consent'. */
  consent: number | null;
  gender: number | null;
  sex: number | null;
  result: number | null;
  /** Malaria test the clinic diagnosed with, whose outcome is `result`:
   *  1 = RDT, 0 = microscopy. */
  diagnostic: number | null;
  vx_card: number | null;
  need_vac_cov: number | null;
  vx_any: number | null;
  vx_doses_received: number | null;
  vx_dose1_date: string | null;
  vx_dose2_date: string | null;
  vx_dose3_date: string | null;
  vx_dose4_date: string | null;
  // Why the participant had no vaccine card, and the free text when that
  // reason is "Other" (96). Both are projected out of the raw jsonb rather
  // than being typed columns, so they arrive as text, not numbers.
  vx_card_no?: string | null;
  vx_card_no_oth?: string | null;
  // Blood-smear fields, null until blood_smear.csv is loaded.
  parasitedensity?: number | null;
  mic_positive?: number | null;
  slidequality?: number | null;
  /** The lab has a smear result for this barcode, whether or not it falls
   *  within the complete-through window (mic_positive is only set inside it).
   *  Drives microscopy coverage. */
  mic_read?: boolean;
}

export interface VaccinationStatus {
  barcode: string;
  country: Country;
  startdate: string | null;
  vx_card: number | null;
  vx_doses_received: number | null;
}

export interface DataQualityIssue {
  id: number;
  country: Country;
  check_code: string;
  severity: "error" | "warning" | "info";
  uniqueid: string | null;
  subjid: string | null;
  barcode: string | null;
  mrc: string | null;
  field: string | null;
  description: string;
  description_fr: string;
  status: "open" | "resolved" | "dismissed";
  detected_at: string;
  resolved_at: string | null;
  dismissed_at?: string | null;
  dismissed_by?: string | null;
  /** The pair's other barcode, on checks that compare two records. */
  related_barcode?: string | null;
  /** Last-visit barcode of this issue's record, when first_enroll = 0. */
  previous_barcode?: string | null;
  /** Last-visit barcode of the related_barcode record, when first_enroll = 0. */
  related_previous_barcode?: string | null;
}

/** A row dropped by upload_to_supabase.py's dedupe_on_conflict() when two
 *  vaccination_status/blood_smear interviews collided on the same barcode
 *  (that table's primary key, so only one of them can ever be live). Kept
 *  here, append-only, so the record that got dropped is inspectable from a
 *  duplicate_barcode_* Data Quality issue instead of only described in text. */
export interface DuplicateRecord {
  id: number;
  country: Country;
  source_table: string;
  barcode: string;
  dropped_uniqueid: string | null;
  kept_uniqueid: string | null;
  raw: Record<string, unknown>;
  lastmod: string | null;
  recorded_at: string;
}

export interface DataQualityAuditEntry {
  id: number;
  issue_id: number;
  country: Country;
  check_code: string;
  subjid: string | null;
  barcode: string | null;
  mrc: string | null;
  action: "dismissed" | "reopened";
  actor: string;
  acted_at: string;
}

/** A correction applied centrally in avert_data before upload (an audittrail
 *  row whose new_sourcefile starts with "corrections/"), from the
 *  applied_corrections view. subjid and mrc are joined from enrollee. */
export interface AppliedCorrection {
  id: number;
  country: Country;
  uniqueid: string | null;
  subjid: string | null;
  barcode: string | null;
  mrc: string | null;
  fieldname: string | null;
  old_value: string | null;
  new_value: string | null;
  new_lastmod: string | null;
  new_sourcefile: string | null;
  correction_reason: string | null;
  correction_source_document: string | null;
  correction_verified_by: string | null;
}

/** A clinic's decision that an "Other"-reason participant does not in fact
 *  need a vaccine-coverage visit. Only rows with required = false matter;
 *  turning one back on leaves the row behind with required = true. */
export interface VerificationWaiver {
  uniqueid: string;
  required: boolean;
}
