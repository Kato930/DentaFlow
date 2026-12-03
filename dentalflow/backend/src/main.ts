import 'dotenv/config'; // must stay first: loads backend/.env before app.module reads process.env
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

const isProd = process.env.NODE_ENV === 'production';

export async function createApp() {
  if (isProd) {
    // Vercel's filesystem is read-only, so the local file DB can't work there.
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required in production (Supabase connection string).');
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 24) {
      throw new Error('JWT_SECRET must be set to a long random string (24+ characters) in production.');
    }
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn', 'log'] });
  app.useBodyParser('json', { limit: '5mb' }); // affidavit uploads arrive as base64 (3 MB file max)
  app.setGlobalPrefix('api');
  app.enableCors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true, credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: false, transform: true }));
  return app;
}

async function bootstrap() {
  const app = await createApp();
  const port = Number(process.env.PORT) || 3000;
  await app.listen(port);
  console.log(`DentalFlow API running on http://localhost:${port}/api`);
}

if (require.main === module) bootstrap();
