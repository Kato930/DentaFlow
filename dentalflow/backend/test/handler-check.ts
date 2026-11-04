// Runs the Vercel-style handler behind a plain Node HTTP server to prove it serves /api/* requests.
// Usage: npx ts-node test/handler-check.ts   (then run: API=http://localhost:3001/api npm run smoke)
import * as http from 'http';
import handler from '../api/index';

http.createServer((req, res) => { handler(req, res); }).listen(3001, () => console.log('handler server on 3001'));
