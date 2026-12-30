import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listBriefsForSession, saveBriefForSession } from '@/lib/briefready/db';
import { attachSessionCookie, getOrCreateSessionId } from '@/lib/briefready/session';

const SaveBriefSchema = z.object({
  id: z.string().nullable().optional(),
  title: z.string().trim().min(1).max(120),
  requestText: z.string().min(10).max(8000),
  analysis: z.any(),
  editedBrief: z.object({
    pages: z.string(),
    features: z.string(),
    content: z.string(),
    design: z.string(),
    deadline: z.string(),
    budget: z.string(),
    audience: z.string(),
    responsibilities: z.string(),
    definition_of_done: z.string(),
  }),
  deliverables: z.array(z.any()),
});

export async function GET(req: NextRequest) {
  const { sessionId, isNew } = getOrCreateSessionId(req);
  const data = await listBriefsForSession(sessionId);
  const res = NextResponse.json(data, { status: 200 });
  if (isNew) attachSessionCookie(res, sessionId);
  return res;
}

export async function POST(req: NextRequest) {
  const { sessionId, isNew } = getOrCreateSessionId(req);
  try {
    const body: unknown = await req.json();
    const parsed = SaveBriefSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid brief payload.' }, { status: 400 });
    }

    const result = await saveBriefForSession(sessionId, parsed.data);
    const res = NextResponse.json(result, { status: 200 });
    if (isNew) attachSessionCookie(res, sessionId);
    return res;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }
}
