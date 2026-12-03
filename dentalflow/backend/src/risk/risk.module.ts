import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Appointment } from '../entities';
import { RiskService } from './risk.service';

@Module({
  imports: [TypeOrmModule.forFeature([Appointment])],
  providers: [RiskService],
  exports: [RiskService],
})
export class RiskModule {}
