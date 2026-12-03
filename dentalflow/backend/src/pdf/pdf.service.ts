import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Branch } from '../entities';
import { NotesService } from '../notes/notes.service';
import { PatientsService } from '../patients/patients.service';

interface PdfLine {
  text: string;
  bold?: boolean;
  size?: number;
}

function pdfEscape(text: string): string {
  return String(text)
    .replace(/[^\x20-\x7E]/g, (ch) => (ch === '✓' ? 'OK' : '-'))
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapLine(text: string, maxChars = 88): string[] {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (cur && cur.length + 1 + w.length > maxChars) {
      lines.push(cur);
      cur = w;
    } else {
      cur = cur ? `${cur} ${w}` : w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Builds a valid multi-page PDF 1.4 binary with Helvetica & Helvetica-Bold fonts. */
function buildPdfBuffer(lines: PdfLine[]): Buffer {
  const pageHeight = 792;
  const pageWidth = 612;
  const marginX = 48;
  const startY = 744;
  const minY = 52;

  const pages: string[][] = [[]];
  let y = startY;

  for (const entry of lines) {
    const size = entry.size ?? 10;
    const lineHeight = size + 4;
    const wrapped = wrapLine(entry.text, size >= 13 ? 64 : 88);
    for (const chunk of wrapped) {
      if (y - lineHeight < minY) {
        pages.push([]);
        y = startY;
      }
      const font = entry.bold ? '/F2' : '/F1';
      pages[pages.length - 1].push(
        `BT ${font} ${size} Tf ${marginX} ${y} Td (${pdfEscape(chunk)}) Tj ET`,
      );
      y -= lineHeight;
    }
  }

  // Object numbering: 1=Catalog, 2=Pages, 3=F1(Helvetica), 4=F2(Helvetica-Bold), then per page: PageObj & ContentObj
  const objects: string[] = [];
  const pageObjNums: number[] = [];

  for (let i = 0; i < pages.length; i++) {
    const pageNum = 5 + i * 2;
    pageObjNums.push(pageNum);
  }

  objects[1] = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  objects[2] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`;
  objects[3] = '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n';
  objects[4] = '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n';

  for (let i = 0; i < pages.length; i++) {
    const pageNum = 5 + i * 2;
    const contentNum = pageNum + 1;
    const stream = pages[i].join('\n');
    const len = Buffer.byteLength(stream, 'utf8');
    objects[pageNum] =
      `${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`;
    objects[contentNum] =
      `${contentNum} 0 obj\n<< /Length ${len} >>\nstream\n${stream}\nendstream\nendobj\n`;
  }

  const header = '%PDF-1.4\n';
  const chunks: string[] = [header];
  const offsets: number[] = [0];
  let bytePos = Buffer.byteLength(header, 'utf8');

  for (let i = 1; i < objects.length; i++) {
    offsets[i] = bytePos;
    chunks.push(objects[i]);
    bytePos += Buffer.byteLength(objects[i], 'utf8');
  }

  const xrefOffset = bytePos;
  let xref = `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(chunks.join('') + xref + trailer, 'utf8');
}

@Injectable()
export class PdfService {
  constructor(
    private patients: PatientsService,
    private notes: NotesService,
    @InjectRepository(Branch) private branches: Repository<Branch>,
  ) {}

  async patientRecordPdf(patientId: number): Promise<{ buffer: Buffer; filename: string }> {
    const [p, notes, chartRows] = await Promise.all([
      this.patients.get(patientId),
      this.notes.listForPatient(patientId),
      this.patients.getChartRows(patientId),
    ]);
    const branch = p.branchId ? await this.branches.findOne({ where: { id: p.branchId } }) : null;

    const payload = {
      generatedAt: new Date(Date.now() + 8 * 3600_000).toISOString().replace('Z', '+08:00'),
      clinic: process.env.CLINIC_NAME || 'DentaFlow Dental Clinic',
      branch: branch?.name || 'Main Clinic',
      patient: p,
      dentalChartRows: chartRows,
      treatmentNotes: notes,
    };

    // Optional external PDF generator service (GEMINI.md / SPEC.md)
    const externalUrl = (process.env.PDF_GENERATOR_URL || '').trim();
    if (externalUrl) {
      try {
        const res = await fetch(externalUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.subarray(0, 5).toString() === '%PDF-') {
            return { buffer: buf, filename: `patient-${p.patientNo}.pdf` };
          }
        }
      } catch {
        /* graceful fallback to built-in server-side PDF adapter */
      }
    }

    const lines: PdfLine[] = [
      { text: `${payload.clinic} - Patient Clinical Record`, bold: true, size: 15 },
      { text: `Branch: ${payload.branch}   |   Exported (UTC+8): ${payload.generatedAt.slice(0, 19).replace('T', ' ')}`, size: 9 },
      { text: ' ' },
      { text: 'PATIENT INFORMATION', bold: true, size: 12 },
      { text: `Patient ID: ${p.patientNo}   |   Name: ${p.lastName}, ${p.firstName} ${p.middleName || ''}`.trim() },
      { text: `Sex: ${p.sex || 'N/A'}   |   Birthday: ${p.birthday || 'N/A'}   |   Blood Type: ${p.bloodType || 'N/A'}` },
      { text: `Phone: ${p.phone || 'N/A'}   |   Email: ${p.email || 'N/A'}` },
      { text: `Address: ${p.address || 'N/A'}` },
      { text: `Allergies: ${p.allergies || 'None recorded'}` },
      { text: `Medical History: ${p.medicalHistory || 'None recorded'}` },
      { text: `Dental History: ${p.dentalHistory || 'None recorded'}` },
      { text: ' ' },
      { text: 'INFORMED CONSENT (PDA PAGE 2)', bold: true, size: 12 },
      {
        text: p.consent?.understood
          ? `Signed by ${p.consent.signedBy} (${p.consent.signerRole || 'Patient'}) on ${p.consent.signedAt} | Paragraphs initialed: ${(p.consent.initials || []).length}/10`
          : 'Consent record not yet completed.',
      },
      { text: ' ' },
      { text: 'DENTAL CHART (FDI TWO-DIGIT) & INTRAORAL EXAM', bold: true, size: 12 },
    ];

    const chartEntries = Object.entries(p.dentalChart || {});
    if (chartEntries.length === 0) {
      lines.push({ text: 'No dental chart findings recorded.' });
    } else {
      for (const [tooth, cond] of chartEntries.sort((a, b) => Number(a[0]) - Number(b[0]))) {
        lines.push({ text: `  Tooth ${tooth}: ${cond}` });
      }
    }

    if (p.dentalExam) {
      lines.push({
        text: `Exam Date: ${p.dentalExam.examDate || 'N/A'} | X-Ray: ${(p.dentalExam.xray || []).join(', ') || 'None'} | Perio: ${(p.dentalExam.perio || []).join(', ') || 'None'}`,
      });
    }

    lines.push({ text: ' ' });
    lines.push({ text: 'TREATMENT NOTES (REVERSE CHRONOLOGICAL)', bold: true, size: 12 });
    if (notes.length === 0) {
      lines.push({ text: 'No treatment notes recorded.' });
    } else {
      for (const n of notes) {
        const stamp = new Date(n.createdAt).toISOString().slice(0, 16).replace('T', ' ');
        lines.push({ text: `[${stamp}] ${n.dentistName}`, bold: true });
        lines.push({ text: `  Diagnosis: ${n.diagnosis}` });
        lines.push({ text: `  Procedure: ${n.procedure}` });
        if (n.materials) lines.push({ text: `  Materials: ${n.materials}` });
        if (n.nextSteps) lines.push({ text: `  Next steps: ${n.nextSteps}` });
      }
    }

    lines.push({ text: ' ' });
    lines.push({ text: 'Confidential Medical Record - Protected under Republic Act No. 10173 (Data Privacy Act of 2012).', size: 8 });

    return {
      buffer: buildPdfBuffer(lines),
      filename: `patient-${p.patientNo}.pdf`,
    };
  }

  async clinicReportPdf(report: {
    clinic: string;
    from: string | null;
    to: string | null;
    generatedAt: string;
    totalAppointments: number;
    completedCount: number;
    noShowCount: number;
    cancelledCount: number;
    lateCancellationCount: number;
    upcomingCount: number;
    attendanceRate: number;
    noShowRate: number;
    highRiskUpcomingCount: number;
    byBranch: {
      branchId: number;
      branchName: string;
      total: number;
      completed: number;
      noShows: number;
      cancelled: number;
      attendanceRate: number;
    }[];
  }): Promise<{ buffer: Buffer; filename: string }> {
    const externalUrl = (process.env.PDF_GENERATOR_URL || '').trim();
    const dateStamp = report.generatedAt.slice(0, 10);
    const filename = `clinic-performance-report-${dateStamp}.pdf`;

    if (externalUrl) {
      try {
        const res = await fetch(externalUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'clinic_report', ...report }),
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.subarray(0, 5).toString() === '%PDF-') {
            return { buffer: buf, filename };
          }
        }
      } catch {
        /* fallback to built-in PDF generator */
      }
    }

    const lines: PdfLine[] = [
      { text: `${report.clinic} - Clinic Performance Report`, bold: true, size: 15 },
      {
        text: `Period: ${report.from || 'All dates'} to ${report.to || 'Present'}   |   Generated (UTC+8): ${report.generatedAt.slice(0, 19).replace('T', ' ')}`,
        size: 9,
      },
      { text: ' ' },
      { text: 'ATTENDANCE & NO-SHOW SUMMARY', bold: true, size: 12 },
      { text: `Total Appointments: ${report.totalAppointments}` },
      { text: `Completed Visits: ${report.completedCount}` },
      { text: `No-Show Count: ${report.noShowCount}` },
      { text: `Cancelled Appointments: ${report.cancelledCount} (Late Cancellations <24h: ${report.lateCancellationCount})` },
      { text: `Upcoming Scheduled/Confirmed Visits: ${report.upcomingCount} (High-Risk: ${report.highRiskUpcomingCount})` },
      { text: `Attendance Rate: ${report.attendanceRate.toFixed(1)}%   |   No-Show Rate: ${report.noShowRate.toFixed(1)}%`, bold: true },
      { text: ' ' },
      { text: 'BREAKDOWN BY BRANCH', bold: true, size: 12 },
    ];

    if (!report.byBranch.length) {
      lines.push({ text: 'No branch data available for the selected range.' });
    } else {
      for (const b of report.byBranch) {
        lines.push({ text: `${b.branchName}`, bold: true });
        lines.push({
          text: `  Total: ${b.total} | Completed: ${b.completed} | No-Shows: ${b.noShows} | Cancelled: ${b.cancelled} | Attendance: ${b.attendanceRate.toFixed(1)}%`,
        });
      }
    }

    lines.push({ text: ' ' });
    lines.push({ text: 'Generated by DentaFlow Clinic Management System - BIR & RA 10173 Compliant Operational Export.', size: 8 });

    return { buffer: buildPdfBuffer(lines), filename };
  }
}
