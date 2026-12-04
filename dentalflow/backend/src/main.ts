import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

export async function createApp() {
  const app = await NestFactory.create(AppModule);

  // Keep your existing setup here (CORS, ValidationPipe, global prefix, etc.):
  app.enableCors();
  // e.g., app.setGlobalPrefix('api'); (only if you already had it in main.ts)

  return app;
}

async function bootstrap() {
  const app = await createApp();
  await app.listen(process.env.PORT || 3000);
}

if (!process.env.VERCEL) {
  bootstrap();
}

// Fallback in case Vercel invokes src/main.js directly instead of api/index.ts
let cachedHandler: any;
export default async function handler(req: any, res: any) {
  if (!cachedHandler) {
    const app = await createApp();
    await app.init();
    cachedHandler = app.getHttpAdapter().getInstance();
  }
  return cachedHandler(req, res);
}