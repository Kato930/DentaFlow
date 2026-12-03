import { Controller, Get, Query, Res } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '../common';
import { PdfService } from '../pdf/pdf.service';
import { ReportsService } from './reports.service';

@Controller('reports')
export class ReportsController {
  constructor(
    private reports: ReportsService,
    private pdf: PdfService,
  ) {}

  @Roles('secretary', 'dentist')
  @Get('clinic')
  clinic(@CurrentUser() u: AuthUser, @Query() q: { from?: string; to?: string; branchId?: string }) {
    return this.reports.clinicReport(u, q);
  }

  @Roles('secretary', 'dentist')
  @Get('clinic/pdf')
  async clinicPdf(
    @CurrentUser() u: AuthUser,
    @Query() q: { from?: string; to?: string; branchId?: string },
    @Res() res: any,
  ) {
    const metrics = await this.reports.clinicReport(u, q);
    const { buffer, filename } = await this.pdf.clinicReportPdf(metrics);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  }
}
