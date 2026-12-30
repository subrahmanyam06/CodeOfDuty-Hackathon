import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

export const SESSION_COOKIE_NAME = 'briefready_sid';
const SESSION_REGEX = /^[a-f0-9]{48}$/;

export function getOrCreateSessionId(req: NextRequest): {
  sessionId: string;
  isNew: boolean;
} {
  const existing = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (existing && SESSION_REGEX.test(existing)) {
    return { sessionId: existing, isNew: false };
  }
  return {
    sessionId: crypto.randomBytes(24).toString('hex'),
    isNew: true,
  };
}

export function attachSessionCookie(res: NextResponse, sessionId: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, sessionId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });
}
