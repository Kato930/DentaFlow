import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { AuditLogService } from './audit.service';

interface RouteMatch {
  action: string;
  targetTable: string;
  targetId?: number | null;
  patientId?: number | null;
  detail?: string | null;
}

/**
 * Global RA 10173 audit interceptor.
 * Logs auth events, patient record reads/writes, appointment actions, and affidavit views
 * without ever recording passwords, OTP codes, or sensitive clinical payloads.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private audit: AuditLogService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<any> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest();
    const method = String(req.method || '').toUpperCase();
    const rawPath = String(req.path || req.url || '').split('?')[0];
    const path = rawPath.replace(/^\/api/, '') || '/';
    const ipAddress = AuditLogService.extractIp(req);

    return next.handle().pipe(
      tap((resBody) => {
        const match = this.matchRoute(method, path, req.params, resBody);
        if (!match) return;
        const userId = req.user?.id ?? resBody?.user?.id ?? null;
        void this.audit.log({
          userId,
          patientId: match.patientId ?? null,
          action: match.action,
          targetTable: match.targetTable,
          targetId: match.targetId ?? null,
          ipAddress,
          detail: match.detail ?? `${method} ${path}`,
        });
      }),
    );
  }

  private matchRoute(
    method: string,
    path: string,
    params: Record<string, any> | undefined,
    res: any,
  ): RouteMatch | null {
    const idParam = params?.id && /^\d+$/.test(String(params.id)) ? Number(params.id) : null;

    // Auth lifecycle
    if (method === 'POST' && path === '/auth/login') {
      return { action: 'auth_login', targetTable: 'users', targetId: res?.user?.id ?? null, detail: 'User login' };
    }
    if (method === 'POST' && path === '/auth/register') {
      return { action: 'auth_register', targetTable: 'users', detail: 'Patient registration' };
    }
    if (method === 'POST' && path === '/auth/verify-registration') {
      return { action: 'auth_verify_registration', targetTable: 'users', detail: 'Email verification completed' };
    }
    if (method === 'POST' && path === '/auth/reset-password') {
      return { action: 'auth_reset_password', targetTable: 'users', detail: 'Password reset via OTP' };
    }
    if (method === 'POST' && path === '/auth/confirm-password-change') {
      return { action: 'auth_change_password', targetTable: 'users', detail: 'Password changed via OTP' };
    }

    // Patient records (RA 10173 sensitive personal information)
    if (method === 'GET' && path === '/patients') {
      return { action: 'patient_search', targetTable: 'patients', detail: 'Staff searched patient records' };
    }
    if (method === 'GET' && path === '/patients/me') {
      return { action: 'patient_self_read', targetTable: 'patients', patientId: res?.id ?? null, targetId: res?.id ?? null };
    }
    if (method === 'PATCH' && path === '/patients/me') {
      return { action: 'patient_self_update', targetTable: 'patients', patientId: res?.id ?? null, targetId: res?.id ?? null };
    }
    if (method === 'POST' && path === '/patients') {
      return { action: 'patient_create', targetTable: 'patients', patientId: res?.id ?? null, targetId: res?.id ?? null };
    }
    if (method === 'GET' && /^\/patients\/\d+$/.test(path)) {
      return { action: 'patient_record_read', targetTable: 'patients', patientId: idParam, targetId: idParam };
    }
    if (method === 'PATCH' && /^\/patients\/\d+$/.test(path)) {
      return { action: 'patient_update', targetTable: 'patients', patientId: idParam, targetId: idParam };
    }
    if (method === 'PATCH' && /^\/patients\/\d+\/clinical$/.test(path)) {
      return { action: 'patient_clinical_update', targetTable: 'dental_chart', patientId: idParam, targetId: idParam };
    }
    if (method === 'GET' && /^\/patients\/\d+\/notes$/.test(path)) {
      return { action: 'treatment_notes_read', targetTable: 'treatment_notes', patientId: idParam };
    }
    if (method === 'POST' && /^\/patients\/\d+\/notes$/.test(path)) {
      return { action: 'treatment_note_create', targetTable: 'treatment_notes', patientId: idParam, targetId: res?.id ?? null };
    }
    if (method === 'PATCH' && /^\/patients\/\d+\/notes\/\d+$/.test(path)) {
      const noteId = Number(path.split('/').pop());
      return { action: 'treatment_note_update', targetTable: 'treatment_notes', patientId: idParam, targetId: noteId };
    }
    if (method === 'GET' && /^\/patients\/\d+\/pdf$/.test(path)) {
      return { action: 'patient_record_pdf_export', targetTable: 'patients', patientId: idParam, targetId: idParam };
    }

    // Appointments
    if (method === 'POST' && path === '/appointments') {
      return { action: 'appointment_book', targetTable: 'appointments', targetId: res?.id ?? null, patientId: res?.patientId ?? null };
    }
    if (method === 'POST' && /^\/appointments\/\d+\/cancel$/.test(path)) {
      return { action: 'appointment_cancel', targetTable: 'appointments', targetId: idParam, patientId: res?.patientId ?? null };
    }
    if (method === 'PATCH' && /^\/appointments\/\d+\/reschedule$/.test(path)) {
      return { action: 'appointment_reschedule', targetTable: 'appointments', targetId: idParam, patientId: res?.patientId ?? null };
    }
    if (method === 'POST' && /^\/appointments\/\d+\/confirm$/.test(path)) {
      return { action: 'appointment_confirm', targetTable: 'appointments', targetId: idParam, patientId: res?.patientId ?? null };
    }
    if (method === 'PATCH' && /^\/appointments\/\d+\/status$/.test(path)) {
      return { action: 'appointment_status_update', targetTable: 'appointments', targetId: idParam, patientId: res?.patientId ?? null };
    }

    // Affidavit access & clinic report export
    if (method === 'GET' && /^\/deletion-requests\/\d+\/affidavit$/.test(path)) {
      return { action: 'deletion_affidavit_viewed', targetTable: 'deletion_requests', targetId: idParam };
    }
    if (method === 'GET' && path === '/reports/clinic/pdf') {
      return { action: 'clinic_report_pdf_export', targetTable: 'appointments', detail: 'Exported clinic performance report PDF' };
    }

    return null;
  }
}
