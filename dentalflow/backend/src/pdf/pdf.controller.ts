import { Controller, Get, Param, ParseIntPipe, Res } from '@nestjs/common';
import { Roles } from '../common';
import { PdfService } from './pdf.service';

@Controller('patients/:id/pdf')
export class PdfController {
  constructor(private pdf: PdfService) {}

  @Roles('secretary', 'dentist')
  @Get()
  async exportPatientPdf(@Param('id', ParseIntPipe) id: number, @Res() res: any) {
    const { buffer, filename } = await this.pdf.patientRecordPdf(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  }
}
