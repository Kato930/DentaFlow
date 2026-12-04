import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ExpressAdapter } from '@nestjs/platform-express';
import express from 'express';

const server = express();

async function createNestServer(expressInstance: express.Express) {
  const app = await NestFactory.create(
    AppModule,
    new ExpressAdapter(expressInstance),
  );

  // Keep your existing setup here (CORS, ValidationPipe, etc.):
  app.enableCors();
  // e.g., app.setGlobalPrefix('api'); (only if you already have this in your main.ts)

  await app.init();

  if (!process.env.VERCEL) {
    await app.listen(process.env.PORT || 3000);
  }
}

createNestServer(server);

export default server;