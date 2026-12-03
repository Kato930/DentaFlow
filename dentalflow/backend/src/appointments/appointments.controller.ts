import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '../common';
import { ApptStatus } from '../entities';
import { AppointmentsService } from './appointments.service';

/** The no-show score is for the clinic only: patients never see it. */
function hideRisk<T>(u: AuthUser, r: T): T {
  if (u.role !== 'patient') return r;
  const strip = (a: any) => {
    const { riskScore, riskLevel, reminder24SentAt, reminder48SentAt, ...rest } = a;
    return rest;
  };
  return (Array.isArray(r) ? r.map(strip) : strip(r)) as any;
}

@Controller()
export class AppointmentsController {
  constructor(private svc: AppointmentsService) {}

  // reference data
  @Get('branches')
  branches() {
    return this.svc.listBranches();
  }

  @Get('services')
  services() {
    return this.svc.listServices();
  }

  @Get('dentists')
  dentists(@Query('branchId') b?: string) {
    return this.svc.listDentists(b ? Number(b) : undefined);
  }

  @Get('slots')
  slots(@Query('dentistId') d: string, @Query('date') date: string) {
    return this.svc.slots(Number(d), date);
  }

  // patient self-service (SRS v1.1: only patients book)
  @Roles('patient')
  @Get('appointments/mine')
  async mine(@CurrentUser() u: AuthUser) {
    return hideRisk(u, await this.svc.mine(u.id));
  }

  @Roles('patient')
  @Post('appointments/:id/confirm')
  async confirm(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return hideRisk(u, await this.svc.confirm(u, id));
  }

  @Roles('patient')
  @Post('appointments')
  async book(@CurrentUser() u: AuthUser, @Body() body: any) {
    return hideRisk(u, await this.svc.book(u, body));
  }

  @Roles('patient', 'secretary', 'dentist')
  @Post('appointments/:id/cancel')
  async cancel(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return hideRisk(u, await this.svc.cancel(u, id));
  }

  @Roles('patient', 'secretary')
  @Patch('appointments/:id/reschedule')
  async reschedule(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return hideRisk(u, await this.svc.reschedule(u, id, body));
  }

  // staff schedule & management
  @Roles('secretary', 'dentist')
  @Get('appointments')
  list(@CurrentUser() u: AuthUser, @Query() q: any) {
    return this.svc.list(u, q);
  }

  @Roles('secretary')
  @Get('appointments/open-slots')
  open(@CurrentUser() u: AuthUser, @Query() q: any) {
    return this.svc.openSlots({
      ...q,
      branchId: u.branchId ? String(u.branchId) : q.branchId,
    });
  }

  @Roles('secretary', 'dentist')
  @Patch('appointments/:id/status')
  status(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { status: ApptStatus },
  ) {
    return this.svc.setStatus(u, id, body.status);
  }

  @Roles('secretary')
  @Get('dashboard')
  dashboard(@CurrentUser() u: AuthUser) {
    return this.svc.dashboard(u.branchId);
  }
}
