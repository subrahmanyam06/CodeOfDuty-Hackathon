import { NextRequest, NextResponse } from 'next/server';
import { deleteBriefForSession, getBriefForSession } from '@/lib/briefready/db';
import { attachSessionCookie, getOrCreateSessionId } from '@/lib/briefready/session';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { sessionId, isNew } = getOrCreateSessionId(req);
  const { id } = await context.params;

  const brief = await getBriefForSession(sessionId, id);
  if (!brief) {
    return NextResponse.json({ error: 'Brief not found.' }, { status: 404 });
  }

  const res = NextResponse.json({ brief }, { status: 200 });
  if (isNew) attachSessionCookie(res, sessionId);
  return res;
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { sessionId, isNew } = getOrCreateSessionId(req);
  const { id } = await context.params;

  const deleted = await deleteBriefForSession(sessionId, id);
  if (!deleted) {
    return NextResponse.json({ error: 'Brief not found.' }, { status: 404 });
  }

  const res = NextResponse.json({ deleted: true }, { status: 200 });
  if (isNew) attachSessionCookie(res, sessionId);
  return res;
}
