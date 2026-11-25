import { BadRequestException } from '@nestjs/common';

/**
 * The clinic's paper template: the Philippine Dental Association (PDA) Dental Chart.
 *   Page 1  Patient Information Record, Dental History, Medical History
 *   Page 2  Informed Consent
 *   Page 3  Dental Record Chart (intraoral examination)
 * Everything the forms offer is whitelisted here, so the server rejects anything that is not on the template.
 */

// ---- Dental Record Chart (page 3) ----
const range = (a: number, b: number) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => String(a + (b >= a ? i : -i)));
export const PERMANENT_TEETH = [...range(18, 11), ...range(21, 28), ...range(48, 41), ...range(31, 38)];
export const TEMPORARY_TEETH = [...range(55, 51), ...range(61, 65), ...range(85, 81), ...range(71, 75)];
export const ALL_TEETH = new Set([...PERMANENT_TEETH, ...TEMPORARY_TEETH]);

/** The PDA legend, exactly as printed on the chart. */
export const TOOTH_CODES = [
  '✓', 'D', 'M', 'MO', 'Im', 'Sp', 'Rf', 'Un',            // Condition
  'Am', 'Co', 'JC', 'Ab', 'Att', 'P', 'In', 'Imp', 'S', 'Rm', // Restorations & prosthetics
  'X', 'XO',                                               // Surgery
];
const CODE_LOOKUP = new Map(TOOTH_CODES.map((c) => [c.toLowerCase(), c]));

/** Charts saved before the PDA legend existed used plain words. Map them once, on read. */
const LEGACY: Record<string, string> = { cavity: 'D', filled: 'Co', crown: 'JC', 'root canal': 'Co', missing: 'M', 'needs extraction': 'X' };

export function normalizeChart(chart: Record<string, string> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [tooth, v] of Object.entries(chart || {})) {
    const key = String(v || '').trim();
    if (!key) continue;
    const mapped = LEGACY[key.toLowerCase()];
    out[tooth] = mapped || key;
  }
  return out;
}

export function validateChart(chart: any): Record<string, string> {
  if (chart == null || typeof chart !== 'object' || Array.isArray(chart)) throw new BadRequestException('The dental chart must be a list of teeth and codes.');
  const out: Record<string, string> = {};
  for (const [tooth, v] of Object.entries(chart)) {
    if (!ALL_TEETH.has(tooth)) throw new BadRequestException(`${tooth} is not a tooth number on the PDA chart.`);
    const tokens = String(v ?? '').split(/[\s,/+]+/).filter(Boolean);
    const codes: string[] = [];
    for (const t of tokens) {
      const code = CODE_LOOKUP.get(t.toLowerCase()) || (t === 'v' ? '✓' : undefined);
      if (!code) throw new BadRequestException(`"${t}" on tooth ${tooth} is not a code from the PDA legend.`);
      if (!codes.includes(code)) codes.push(code);
    }
    if (codes.length) out[tooth] = codes.join(' ');
  }
  return out;
}

// ---- other sections of page 3 ----
export const XRAY = ['Periapical', 'Panoramic', 'Cephalometric', 'Occlusal (Upper/Lower)', 'Others'];
export const PERIO = ['Gingivitis', 'Early Periodontitis', 'Moderate Periodontitis', 'Advanced Periodontitis'];
export const OCCLUSION = ['Class (Molar)', 'Overjet', 'Overbite', 'Midline Deviation', 'Crossbite'];
export const APPLIANCES = ['Orthodontic', 'Stayplate', 'Others'];
export const TMD = ['Clenching', 'Clicking', 'Trismus', 'Muscle Spasm'];

// ---- Medical history (page 1) ----
export const YES_NO_QUESTIONS = ['goodHealth', 'underTreatment', 'seriousIllness', 'hospitalized', 'medication', 'tobacco', 'alcoholDrugs', 'allergic'];
export const DETAIL_QUESTIONS = ['underTreatment', 'seriousIllness', 'hospitalized', 'medication'];
export const ALLERGENS = ['Local Anesthetic (ex. Lidocaine)', 'Penicillin, Antibiotics', 'Sulfa drugs', 'Aspirin', 'Latex', 'Others'];
export const CONDITIONS = [
  'High Blood Pressure', 'Low Blood Pressure', 'Epilepsy / Convulsions', 'AIDS or HIV Infection', 'Sexually Transmitted disease',
  'Stomach Troubles / Ulcers', 'Fainting Seizure', 'Rapid Weight Loss', 'Radiation Therapy', 'Joint Replacement / Implant',
  'Heart Surgery', 'Heart Attack', 'Thyroid Problem', 'Heart Disease', 'Heart Murmur', 'Hepatitis / Liver Disease',
  'Rheumatic Fever', 'Hay Fever / Allergies', 'Respiratory Problems', 'Hepatitis / Jaundice', 'Tuberculosis', 'Swollen ankles',
  'Kidney disease', 'Diabetes', 'Chest pain', 'Stroke', 'Cancer / Tumors', 'Anemia', 'Angina', 'Asthma', 'Emphysema',
  'Bleeding Problems', 'Blood Diseases', 'Head Injuries', 'Arthritis / Rheumatism', 'Other',
];

