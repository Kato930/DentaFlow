import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Appointment, AuditLog, DeletionRequest, DentalChart, Patient, TreatmentNote, User } from '../entities';
import { MailModule } from '../mail/mail.module';
import { StorageModule } from '../storage/storage.module';
import { DeletionController } from './deletion.controller';
import { DeletionService } from './deletion.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Appointment, AuditLog, DeletionRequest, DentalChart, Patient, TreatmentNote, User]),
    MailModule,
    StorageModule,
  ],
  controllers: [DeletionController],
  providers: [DeletionService],
  exports: [DeletionService],
})
export class DeletionModule {}
