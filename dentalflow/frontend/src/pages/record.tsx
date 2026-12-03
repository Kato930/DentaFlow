import { useState } from 'react';
import { Patient, patch, today } from '../api';
import { errText, Msg } from '../components';

/**
 * The clinic's paper template, the Philippine Dental Association (PDA) Dental Chart, as screens.
 * Secretary and dentist fill these in; the server checks every value against the same lists (backend/src/records/pda.ts).
 */

// ---------- lists copied from the paper form ----------
const range = (a: number, b: number) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => String(a + (b >= a ? i : -i)));
const UPPER_RIGHT = range(18, 11), UPPER_LEFT = range(21, 28), LOWER_RIGHT = range(48, 41), LOWER_LEFT = range(31, 38);
const TEMP_UR = range(55, 51), TEMP_UL = range(61, 65), TEMP_LR = range(85, 81), TEMP_LL = range(71, 75);

const LEGEND: { title: string; codes: [string, string][] }[] = [
  { title: 'Condition', codes: [['✓', 'Present teeth'], ['D', 'Decayed (caries indicated for filling)'], ['M', 'Missing due to caries'], ['MO', 'Missing due to other causes'], ['Im', 'Impacted tooth'], ['Sp', 'Supernumerary tooth'], ['Rf', 'Root fragment'], ['Un', 'Unerupted']] },
  { title: 'Restorations & Prosthetics', codes: [['Am', 'Amalgam filling'], ['Co', 'Composite filling'], ['JC', 'Jacket crown'], ['Ab', 'Abutment'], ['Att', 'Attachment'], ['P', 'Pontic'], ['In', 'Inlay'], ['Imp', 'Implant'], ['S', 'Sealants'], ['Rm', 'Removable denture']] },
  { title: 'Surgery', codes: [['X', 'Extraction due to caries'], ['XO', 'Extraction due to other causes']] },
];
const XRAY = ['Periapical', 'Panoramic', 'Cephalometric', 'Occlusal (Upper/Lower)', 'Others'];
const PERIO = ['Gingivitis', 'Early Periodontitis', 'Moderate Periodontitis', 'Advanced Periodontitis'];
const OCCLUSION = ['Class (Molar)', 'Overjet', 'Overbite', 'Midline Deviation', 'Crossbite'];
const APPLIANCES = ['Orthodontic', 'Stayplate', 'Others'];
const TMD = ['Clenching', 'Clicking', 'Trismus', 'Muscle Spasm'];

const QUESTIONS: { key: string; text: string; detail?: string }[] = [
  { key: 'goodHealth', text: '1. Are you in good health?' },
  { key: 'underTreatment', text: '2. Are you under medical treatment now?', detail: 'If so, what is the condition being treated?' },
  { key: 'seriousIllness', text: '3. Have you ever had serious illness or surgical operation?', detail: 'If so, what illness or operation?' },
  { key: 'hospitalized', text: '4. Have you ever been hospitalized?', detail: 'If so, when and why?' },
  { key: 'medication', text: '5. Are you taking any prescription/non-prescription medication?', detail: 'If so, please specify' },
  { key: 'tobacco', text: '6. Do you use tobacco products?' },
  { key: 'alcoholDrugs', text: '7. Do you use alcohol, cocaine or other dangerous drugs?' },
  { key: 'allergic', text: '8. Are you allergic to any of the following?' },
];
const ALLERGENS = ['Local Anesthetic (ex. Lidocaine)', 'Penicillin, Antibiotics', 'Sulfa drugs', 'Aspirin', 'Latex', 'Others'];
const CONDITIONS = [
  'High Blood Pressure', 'Low Blood Pressure', 'Epilepsy / Convulsions', 'AIDS or HIV Infection', 'Sexually Transmitted disease',
  'Stomach Troubles / Ulcers', 'Fainting Seizure', 'Rapid Weight Loss', 'Radiation Therapy', 'Joint Replacement / Implant',
  'Heart Surgery', 'Heart Attack', 'Thyroid Problem', 'Heart Disease', 'Heart Murmur', 'Hepatitis / Liver Disease',
  'Rheumatic Fever', 'Hay Fever / Allergies', 'Respiratory Problems', 'Hepatitis / Jaundice', 'Tuberculosis', 'Swollen ankles',
  'Kidney disease', 'Diabetes', 'Chest pain', 'Stroke', 'Cancer / Tumors', 'Anemia', 'Angina', 'Asthma', 'Emphysema',
  'Bleeding Problems', 'Blood Diseases', 'Head Injuries', 'Arthritis / Rheumatism', 'Other',
];
const CONSENT_SECTIONS: [string, string][] = [
  ['Treatment to be done', 'Consent to treatment by the dentist after the procedure, risks and benefits are explained.'],
  ['Drugs & medications', 'Antibiotics, analgesics and other medications can cause allergic reactions.'],
  ['Changes in treatment plan', 'The plan may change or grow with what is found during treatment.'],
  ['Radiograph', 'An X-ray may be needed as a diagnostic aid; it gives no 100% assurance.'],
  ['Removal of teeth', 'Alternatives to extraction, and the risks of having teeth removed.'],
  ['Crowns (caps) & bridges', 'Sensitivity, temporary crowns, and returning for permanent cementation.'],
  ['Endodontics (root canal)', 'No guarantee a root canal will save the tooth; complications can occur.'],
  ['Periodontal disease', 'Gum and bone disease, and the alternative treatment plans.'],
  ['Fillings', 'Care after fillings, possible sensitivity, and that a larger filling or crown may be needed.'],
  ['Dentures', 'Difficulties with dentures, adjustments, remakes and charges.'],
];

