import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Private file storage for deletion affidavits.
 *  - Production / Vercel: Supabase Storage (private bucket) through its REST API, using the service-role key.
 *  - Local development: files go to backend/uploads (git-ignored) when SUPABASE_URL is empty.
 * Files are never public. Staff download them through the API, which checks the secretary role.
 */
@Injectable()
export class StorageService {
  private get url() { return (process.env.SUPABASE_URL || '').replace(/\/+$/, ''); }
  private get key() { return process.env.SUPABASE_SERVICE_ROLE_KEY || ''; }
  private get bucket() {
    return process.env.SUPABASE_AFFIDAVIT_BUCKET || process.env.SUPABASE_BUCKET || 'affidavits';
  }
  private localDir = path.resolve(__dirname, '../../uploads');

  get usesSupabase() { return !!(this.url && this.key); }
  /** Vercel cannot write files, so production without Supabase has nowhere to keep a document. */
  get available() { return this.usesSupabase || process.env.NODE_ENV !== 'production'; }

  private headers(extra: Record<string, string> = {}) {
    return { Authorization: `Bearer ${this.key}`, apikey: this.key, ...extra };
  }

  async put(objectKey: string, data: Buffer, mime: string): Promise<void> {
    if (this.usesSupabase) {
      const res = await fetch(`${this.url}/storage/v1/object/${this.bucket}/${objectKey}`, {
        method: 'POST', headers: this.headers({ 'Content-Type': mime, 'x-upsert': 'true' }), body: new Uint8Array(data),
      });
      if (!res.ok) throw new ServiceUnavailableException(`Could not store the file (storage said ${res.status}). Please try again.`);
      return;
    }
    if (!this.available) throw new ServiceUnavailableException('File storage is not set up on the server.');
    const file = path.join(this.localDir, objectKey);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  }

  async get(objectKey: string): Promise<Buffer> {
    if (this.usesSupabase) {
      const res = await fetch(`${this.url}/storage/v1/object/${this.bucket}/${objectKey}`, { headers: this.headers() });
      if (!res.ok) throw new ServiceUnavailableException(`Could not read the file (storage said ${res.status}).`);
      return Buffer.from(await res.arrayBuffer());
    }
    const file = path.join(this.localDir, objectKey);
    if (!fs.existsSync(file)) throw new ServiceUnavailableException('The stored file is missing.');
    return fs.readFileSync(file);
  }
}