// ---- Informed consent (page 2): one initial line per paragraph ----
export const CONSENT_SECTIONS = [
  'Treatment to be done', 'Drugs & medications', 'Changes in treatment plan', 'Radiograph', 'Removal of teeth',
  'Crowns (caps) & bridges', 'Endodontics (root canal)', 'Periodontal disease', 'Fillings', 'Dentures',
];

// ---- helpers ----
const str = (v: any, max = 300) => {
  if (v == null || v === '') return '';
  if (typeof v !== 'string' && typeof v !== 'number') throw new BadRequestException('A text field has an invalid value.');
  return String(v).trim().slice(0, max);
};
const yn = (v: any, label: string) => {
  const s = str(v, 3).toLowerCase();
  if (s && s !== 'yes' && s !== 'no') throw new BadRequestException(`${label} must be Yes or No.`);
  return s;
};
const pick = (v: any, allowed: string[], label: string) => {
  if (v == null) return [];
  if (!Array.isArray(v)) throw new BadRequestException(`${label} must be a list.`);
  const out: string[] = [];
  for (const x of v) {
    if (!allowed.includes(x)) throw new BadRequestException(`"${x}" is not an option for ${label}.`);
    if (!out.includes(x)) out.push(x);
  }
  return out;
};
const isoDate = (v: any, label: string) => {
  const s = str(v, 10);
  if (s && !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new BadRequestException(`${label} must be a date.`);
  return s;
};

export function validateExam(e: any) {
  if (e == null || typeof e !== 'object') throw new BadRequestException('The examination section is invalid.');
  return {
    examDate: isoDate(e.examDate, 'Exam date'),
    xray: pick(e.xray, XRAY, 'X-ray taken'), xrayTooth: str(e.xrayTooth, 40), xrayOthers: str(e.xrayOthers, 120),
    perio: pick(e.perio, PERIO, 'Periodontal screening'),
    occlusion: pick(e.occlusion, OCCLUSION, 'Occlusion'),
    appliances: pick(e.appliances, APPLIANCES, 'Appliances'), appliancesOther: str(e.appliancesOther, 120),
    tmd: pick(e.tmd, TMD, 'TMD'),
  };
}

export function validateMedical(m: any) {
  if (m == null || typeof m !== 'object') throw new BadRequestException('The medical history is invalid.');
  const q: Record<string, string> = {};
  for (const k of YES_NO_QUESTIONS) q[k] = yn(m.q?.[k], 'Each medical question');
  const detail: Record<string, string> = {};
  for (const k of DETAIL_QUESTIONS) detail[k] = str(m.detail?.[k], 300);
  return {
    physician: str(m.physician, 120), specialty: str(m.specialty, 120), physicianAddress: str(m.physicianAddress, 200), physicianPhone: str(m.physicianPhone, 40),
    q, detail,
    allergies: pick(m.allergies, ALLERGENS, 'Allergies'), allergyOther: str(m.allergyOther, 120),
    bleedingTime: str(m.bleedingTime, 60),
    pregnant: yn(m.pregnant, 'Pregnant'), nursing: yn(m.nursing, 'Nursing'), birthControl: yn(m.birthControl, 'Birth control pills'),
    bloodType: str(m.bloodType, 10), bloodPressure: str(m.bloodPressure, 20),
    conditions: pick(m.conditions, CONDITIONS, 'Conditions'), conditionOther: str(m.conditionOther, 120),
  };
}

export function validateConsent(c: any) {
  if (c == null || typeof c !== 'object') throw new BadRequestException('The consent record is invalid.');
  const signerRole = str(c.signerRole, 30);
  if (signerRole && !['Patient', 'Parent / Guardian'].includes(signerRole)) throw new BadRequestException('Signed by must be Patient or Parent / Guardian.');
  const out = {
    initials: pick(c.initials, CONSENT_SECTIONS, 'Initialed sections'),
    understood: !!c.understood,
    signedBy: str(c.signedBy, 120), signerRole,
    dentistName: str(c.dentistName, 120), dentistSigned: !!c.dentistSigned,
    signedAt: isoDate(c.signedAt, 'Date signed'),
  };
  if (out.understood && (!out.signedBy || !out.signedAt)) throw new BadRequestException('Enter who signed and the date before marking the consent as signed.');
  if (out.understood && out.initials.length < CONSENT_SECTIONS.length) throw new BadRequestException('Every consent paragraph must be initialed before the consent can be marked as signed.');
  return out;
}