type Saved = () => void;

function useSave(patientId: number, onSaved: Saved) {
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (body: object) => {
    setErr(''); setInfo(''); setBusy(true);
    try {
      await patch(`/patients/${patientId}/clinical`, body);
      setInfo(`Record Updated · ${new Date().toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })}`);
      onSaved();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  return { err, info, busy, save };
}

const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

function Checks({ options, value, onChange, disabled }: { options: string[]; value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  return (
    <div className="checks">
      {options.map((o) => (
        <label key={o}><input type="checkbox" style={{ width: 'auto' }} disabled={disabled} checked={value.includes(o)} onChange={() => onChange(toggleIn(value, o))} /> {o}</label>
      ))}
    </div>
  );
}

function YesNo({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <span className="yesno">
      {['yes', 'no'].map((v) => (
        <label key={v}><input type="radio" style={{ width: 'auto' }} checked={value === v} onChange={() => onChange(v)} /> {v === 'yes' ? 'Yes' : 'No'}</label>
      ))}
      <button type="button" className="small secondary" style={{ visibility: value ? 'visible' : 'hidden' }} onClick={() => onChange('')}>Clear</button>
    </span>
  );
}

// =================== Page 1: Patient Information Record (read-only view; the secretary edits it in the form) ===================
export function InfoView({ p }: { p: Patient & Record<string, any> }) {
  const f = (label: string, v?: string | null) => <div><div className="muted">{label}</div>{v || '—'}</div>;
  return (
    <>
      <div className="card">
        <h2>Patient information record</h2>
        <div className="grid cols-3">
          {f('Last name', p.lastName)}{f('First name', p.firstName)}{f('Middle name', p.middleName)}
          {f('Birthdate', p.birthday)}{f('Sex', p.sex)}{f('Nickname', p.nickname)}
          {f('Religion', p.religion)}{f('Nationality', p.nationality)}{f('Occupation', p.occupation)}
          {f('Home address', p.address)}{f('Home no.', p.homePhone)}{f('Office no.', p.officePhone)}
          {f('Cel/Mobile no.', p.phone)}{f('Fax no.', p.faxNo)}{f('Email add', p.email)}
          {f('Dental insurance', p.dentalInsurance)}{f('Effective date', p.insuranceEffectiveDate)}
        </div>
        <h3>For minors</h3>
        <div className="grid cols-3">{f('Parent / guardian’s name', p.guardianName)}{f('Occupation', p.guardianOccupation)}</div>
        <div className="grid cols-3" style={{ marginTop: '.6rem' }}>
          {f('Whom may we thank for referring you?', p.referredBy)}{f('Reason for dental consultation', p.consultReason)}
        </div>
      </div>
      <div className="card">
        <h2>Dental history</h2>
        <div className="grid cols-3">{f('Previous dentist', p.previousDentist)}{f('Last dental visit', p.lastDentalVisit)}{f('Other notes', p.dentalHistory)}</div>
      </div>
    </>
  );
}

// =================== Page 1: Medical history ===================
export function MedicalForm({ p, onSaved }: { p: Patient & Record<string, any>; onSaved: Saved }) {
  const m0 = p.medical || {};
  const [m, setM] = useState<any>({ allergies: [], conditions: [], ...m0, q: { ...(m0.q || {}) }, detail: { ...(m0.detail || {}) } });
  const { err, info, busy, save } = useSave(p.id, onSaved);
  const set = (k: string) => (e: { target: { value: string } }) => setM({ ...m, [k]: e.target.value });
  const showWomen = !p.sex || p.sex === 'Female';
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); save({ medical: m }); }}>
      <h2>Medical history</h2>
      <Msg kind="error">{err}</Msg><Msg kind="ok">{info}</Msg>
      <div className="form-grid">
        <div className="field"><label>Name of physician: Dr.</label><input value={m.physician || ''} onChange={set('physician')} /></div>
        <div className="field"><label>Specialty, if applicable</label><input value={m.specialty || ''} onChange={set('specialty')} /></div>
        <div className="field"><label>Office address</label><input value={m.physicianAddress || ''} onChange={set('physicianAddress')} /></div>
        <div className="field"><label>Office number</label><input value={m.physicianPhone || ''} onChange={set('physicianPhone')} /></div>
      </div>
      {QUESTIONS.map((q) => (
        <div className="field" key={q.key}>
          <div className="row between"><span>{q.text}</span><YesNo value={m.q[q.key] || ''} onChange={(v) => setM({ ...m, q: { ...m.q, [q.key]: v } })} /></div>
          {q.detail && m.q[q.key] === 'yes' && <input placeholder={q.detail} value={m.detail[q.key] || ''} onChange={(e) => setM({ ...m, detail: { ...m.detail, [q.key]: e.target.value } })} />}
          {q.key === 'allergic' && (m.q.allergic === 'yes' || (m.allergies || []).length > 0) && (
            <>
              <Checks options={ALLERGENS} value={m.allergies || []} onChange={(v) => setM({ ...m, allergies: v })} />
              {(m.allergies || []).includes('Others') && <input placeholder="Other allergy" value={m.allergyOther || ''} onChange={set('allergyOther')} />}
            </>
          )}
        </div>
      ))}
      <div className="form-grid">
        <div className="field"><label>9. Bleeding time</label><input value={m.bleedingTime || ''} onChange={set('bleedingTime')} /></div>
        <div className="field"><label>11. Blood type</label><input value={m.bloodType || ''} onChange={set('bloodType')} /></div>
        <div className="field"><label>12. Blood pressure</label><input value={m.bloodPressure || ''} onChange={set('bloodPressure')} /></div>
      </div>
      {showWomen && (
        <div className="field">
          <label>10. For women only</label>
          <div className="row between"><span>Are you pregnant?</span><YesNo value={m.pregnant || ''} onChange={(v) => setM({ ...m, pregnant: v })} /></div>
          <div className="row between"><span>Are you nursing?</span><YesNo value={m.nursing || ''} onChange={(v) => setM({ ...m, nursing: v })} /></div>
          <div className="row between"><span>Are you taking birth control pills?</span><YesNo value={m.birthControl || ''} onChange={(v) => setM({ ...m, birthControl: v })} /></div>
        </div>
      )}
      <div className="field">
        <label>13. Do you have or have you had any of the following? Check which apply</label>
        <Checks options={CONDITIONS} value={m.conditions || []} onChange={(v) => setM({ ...m, conditions: v })} />
        {(m.conditions || []).includes('Other') && <input placeholder="Other condition" value={m.conditionOther || ''} onChange={set('conditionOther')} />}
      </div>
      <button disabled={busy}>{busy ? 'Saving…' : 'Save medical history'}</button>
    </form>
  );
}

