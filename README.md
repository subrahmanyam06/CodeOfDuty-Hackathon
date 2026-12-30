# BriefReady

**Live Demo:** https://code-of-duty-hackathon-pgbj.vercel.app

BriefReady turns a messy client request (email, chat message, or notes) into a verified, editable project brief.

**Core rule:** No proof, no `Confirmed`. Code rules decide the labels (`Confirmed`, `Unclear`, `Missing`), never the AI. An AI-extracted point is only accepted if its exact quote exists verbatim in the request.

## Features
- Paste a request (10 to 8,000 characters) or click **Try an example**.
- Checks 8 details: Pages, Features, Content, Design, Deadline, Budget, Audience, Definition of done.
- Three-column workspace (stacked on mobile):
  - **Left:** Original request with clickable highlights + a wireframe ("Picture of the website so far") showing solid (confirmed), dashed (unclear), dotted `?` (missing), and crossed-out (not wanted) blocks.
  - **Middle:** Extracted points with labels and exact quotes.
  - **Right:** Editable draft brief (unknowns default to `To be confirmed`), confirmed-only deliverables checklist, and `High` / `Medium` questions to ask the client.
- Copy brief or copy questions to clipboard.
- Save and reopen briefs per browser using an `httpOnly` random session cookie and PostgreSQL (`pg`).
- Graceful fallback: if Gemini or PostgreSQL is unavailable, analysis still works using deterministic rules.

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create `.env.local` from `.env.example`:
   ```bash
   cp .env.example .env.local
   ```
   Set:
   - `GEMINI_API_KEY`: Your Gemini API key (server-side only).
   - `DATABASE_URL`: PostgreSQL connection string (optional; if omitted, analysis still works and saving is disabled with a clear notice).

3. Run tests:
   ```bash
   npm test
   ```

4. Start the development server:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## Database Schema

BriefReady automatically creates the `briefs` table on first database call:

```sql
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
```

## Deploy on Vercel

1. Push the `hackthon` directory (or set it as the Root Directory in Vercel).
2. Add environment variables in Vercel Project Settings:
   - `GEMINI_API_KEY`
   - `DATABASE_URL` (e.g. Neon, Supabase, or Vercel Postgres connection string)
3. Deploy with `vercel --prod` or via Git integration.
4. Open the live URL in an incognito window and test a messy request.
