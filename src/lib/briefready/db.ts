import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { AnalysisResult, DeliverableItem, DraftBriefFields } from './types';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

function getPrisma(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = new PrismaClient();
  }
  return globalForPrisma.prisma;
}

export interface BriefSummaryRow {
  id: string;
  title: string;
  createdAt: string;
}

export interface BriefRecordRow extends BriefSummaryRow {
  requestText: string;
  analysis: AnalysisResult;
  editedBrief: DraftBriefFields;
  deliverables: DeliverableItem[];
}

export async function listBriefsForSession(sessionId: string): Promise<{
  briefs: BriefSummaryRow[];
  warning?: string;
}> {
  try {
    const prisma = getPrisma();
    const rows = await prisma.brief.findMany({
      where: { sessionId },
      orderBy: { updatedAt: 'desc' },
      take: 30,
      select: { id: true, title: true, createdAt: true },
    });
    return {
      briefs: rows.map((r) => ({
        id: r.id,
        title: r.title,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  } catch {
    return {
      briefs: [],
      warning: 'Database unavailable. Analysis still works using rules.',
    };
  }
}

export async function saveBriefForSession(
  sessionId: string,
  input: {
    id?: string | null;
    title: string;
    requestText: string;
    analysis: AnalysisResult;
    editedBrief: DraftBriefFields;
    deliverables: DeliverableItem[];
  }
): Promise<{ brief?: BriefSummaryRow; warning?: string }> {
  try {
    const prisma = getPrisma();
    const briefId =
      input.id && /^[a-f0-9-]{8,64}$/i.test(input.id) ? input.id : crypto.randomUUID();

    const existing = await prisma.brief.findFirst({
      where: { id: briefId, sessionId },
      select: { id: true },
    });

    const data = {
      title: input.title.slice(0, 120),
      requestText: input.requestText,
      analysisJson: JSON.stringify(input.analysis),
      editedBriefJson: JSON.stringify(input.editedBrief),
      deliverablesJson: JSON.stringify(input.deliverables),
    };

    const row = existing
      ? await prisma.brief.update({
          where: { id: briefId },
          data,
          select: { id: true, title: true, createdAt: true },
        })
      : await prisma.brief.create({
          data: {
            id: briefId,
            sessionId,
            ...data,
          },
          select: { id: true, title: true, createdAt: true },
        });

    return {
      brief: {
        id: row.id,
        title: row.title,
        createdAt: row.createdAt.toISOString(),
      },
    };
  } catch {
    return {
      warning: 'Database unavailable. Copy the brief to keep it.',
    };
  }
}

export async function getBriefForSession(
  sessionId: string,
  briefId: string
): Promise<BriefRecordRow | null> {
  try {
    const prisma = getPrisma();
    const row = await prisma.brief.findFirst({
      where: { id: briefId, sessionId },
    });
    if (!row) return null;

    return {
      id: row.id,
      title: row.title,
      createdAt: row.createdAt.toISOString(),
      requestText: row.requestText,
      analysis: JSON.parse(row.analysisJson) as AnalysisResult,
      editedBrief: JSON.parse(row.editedBriefJson) as DraftBriefFields,
      deliverables: JSON.parse(row.deliverablesJson) as DeliverableItem[],
    };
  } catch {
    return null;
  }
}

export async function deleteBriefForSession(
  sessionId: string,
  briefId: string
): Promise<boolean> {
  try {
    const prisma = getPrisma();
    const res = await prisma.brief.deleteMany({
      where: { id: briefId, sessionId },
    });
    return res.count > 0;
  } catch {
    return false;
  }
}