// =================== Page 2: Informed consent ===================
export function ConsentForm({ p, onSaved }: { p: Patient & Record<string, any>; onSaved: Saved }) {
  const c0 = p.consent || {};
  const [c, setC] = useState<any>({ initials: [], signerRole: 'Patient', ...c0 });
  const { err, info, busy, save } = useSave(p.id, onSaved);
  const all = c.initials.length === CONSENT_SECTIONS.length;
  const set = (k: string) => (e: { target: { value: string } }) => setC({ ...c, [k]: e.target.value });
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); save({ consent: c }); }}>
      <h2>Informed consent</h2>
      <p className="muted">The patient (or parent / guardian) initials each paragraph and signs the paper form, which stays in the patient’s file. Record here that it was done.</p>
      <Msg kind="error">{err}</Msg><Msg kind="ok">{info}</Msg>
      {CONSENT_SECTIONS.map(([title, line]) => (
        <label key={title} className="consent-row">
          <input type="checkbox" style={{ width: 'auto' }} checked={c.initials.includes(title)} onChange={() => setC({ ...c, initials: toggleIn(c.initials, title) })} />
          <span><b>{title}</b> <span className="muted">{line}</span><br /><span className="muted">Initialed by the patient</span></span>
        </label>
      ))}
      <div className="row" style={{ margin: '.6rem 0' }}>
        <button type="button" className="small secondary" onClick={() => setC({ ...c, initials: CONSENT_SECTIONS.map(([t]) => t) })}>Mark all initialed</button>
        <button type="button" className="small secondary" onClick={() => setC({ ...c, initials: [], understood: false })}>Clear</button>
      </div>
      <div className="field">
        <label><input type="checkbox" style={{ width: 'auto' }} checked={!!c.understood} disabled={!all} onChange={(e) => setC({ ...c, understood: e.target.checked, signedAt: c.signedAt || today() })} /> Signed: “I understand that dentistry is not an exact science and that no dentist can properly guarantee accurate results all the time.”</label>
        {!all && <p className="muted">Initial every paragraph first.</p>}
      </div>
      <div className="form-grid">
        <div className="field"><label>Patient / parent / guardian signature (name)</label><input value={c.signedBy || ''} onChange={set('signedBy')} /></div>
        <div className="field"><label>Signed by</label><select value={c.signerRole || 'Patient'} onChange={set('signerRole')}><option>Patient</option><option>Parent / Guardian</option></select></div>
        <div className="field"><label>Date</label><input type="date" value={c.signedAt || ''} onChange={set('signedAt')} /></div>
        <div className="field"><label>Dentist</label><input value={c.dentistName || ''} onChange={set('dentistName')} /></div>
      </div>
      <label><input type="checkbox" style={{ width: 'auto' }} checked={!!c.dentistSigned} onChange={(e) => setC({ ...c, dentistSigned: e.target.checked })} /> Dentist has signed</label>
      <div style={{ marginTop: '.8rem' }}><button disabled={busy}>{busy ? 'Saving…' : 'Save consent record'}</button></div>
    </form>
  );
}

