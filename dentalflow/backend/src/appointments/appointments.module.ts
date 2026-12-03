import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Appointment,
  Branch,
  DeletionRequest,
  MailLog,
  Patient,
  Service,
  User,
} from '../entities';
import { RemindersModule } from '../reminders/reminders.module';
import { RiskModule } from '../risk/risk.module';
import { AppointmentsController } from './appointments.controller';
import { AppointmentsService } from './appointments.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Appointment,
      Patient,
      User,
      Service,
      Branch,
      DeletionRequest,
      MailLog,
    ]),
    RemindersModule,
    RiskModule,
  ],
  controllers: [AppointmentsController],
  providers: [AppointmentsService],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}
