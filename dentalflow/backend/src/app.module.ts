import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as path from 'path';
import { AiModule } from './ai/ai.module';
import { AppointmentsModule } from './appointments/appointments.module';
import { AuditInterceptor } from './audit/audit.interceptor';
import { AuditModule } from './audit/audit.module';
import { AuthController, AuthService } from './auth';
import { JwtAuthGuard, RolesGuard } from './common';
import { DeletionModule } from './deletion/deletion.module';
import { MailModule } from './mail/mail.module';
import { NotesModule } from './notes/notes.module';
import { PatientsModule } from './patients/patients.module';
import { PdfModule } from './pdf/pdf.module';
import { RemindersModule } from './reminders/reminders.module';
import { ReportsModule } from './reports/reports.module';
import { RiskModule } from './risk/risk.module';
import { ALL_ENTITIES } from './entities';
import { SeedService } from './seed';

// Supabase PostgreSQL when DATABASE_URL is set (production / Vercel);
// otherwise a local file-based sql.js database so the app runs with zero setup.
const dbConfig: any = process.env.DATABASE_URL
  ? {
      type: 'postgres',
      url: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
      entities: ALL_ENTITIES,
      synchronize: process.env.DB_SYNC !== 'false', // switch to migrations for real production use
      extra: { max: 3 }, // serverless: keep each instance's pool small so Supabase isn't flooded
    }
  : {
      type: 'sqljs',
      location: process.env.SQLITE_PATH || path.join(process.cwd(), 'dentalflow.sqlite'),
      autoSave: true,
      entities: ALL_ENTITIES,
      synchronize: true,
    };

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRoot(dbConfig),
    TypeOrmModule.forFeature(ALL_ENTITIES),
    JwtModule.register({}),
    AuditModule, MailModule, RiskModule, RemindersModule, DeletionModule, AppointmentsModule, PatientsModule, NotesModule, PdfModule, AiModule, ReportsModule, // feature folders
  ],
  controllers: [AuthController],
  providers: [
    AuthService, SeedService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule {}
