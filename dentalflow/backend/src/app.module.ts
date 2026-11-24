import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as path from 'path';
import { AppointmentsController, AppointmentsService } from './appointments';
import { AuthController, AuthService } from './auth';
import { AuthGuard } from './common';
import { DeletionModule } from './deletion/deletion.module';
import { MailModule } from './mail/mail.module';
import { RemindersModule } from './reminders/reminders.module';
import { RiskModule } from './risk/risk.module';
import { ALL_ENTITIES } from './entities';
import { PatientsController, PatientsService } from './patients';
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
    MailModule, RiskModule, RemindersModule, DeletionModule, // feature folders
  ],
  controllers: [AuthController, PatientsController, AppointmentsController],
  providers: [
    AuthService, PatientsService, AppointmentsService, SeedService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
