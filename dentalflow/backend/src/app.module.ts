
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as path from 'path';
import { ConfigModule } from '@nestjs/config';
import { MailModule } from './mail/mail.module';
import { SmtpTestController } from './smtp-test/smtp-test.controller';
import {
  AppointmentsController,
  AppointmentsService,
} from './appointments';

import {
  AuthController,
  AuthService,
} from './auth';

import { AuthGuard } from './common';
import { ALL_ENTITIES } from './entities';

import {
  PatientsController,
  PatientsService,
} from './patients';

import { SeedService } from './seed';

// Database configuration
const dbConfig: any = process.env.DATABASE_URL
  ? {
      type: 'postgres',
      url: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
      entities: ALL_ENTITIES,
      synchronize: process.env.DB_SYNC !== 'false',
      extra: { max: 3 },
    }
  : {
      type: 'sqljs',
      location:
        process.env.SQLITE_PATH ||
        path.join(process.cwd(), 'dentalflow.sqlite'),
      autoSave: true,
      entities: ALL_ENTITIES,
      synchronize: true,
    };

@Module({
  imports: [
    // Load environment variables
    ConfigModule.forRoot({
      isGlobal: true,
    }),

    // Database
    TypeOrmModule.forRoot(dbConfig),
    TypeOrmModule.forFeature(ALL_ENTITIES),

    // Authentication
    JwtModule.register({}),

    //For email smtp
    MailModule    
  ],

  controllers: [
    AuthController,
    PatientsController,
    AppointmentsController,
    SmtpTestController
  ],

  providers: [
    AuthService,
    PatientsService,
    AppointmentsService,
    SeedService,

    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
  ],
})
export class AppModule {}
