// Vercel serverless entry: every /api/* request is rewritten to this function (see vercel.json).
import { createApp } from '../src/main';

let server: any;

export default async function handler(req: any, res: any) {
  if (!server) {
    const app = await createApp();
    await app.init(); // initialise without listening on a port
    server = app.getHttpAdapter().getInstance(); // the underlying Express app
  }
  return server(req, res);
}
