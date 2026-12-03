import { Controller, Get, Query } from '@nestjs/common';
import { Roles } from '../common';
import { AuditLogService } from './audit.service';

@Controller('audit-logs')
export class AuditController {
  constructor(private audit: AuditLogService) {}

  @Roles('secretary', 'dentist')
  @Get()
  list(@Query('limit') limit?: string) {
    return this.audit.recent(limit ? Number(limit) : 100);
  }
}
