import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import { AnalysisResult, DeliverableItem, DraftBriefFields } from './types';

let pool: Pool | null = null;
let schemaReady = false;

const LOCAL_STORE_PATH = path.join(process.cwd(), '.briefready-data.json');

interface LocalStoredBrief extends BriefRecordRow {
  sessionId: string;
  updatedAt: string;
}

async function readLocalStore(): Promise<LocalStoredBrief[]> {
  try {
    const raw = await fs.readFile(LOCAL_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalStoredBrief[]) : [];
  } catch {
    return [];
  }
}

async function writeLocalStore(rows: LocalStoredBrief[]): Promise<void> {
  await fs.writeFile(LOCAL_STORE_PATH, JSON.stringify(rows, null, 2), 'utf8');
}

function getPool(): Pool | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;

  if (!pool) {
    pool = new Pool({
      connectionString: url,
      max: 5,
      connectionTimeoutMillis: 4000,
    });
  }
  return pool;
}

async function ensureSchema(db: Pool): Promise<void> {
  if (schemaReady) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS briefs (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      title TEXT NOT NULL,
      request_text TEXT NOT NULL,
      analysis_json JSONB NOT NULL,
      edited_brief_json JSONB NOT NULL,
      deliverables_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_briefs_session_created
      ON briefs (session_id, created_at DESC);
  `);
  schemaReady = true;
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
  const db = getPool();
  if (!db) {
    const rows = await readLocalStore();
    const filtered = rows
      .filter((r) => r.sessionId === sessionId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 30);
    return {
      briefs: filtered.map((r) => ({
        id: r.id,
        title: r.title,
        createdAt: r.createdAt,
      })),
    };
  }

  try {
    await ensureSchema(db);
    const res = await db.query<{ id: string; title: string; created_at: Date }>(
      `SELECT id, title, created_at
       FROM briefs
       WHERE session_id = $1
       ORDER BY updated_at DESC
       LIMIT 30`,
      [sessionId]
    );
    return {
      briefs: res.rows.map((r) => ({
        id: r.id,
        title: r.title,
        createdAt: new Date(r.created_at).toISOString(),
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
  const db = getPool();
  const briefId =
    input.id && /^[a-f0-9-]{8,64}$/i.test(input.id) ? input.id : crypto.randomUUID();

  if (!db) {
    try {
      const rows = await readLocalStore();
      const now = new Date().toISOString();
      const existingIdx = rows.findIndex(
        (r) => r.id === briefId && r.sessionId === sessionId
      );
      const record: LocalStoredBrief = {
        id: briefId,
        sessionId,
        title: input.title.slice(0, 120),
        requestText: input.requestText,
        analysis: input.analysis,
        editedBrief: input.editedBrief,
        deliverables: input.deliverables,
        createdAt: existingIdx >= 0 ? rows[existingIdx].createdAt : now,
        updatedAt: now,
      };
      if (existingIdx >= 0) {
        rows[existingIdx] = record;
      } else {
        rows.push(record);
      }
      await writeLocalStore(rows);
      return {
        brief: {
          id: record.id,
          title: record.title,
          createdAt: record.createdAt,
        },
      };
    } catch {
      return {
        warning: 'Could not save locally. Copy the brief to keep it.',
      };
    }
  }

  try {
    await ensureSchema(db);
    const res = await db.query<{ id: string; title: string; created_at: Date }>(
      `INSERT INTO briefs (
         id, session_id, title, request_text, analysis_json, edited_brief_json, deliverables_json, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, NOW(), NOW())
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title,
         request_text = EXCLUDED.request_text,
         analysis_json = EXCLUDED.analysis_json,
         edited_brief_json = EXCLUDED.edited_brief_json,
         deliverables_json = EXCLUDED.deliverables_json,
         updated_at = NOW()
       WHERE briefs.session_id = $2
       RETURNING id, title, created_at`,
      [
        briefId,
        sessionId,
        input.title.slice(0, 120),
        input.requestText,
        JSON.stringify(input.analysis),
        JSON.stringify(input.editedBrief),
        JSON.stringify(input.deliverables),
      ]
    );

    if (res.rows.length === 0) {
      return { warning: 'Could not update brief for this session.' };
    }

    const row = res.rows[0];
    return {
      brief: {
        id: row.id,
        title: row.title,
        createdAt: new Date(row.created_at).toISOString(),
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
  const db = getPool();
  if (!db) {
    const rows = await readLocalStore();
    const found = rows.find((r) => r.id === briefId && r.sessionId === sessionId);
    if (!found) return null;
    return {
      id: found.id,
      title: found.title,
      createdAt: found.createdAt,
      requestText: found.requestText,
      analysis: found.analysis,
      editedBrief: found.editedBrief,
      deliverables: found.deliverables,
    };
  }

  try {
    await ensureSchema(db);
    const res = await db.query<{
      id: string;
      title: string;
      request_text: string;
      analysis_json: AnalysisResult;
      edited_brief_json: DraftBriefFields;
      deliverables_json: DeliverableItem[];
      created_at: Date;
    }>(
      `SELECT id, title, request_text, analysis_json, edited_brief_json, deliverables_json, created_at
       FROM briefs
       WHERE id = $1 AND session_id = $2
       LIMIT 1`,
      [briefId, sessionId]
    );

    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      id: row.id,
      title: row.title,
      createdAt: new Date(row.created_at).toISOString(),
      requestText: row.request_text,
      analysis: row.analysis_json,
      editedBrief: row.edited_brief_json,
      deliverables: row.deliverables_json,
    };
  } catch {
    return null;
  }
}

export async function deleteBriefForSession(
  sessionId: string,
  briefId: string
): Promise<boolean> {
  const db = getPool();
  if (!db) {
    const rows = await readLocalStore();
    const next = rows.filter((r) => !(r.id === briefId && r.sessionId === sessionId));
    if (next.length === rows.length) return false;
    await writeLocalStore(next);
    return true;
  }

  try {
    await ensureSchema(db);
    const res = await db.query(
      `DELETE FROM briefs WHERE id = $1 AND session_id = $2`,
      [briefId, sessionId]
    );
    return (res.rowCount ?? 0) > 0;
  } catch {
    return false;
  }
}
