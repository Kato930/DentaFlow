import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '../common';
import { NotesService } from '../notes/notes.service';
import { PatientsService } from './patients.service';

@Controller()
export class PatientsController {
  constructor(
    private svc: PatientsService,
    private notes: NotesService,
  ) {}

  // ---- patient self-service (UC-10, patient portal PB-12) ----
  @Roles('patient')
  @Get('patients/me')
  async me(@CurrentUser() u: AuthUser) {
    const p = await this.svc.byUser(u.id);
    return { ...p, notes: await this.notes.listForPatient(p.id) };
  }

  @Roles('patient')
  @Patch('patients/me')
  async updateMe(@CurrentUser() u: AuthUser, @Body() body: any) {
    const p = await this.svc.byUser(u.id);
    const allowed: Record<string, any> = {};
    for (const k of ['phone', 'address', 'emergencyContactName', 'emergencyContactNumber', 'allergies'] as const) {
      if (k in (body || {})) allowed[k] = body[k];
    }
    return this.svc.update(p.id, allowed);
  }

  // ---- staff ----
  @Roles('secretary', 'dentist')
  @Get('patients')
  search(@Query('search') q: string, @Query('branchId') branchId?: string) {
    return this.svc.search(q, branchId ? Number(branchId) : undefined);
  }

  @Roles('secretary')
  @Post('patients')
  create(@CurrentUser() u: AuthUser, @Body() body: any, @Query('force') force?: string) {
    return this.svc.create({ branchId: u.branchId, ...body }, { force: force === 'true' });
  }

  @Roles('secretary', 'dentist')
  @Get('patients/:id')
  async get(@Param('id', ParseIntPipe) id: number) {
    const p = await this.svc.get(id);
    return {
      ...p,
      dentalChartRows: await this.svc.getChartRows(id),
      notes: await this.notes.listForPatient(id),
    };
  }

  @Roles('secretary')
  @Patch('patients/:id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.svc.update(id, body);
  }

  @Roles('secretary', 'dentist')
  @Patch('patients/:id/clinical')
  clinical(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() u: AuthUser,
    @Body() body: any,
  ) {
    return this.svc.updateClinical(id, body, u.id);
  }
}
