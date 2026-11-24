import { Body, Controller, Get, Param, ParseIntPipe, Post } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '../common';
import { DeletionService } from './deletion.service';

@Controller()
export class DeletionController {
  constructor(private svc: DeletionService) {}

  @Roles('patient') @Get('patients/me/deletion-request') current(@CurrentUser() u: AuthUser) { return this.svc.current(u); }
  @Roles('patient') @Post('patients/me/deletion-request') start(@CurrentUser() u: AuthUser, @Body() b: any) { return this.svc.start(u, b || {}); }
  @Roles('patient') @Post('patients/me/deletion-request/resend') resend(@CurrentUser() u: AuthUser) { return this.svc.resend(u); }
  @Roles('patient') @Post('patients/me/deletion-request/verify') verify(@CurrentUser() u: AuthUser, @Body() b: any) { return this.svc.verify(u, b?.otp); }
  @Roles('patient') @Post('patients/me/deletion-request/cancel') cancel(@CurrentUser() u: AuthUser) { return this.svc.cancel(u); }

  @Roles('secretary') @Get('deletion-requests') list() { return this.svc.listForStaff(); }
  @Roles('secretary') @Post('deletion-requests/:id/clinical')
  decide(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.svc.decideClinical(u, id, !!b?.approve); }
}
