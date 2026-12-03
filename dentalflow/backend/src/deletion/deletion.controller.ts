import { Body, Controller, Get, Param, ParseIntPipe, Post, Res } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '../common';
import { DeletionService } from './deletion.service';

@Controller()
export class DeletionController {
  constructor(private svc: DeletionService) {}

  @Roles('patient')
  @Get('patients/me/deletion-request')
  current(@CurrentUser() u: AuthUser) {
    return this.svc.current(u);
  }

  @Roles('patient')
  @Post('patients/me/deletion-request')
  start(@CurrentUser() u: AuthUser, @Body() b: any) {
    return this.svc.start(u, b || {});
  }

  @Roles('patient')
  @Post('patients/me/deletion-request/resend')
  resend(@CurrentUser() u: AuthUser) {
    return this.svc.resend(u);
  }

  @Roles('patient')
  @Post('patients/me/deletion-request/verify')
  verify(@CurrentUser() u: AuthUser, @Body() b: any) {
    return this.svc.verify(u, b?.otp);
  }

  @Roles('patient')
  @Post('patients/me/deletion-request/cancel')
  cancel(@CurrentUser() u: AuthUser) {
    return this.svc.cancel(u);
  }

  @Roles('secretary', 'dentist')
  @Get('deletion-requests')
  list() {
    return this.svc.listForStaff();
  }

  @Roles('secretary', 'dentist')
  @Get('deletion-requests/:id/affidavit')
  async affidavit(@Param('id', ParseIntPipe) id: number, @Res() res: any) {
    const f = await this.svc.affidavitFile(id);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Disposition', `inline; filename="${f.name.replace(/[^\w.\- ]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(f.data);
  }

  @Roles('secretary', 'dentist')
  @Post('deletion-requests/:id/clinical')
  decide(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) {
    return this.svc.decideClinical(u, id, !!b?.approve);
  }

  @Roles('secretary', 'dentist')
  @Post('deletion-requests/:id/approve')
  approve(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.svc.approve(u, id);
  }

  @Roles('secretary', 'dentist')
  @Post('deletion-requests/:id/reject')
  reject(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) {
    return this.svc.reject(u, id, b?.reason);
  }
}
