import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'mfm-data')
  : path.resolve(process.cwd(), 'server', '.data');

export const isEphemeralServerlessStorage = Boolean(process.env.VERCEL);

let warnedEphemeral = false;
function warnIfEphemeral(): void {
  if (isEphemeralServerlessStorage && !warnedEphemeral) {
    warnedEphemeral = true;
    console.warn(
      '[mfm-storage] Running on ephemeral /tmp storage in serverless mode. Use Cloud Firestore for durable multi-device data and staff invites.'
    );
  }
}

export function readJsonStore<T>(filename: string): T | null {
  warnIfEphemeral();
  try {
    const filePath = path.join(DATA_DIR, filename);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeJsonStore<T>(filename: string, payload: T): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const filePath = path.join(DATA_DIR, filename);
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Non-fatal in read-only environments; memory remains active
  }
}
