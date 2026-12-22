import type { IncomingMessage, ServerResponse } from 'node:http';
import { createExpressApp } from '../server.ts';

let cachedApp: ReturnType<typeof createExpressApp> | null = null;

function getApp() {
  if (!cachedApp) {
    cachedApp = createExpressApp();
  }
  return cachedApp;
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const app = getApp();
    return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err) {
    console.error('[Vercel API Handler Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'সার্ভার চালু করতে সাময়িক ত্রুটি হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
        })
      );
    }
  }
}
