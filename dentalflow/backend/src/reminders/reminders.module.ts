import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeletionModule } from '../deletion/deletion.module';
import { Appointment, Branch, MailLog, Patient, ReminderLog, Service, User } from '../entities';
import { MailModule } from '../mail/mail.module';
import { RiskModule } from '../risk/risk.module';
import { NotifyService } from './notify.service';
import { RemindersController } from './reminders.controller';
import { RemindersService } from './reminders.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Appointment, Branch, MailLog, Patient, ReminderLog, Service, User]),
    MailModule, RiskModule, DeletionModule,
  ],
  controllers: [RemindersController],
  providers: [NotifyService, RemindersService],
  exports: [NotifyService, RemindersService],
})
export class RemindersModule {}