// =================== Page 3: Dental record chart ===================
function Tooth({ n, codes, selected, onClick }: { n: string; codes?: string; selected: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`tooth-btn ${codes ? 'has' : ''} ${selected ? 'sel' : ''}`} onClick={onClick} title={`Tooth ${n}`}>
      <b>{n}</b><span>{codes || '·'}</span>
    </button>
  );
}

export function ChartForm({ p, onSaved }: { p: Patient & Record<string, any>; onSaved: Saved }) {
  const [chart, setChart] = useState<Record<string, string>>({ ...(p.dentalChart || {}) });
  const [exam, setExam] = useState<any>({ xray: [], perio: [], occlusion: [], appliances: [], tmd: [], ...(p.dentalExam || {}) });
  const [sel, setSel] = useState<string | null>(null);
  const { err, info, busy, save } = useSave(p.id, onSaved);

  const codesOf = (t: string) => (chart[t] ? chart[t].split(' ') : []);
  const toggleCode = (t: string, code: string) => {
    const next = toggleIn(codesOf(t), code);
    const c = { ...chart };
    if (next.length) c[t] = next.join(' '); else delete c[t];
    setChart(c);
  };
  const half = (teeth: string[], side: 'r' | 'l') => (
    <div className={`half ${side}`}>{teeth.map((t) => <Tooth key={t} n={t} codes={chart[t]} selected={sel === t} onClick={() => setSel(sel === t ? null : t)} />)}</div>
  );
  const arch = (right: string[], left: string[], label?: string) => (
    <div className="arch">{half(right, 'r')}<div className="mid" />{half(left, 'l')}{label && <span className="arch-label">{label}</span>}</div>
  );
  const setE = (k: string, v: any) => setExam({ ...exam, [k]: v });

  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); save({ dentalChart: chart, dentalExam: exam }); }}>
      <div className="row between"><h2>Dental record chart: intraoral examination</h2>
        <div className="field" style={{ margin: 0 }}><label>Date</label><input type="date" style={{ width: 'auto' }} value={exam.examDate || ''} onChange={(e) => setE('examDate', e.target.value)} /></div></div>
      <Msg kind="error">{err}</Msg><Msg kind="ok">{info}</Msg>
      <p className="muted">Click a tooth, then pick its codes from the legend. Right side of the patient is on the left of the chart, as on the paper form.</p>
      <div className="chart-wrap">
        <div className="chart-side"><span>RIGHT</span><span>LEFT</span></div>
        <div className="chart-cap">Temporary teeth</div>
        {arch(TEMP_UR, TEMP_UL)}
        <div className="chart-cap">Permanent teeth</div>
        {arch(UPPER_RIGHT, UPPER_LEFT)}
        <hr className="chart-divider" />
        {arch(LOWER_RIGHT, LOWER_LEFT)}
        <div className="chart-cap">Temporary teeth</div>
        {arch(TEMP_LR, TEMP_LL)}
      </div>

      {sel && (
        <div className="card" style={{ background: '#fafcfc' }}>
          <div className="row between"><h3>Tooth {sel}: {codesOf(sel).join(' ') || 'no code'}</h3>
            <div className="row"><button type="button" className="small secondary" onClick={() => { const c = { ...chart }; delete c[sel]; setChart(c); }}>Clear tooth</button>
              <button type="button" className="small secondary" onClick={() => setSel(null)}>Close</button></div></div>
          <div className="grid cols-3">
            {LEGEND.map((g) => (
              <div key={g.title}><b>{g.title}</b>
                {g.codes.map(([code, name]) => (
                  <label key={code} className="legend-row"><input type="checkbox" style={{ width: 'auto' }} checked={codesOf(sel).includes(code)} onChange={() => toggleCode(sel, code)} /> <b>{code}</b> <span className="muted">{name}</span></label>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
      {!sel && (
        <div className="grid cols-3 legend">
          {LEGEND.map((g) => (
            <div key={g.title}><b>{g.title}</b>{g.codes.map(([code, name]) => <div key={code}><b>{code}</b> <span className="muted">{name}</span></div>)}</div>
          ))}
        </div>
      )}

      <div className="grid cols-2" style={{ marginTop: '1rem' }}>
        <div className="field"><label>X-ray taken</label>
          <Checks options={XRAY} value={exam.xray} onChange={(v) => setE('xray', v)} />
          {exam.xray.includes('Periapical') && <input placeholder="Tooth number(s)" value={exam.xrayTooth || ''} onChange={(e) => setE('xrayTooth', e.target.value)} />}
          {exam.xray.includes('Others') && <input placeholder="Other X-ray" value={exam.xrayOthers || ''} onChange={(e) => setE('xrayOthers', e.target.value)} />}
        </div>
        <div className="field"><label>Periodontal screening</label><Checks options={PERIO} value={exam.perio} onChange={(v) => setE('perio', v)} /></div>
        <div className="field"><label>Occlusion</label><Checks options={OCCLUSION} value={exam.occlusion} onChange={(v) => setE('occlusion', v)} /></div>
        <div className="field"><label>Appliances</label><Checks options={APPLIANCES} value={exam.appliances} onChange={(v) => setE('appliances', v)} />
          {exam.appliances.includes('Others') && <input placeholder="Other appliance" value={exam.appliancesOther || ''} onChange={(e) => setE('appliancesOther', e.target.value)} />}
        </div>
        <div className="field"><label>TMD</label><Checks options={TMD} value={exam.tmd} onChange={(v) => setE('tmd', v)} /></div>
      </div>
      <button disabled={busy}>{busy ? 'Saving…' : 'Update dental record'}</button>
    </form>
  );
}
