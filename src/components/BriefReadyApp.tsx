'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AnalysisResult,
  BriefPoint,
  CATEGORIES,
  CATEGORY_LABELS,
  Category,
  DeliverableItem,
  DraftBriefFields,
} from '@/lib/briefready/types';
import { EXAMPLE_REQUESTS } from '@/lib/briefready/examples';

export interface SavedBriefSummary {
  id: string;
  title: string;
  createdAt: string;
}

export interface SavedBriefRecord extends SavedBriefSummary {
  requestText: string;
  analysis: AnalysisResult;
  editedBrief: DraftBriefFields;
  deliverables: DeliverableItem[];
}

interface TextSegment {
  text: string;
  point: BriefPoint | null;
}

function buildHighlightedSegments(requestText: string, points: BriefPoint[]): TextSegment[] {
  const spans = points
    .filter((p) => p.startIndex !== null && p.endIndex !== null && p.label !== 'missing')
    .map((p) => ({
      start: p.startIndex as number,
      end: p.endIndex as number,
      point: p,
    }))
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const segments: TextSegment[] = [];
  let cursor = 0;

  for (const span of spans) {
    if (span.start < cursor) continue; // skip overlapping spans
    if (span.start > cursor) {
      segments.push({ text: requestText.slice(cursor, span.start), point: null });
    }
    segments.push({ text: requestText.slice(span.start, span.end), point: span.point });
    cursor = span.end;
  }

  if (cursor < requestText.length) {
    segments.push({ text: requestText.slice(cursor), point: null });
  }

  return segments;
}

function formatBriefForCopy(brief: DraftBriefFields, deliverables: DeliverableItem[]): string {
  const lines: string[] = ['PROJECT BRIEF', '=============', ''];
  for (const cat of CATEGORIES) {
    lines.push(`${CATEGORY_LABELS[cat]}:`);
    lines.push(brief[cat] || 'To be confirmed');
    lines.push('');
  }
  lines.push('DELIVERABLES CHECKLIST (CONFIRMED ONLY)');
  lines.push('--------------------------------------');
  if (deliverables.length === 0) {
    lines.push('- None confirmed yet');
  } else {
    for (const d of deliverables) {
      lines.push(`- [${d.done ? 'x' : ' '}] ${d.text} ("${d.quote}")`);
    }
  }
  return lines.join('\n');
}

function formatQuestionsForCopy(analysis: AnalysisResult): string {
  if (analysis.questions.length === 0) {
    return 'No open questions.';
  }
  const lines: string[] = ['QUESTIONS FOR CLIENT', '====================', ''];
  for (const q of analysis.questions) {
    lines.push(`[${q.priority}] ${CATEGORY_LABELS[q.category]}: ${q.question}`);
  }
  return lines.join('\n');
}

export default function BriefReadyApp() {
  const [requestText, setRequestText] = useState('');
  const [exampleIndex, setExampleIndex] = useState(0);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [editedBrief, setEditedBrief] = useState<DraftBriefFields | null>(null);
  const [deliverables, setDeliverables] = useState<DeliverableItem[]>([]);
  const [activePointId, setActivePointId] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [savedBriefs, setSavedBriefs] = useState<SavedBriefSummary[]>([]);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [activeBriefId, setActiveBriefId] = useState<string | null>(null);
  const [pointFilter, setPointFilter] = useState<'all' | 'confirmed' | 'unclear' | 'missing'>('all');
  const [rightTab, setRightTab] = useState<'brief' | 'checklist' | 'questions'>('brief');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  const highlightRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const workspaceRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    void loadSavedBriefs();
    const savedTheme = localStorage.getItem('briefready_theme');
    if (savedTheme === 'dark' || savedTheme === 'light') {
      setTheme(savedTheme);
      document.documentElement.setAttribute('data-theme', savedTheme);
    }
  }, []);

  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('briefready_theme', next);
  }

  async function loadSavedBriefs() {
    try {
      const res = await fetch('/api/briefs', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        briefs?: SavedBriefSummary[];
        warning?: string;
      };
      if (data.briefs) setSavedBriefs(data.briefs);
      if (data.warning) setStorageWarning(data.warning);
    } catch {
      // Ignore network errors on initial list load
    }
  }

  function handleTryExample() {
    const example = EXAMPLE_REQUESTS[exampleIndex % EXAMPLE_REQUESTS.length];
    setExampleIndex((prev) => prev + 1);
    setRequestText(example.text);
    setErrorMsg(null);
    setStatusMsg(`Loaded example: ${example.title}. Click "Make the brief" to analyze.`);
  }

  async function handleAnalyze(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const trimmed = requestText.trim();
    if (trimmed.length < 10) {
      setErrorMsg('Please paste at least 10 characters.');
      return;
    }
    if (trimmed.length > 8000) {
      setErrorMsg('Request is too long. Please keep it under 8,000 characters.');
      return;
    }

    setIsAnalyzing(true);
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestText: trimmed }),
      });

      const data = (await res.json()) as AnalysisResult & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not analyze the request.');
        return;
      }

      setAnalysis(data);
      setEditedBrief({ ...data.brief });
      setDeliverables(data.deliverables);
      setActivePointId(null);
      setActiveBriefId(null);
      if (data.warning) {
        setStatusMsg(data.warning);
      } else {
        setStatusMsg(
          data.analysisMode === 'gemini+rules'
            ? 'Analyzed with Gemini and verified by BriefReady rules.'
            : 'Analyzed with BriefReady rules.'
        );
      }
    } catch {
      setErrorMsg('Network error while analyzing. Please try again.');
    } finally {
      setIsAnalyzing(false);
    }
  }

  function handleSelectPoint(pointId: string | null) {
    if (!pointId) return;
    setActivePointId(pointId);
    const el = highlightRefs.current[pointId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function handleBriefFieldChange(cat: Category, value: string) {
    setEditedBrief((prev) => (prev ? { ...prev, [cat]: value } : prev));
  }

  function handleToggleDeliverable(id: string) {
    setDeliverables((prev) =>
      prev.map((item) => (item.id === id ? { ...item, done: !item.done } : item))
    );
  }

  async function handleCopy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setStatusMsg(`Copied ${label} to clipboard.`);
    } catch {
      setErrorMsg(`Could not copy ${label} automatically. Please select and copy manually.`);
    }
  }

  async function handleSaveBrief() {
    if (!analysis || !editedBrief) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const firstLine = requestText.trim().split('\n')[0].slice(0, 60);
      const title = firstLine || 'Untitled brief';
      const res = await fetch('/api/briefs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeBriefId,
          title,
          requestText: analysis.requestText,
          analysis,
          editedBrief,
          deliverables,
        }),
      });
      const data = (await res.json()) as {
        brief?: SavedBriefSummary;
        error?: string;
        warning?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not save brief.');
        return;
      }
      if (data.warning) {
        setStorageWarning(data.warning);
        setStatusMsg(data.warning);
      } else if (data.brief) {
        setActiveBriefId(data.brief.id);
        setStatusMsg('Brief saved for this browser.');
        await loadSavedBriefs();
      }
    } catch {
      setErrorMsg('Network error while saving brief.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleOpenSaved(id: string) {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/briefs/${id}`, { cache: 'no-store' });
      const data = (await res.json()) as { brief?: SavedBriefRecord; error?: string };
      if (!res.ok || !data.brief) {
        setErrorMsg(data.error || 'Could not open saved brief.');
        return;
      }
      setRequestText(data.brief.requestText);
      setAnalysis(data.brief.analysis);
      setEditedBrief(data.brief.editedBrief);
      setDeliverables(data.brief.deliverables);
      setActiveBriefId(data.brief.id);
      setActivePointId(null);
      setStatusMsg(`Opened "${data.brief.title}".`);
    } catch {
      setErrorMsg('Could not load saved brief.');
    }
  }

  async function handleDeleteSaved(id: string) {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/briefs/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        setErrorMsg('Could not delete brief.');
        return;
      }
      if (activeBriefId === id) {
        setActiveBriefId(null);
      }
      setSavedBriefs((prev) => prev.filter((b) => b.id !== id));
      setStatusMsg('Deleted saved brief.');
    } catch {
      setErrorMsg('Network error while deleting brief.');
    }
  }

  const segments = useMemo(() => {
    if (!analysis) return [];
    return buildHighlightedSegments(analysis.requestText, analysis.points);
  }, [analysis]);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <h1 className="brand">BriefReady</h1>
          <p className="subtitle">
            Turn one messy client request into a verified brief. No proof, no Confirmed.
          </p>
        </div>
        <div className="btn-group">
          <p className="privacy-note">
            Don&apos;t paste personal or confidential details. Free-tier text may be reviewed by Google.
          </p>
          <button
            type="button"
            className="btn btn-sm"
            onClick={toggleTheme}
            style={{
              background: 'rgba(255,255,255,0.18)',
              borderColor: 'rgba(255,255,255,0.35)',
              color: '#ffffff',
            }}
          >
            {theme === 'light' ? 'Dark theme' : 'Light theme'}
          </button>
        </div>
      </header>

      <section className="input-section">
        <form onSubmit={handleAnalyze}>
          <div className="input-header">
            <label htmlFor="request-input" className="input-label">
              Client request (email, chat message, or notes)
            </label>
            <span className="char-count">{requestText.length} / 8,000 characters</span>
          </div>
          <textarea
            id="request-input"
            className="request-textarea"
            value={requestText}
            onChange={(e) => setRequestText(e.target.value)}
            placeholder="Paste a client request here (10 to 8,000 characters), or click Try an example..."
            maxLength={8000}
          />
          <div className="actions-row">
            <div className="btn-group">
              <button type="submit" className="btn btn-primary" disabled={isAnalyzing}>
                {isAnalyzing ? 'Analyzing...' : 'Make the brief'}
              </button>
              <button type="button" className="btn" onClick={handleTryExample}>
                Try an example
              </button>
              {requestText && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setRequestText('');
                    setAnalysis(null);
                    setEditedBrief(null);
                    setDeliverables([]);
                    setActivePointId(null);
                    setActiveBriefId(null);
                    setErrorMsg(null);
                    setStatusMsg(null);
                  }}
                >
                  Clear
                </button>
              )}
            </div>

            {analysis && editedBrief && (
              <div className="btn-group">
                <button type="button" className="btn btn-accent" onClick={handleSaveBrief} disabled={isSaving}>
                  {isSaving ? 'Saving...' : activeBriefId ? 'Update saved brief' : 'Save brief'}
                </button>
              </div>
            )}
          </div>
        </form>

        {errorMsg && <div className="status-bar status-error">{errorMsg}</div>}
        {!errorMsg && statusMsg && <div className="status-bar">{statusMsg}</div>}
        {storageWarning && !statusMsg && <div className="status-bar">{storageWarning}</div>}
      </section>

      {savedBriefs.length > 0 && (
        <section className="saved-bar" aria-label="Saved briefs">
          <span className="saved-bar-title">Saved briefs:</span>
          {savedBriefs.map((item) => (
            <span key={item.id} className="saved-chip">
              <button
                type="button"
                className="saved-chip-btn"
                onClick={() => handleOpenSaved(item.id)}
                title={`Opened ${item.title}`}
              >
                {item.title}
              </button>
              <button
                type="button"
                className="saved-chip-del"
                onClick={() => handleDeleteSaved(item.id)}
                aria-label={`Delete ${item.title}`}
                title="Delete saved brief"
              >
                x
              </button>
            </span>
          ))}
        </section>
      )}

      {!analysis ? (
        <section className="empty-state">
          <div className="how-it-works">
            <div className="step-box">
              <div className="step-num">1</div>
              <div>
                <strong>Paste a messy request</strong>
                <div className="step-desc">Email, chat message, or rough notes (or click Try an example).</div>
              </div>
            </div>
            <div className="step-box">
              <div className="step-num">2</div>
              <div>
                <strong>Spot facts vs. guesses</strong>
                <div className="step-desc">See what is Confirmed, Unclear, or Missing—with exact quotes.</div>
              </div>
            </div>
            <div className="step-box">
              <div className="step-num">3</div>
              <div>
                <strong>Edit &amp; copy to client</strong>
                <div className="step-desc">Copy the verified brief, confirmed deliverables, and questions.</div>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <>
          <div className="glance-grid" aria-label="At a glance summary">
            <button
              type="button"
              className={`glance-card glance-confirmed${pointFilter === 'confirmed' ? ' glance-active' : ''}`}
              onClick={() => {
                setPointFilter(pointFilter === 'confirmed' ? 'all' : 'confirmed');
                workspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }}
            >
              <span className="glance-num">
                {analysis.points.filter((p) => p.label === 'confirmed').length}
              </span>
              <span className="glance-label">Confirmed</span>
            </button>
            <button
              type="button"
              className={`glance-card glance-unclear${pointFilter === 'unclear' ? ' glance-active' : ''}`}
              onClick={() => {
                setPointFilter(pointFilter === 'unclear' ? 'all' : 'unclear');
                workspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }}
            >
              <span className="glance-num">
                {analysis.points.filter((p) => p.label === 'unclear').length}
              </span>
              <span className="glance-label">Unclear</span>
            </button>
            <button
              type="button"
              className={`glance-card glance-missing${pointFilter === 'missing' ? ' glance-active' : ''}`}
              onClick={() => {
                setPointFilter(pointFilter === 'missing' ? 'all' : 'missing');
                workspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }}
            >
              <span className="glance-num">
                {analysis.points.filter((p) => p.label === 'missing').length}
              </span>
              <span className="glance-label">Missing</span>
            </button>
            <button
              type="button"
              className="glance-card glance-questions"
              onClick={() => {
                setRightTab('questions');
                workspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }}
            >
              <span className="glance-num">{analysis.questions.length}</span>
              <span className="glance-label">Questions to ask</span>
            </button>
          </div>

          <section ref={workspaceRef} className="columns" aria-label="Brief analysis workspace">
          {/* LEFT COLUMN */}
          <div className="column">
            <h2 className="col-heading">1. Original Request</h2>
            <div className="wireframe-legend">
              <span className="legend-item">
                <span className="legend-box legend-solid" /> Confirmed
              </span>
              <span className="legend-item">
                <span className="legend-box legend-dashed" /> Unclear
              </span>
              <span className="legend-item">
                <span className="legend-box legend-crossed" /> Not wanted
              </span>
            </div>
            <div className="request-preview">
              {segments.map((seg, idx) => {
                if (!seg.point) {
                  return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
                }
                const pt = seg.point;
                const isActive = activePointId === pt.id;
                let cls = 'hl-confirmed';
                if (pt.polarity === 'not_wanted') cls = 'hl-not-wanted';
                else if (pt.label === 'unclear') cls = 'hl-unclear';
                if (isActive) cls += ' hl-active';

                return (
                  <span
                    key={`${pt.id}-${idx}`}
                    ref={(el) => {
                      highlightRefs.current[pt.id] = el;
                    }}
                    className={cls}
                    onClick={() => setActivePointId(pt.id)}
                    title={`${CATEGORY_LABELS[pt.category]}: ${pt.label}`}
                  >
                    {seg.text}
                  </span>
                );
              })}
            </div>
          </div>

          {/* MIDDLE COLUMN */}
          <div className="column">
            <h2 className="col-heading">
              <span>
                2. Extracted points (
                {
                  analysis.points.filter((p) => pointFilter === 'all' || p.label === pointFilter)
                    .length
                }
                )
              </span>
            </h2>
            <div className="points-list">
              {analysis.points
                .filter((p) => pointFilter === 'all' || p.label === pointFilter)
                .map((pt) => {
                const isActive = activePointId === pt.id;
                let badgeClass = 'badge badge-confirmed';
                let badgeText = 'Confirmed';
                if (pt.label === 'missing') {
                  badgeClass = 'badge badge-missing';
                  badgeText = 'Missing';
                } else if (pt.label === 'unclear') {
                  badgeClass = 'badge badge-unclear';
                  badgeText = 'Unclear';
                } else if (pt.polarity === 'not_wanted') {
                  badgeClass = 'badge badge-not-wanted';
                  badgeText = 'Confirmed: Not wanted';
                }

                return (
                  <button
                    key={pt.id}
                    type="button"
                    className={`point-row point-row-${pt.label}${isActive ? ' point-row-active' : ''}`}
                    onClick={() => handleSelectPoint(pt.id)}
                  >
                    <div className="point-top">
                      <span className="point-cat">{CATEGORY_LABELS[pt.category]}</span>
                      <span className={badgeClass}>{badgeText}</span>
                    </div>
                    <div>{pt.summary}</div>
                    {pt.quote && <div className="point-quote">&ldquo;{pt.quote}&rdquo;</div>}
                  </button>
                );
              })}
            </div>
          </div>

          {/* RIGHT COLUMN */}
          <div className="column">
            <h2 className="col-heading">
              <span>3. Brief &amp; Action Plan</span>
              {editedBrief && (
                <span className="btn-group">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleCopy(formatBriefForCopy(editedBrief, deliverables), 'brief')}
                  >
                    Copy brief
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => handleCopy(formatQuestionsForCopy(analysis), 'questions')}
                  >
                    Copy questions
                  </button>
                </span>
              )}
            </h2>
            <div className="tabs-row" role="tablist" aria-label="Brief sections">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'brief'}
                className={`tab-btn${rightTab === 'brief' ? ' tab-btn-active' : ''}`}
                onClick={() => setRightTab('brief')}
              >
                Editable Brief
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'checklist'}
                className={`tab-btn${rightTab === 'checklist' ? ' tab-btn-active' : ''}`}
                onClick={() => setRightTab('checklist')}
              >
                Checklist ({deliverables.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'questions'}
                className={`tab-btn${rightTab === 'questions' ? ' tab-btn-active' : ''}`}
                onClick={() => setRightTab('questions')}
              >
                Questions ({analysis.questions.length})
              </button>
            </div>

            {rightTab === 'brief' && editedBrief && (
              <div className="brief-fields-grid">
                {CATEGORIES.map((cat) => (
                  <div key={cat}>
                    <label htmlFor={`brief-${cat}`} className="brief-field-label">
                      {CATEGORY_LABELS[cat]}
                    </label>
                    <textarea
                      id={`brief-${cat}`}
                      className="brief-textarea"
                      value={editedBrief[cat]}
                      onChange={(e) => handleBriefFieldChange(cat, e.target.value)}
                    />
                  </div>
                ))}
              </div>
            )}

            {rightTab === 'checklist' && (
              <>
                <h3 className="section-subheading" style={{ marginTop: 0 }}>
                  Deliverables checklist (confirmed items only)
                </h3>
                {deliverables.length > 0 && (
                  <div className="progress-wrap">
                    <div className="progress-label">
                      <span>Completed</span>
                      <span>
                        {deliverables.filter((d) => d.done).length} / {deliverables.length}
                      </span>
                    </div>
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{
                          width: `${Math.round(
                            (deliverables.filter((d) => d.done).length / deliverables.length) * 100
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
                {deliverables.length === 0 ? (
                  <p className="subtitle" style={{ color: 'var(--muted)' }}>
                    No confirmed deliverables yet.
                  </p>
                ) : (
                  <ul className="checklist">
                    {deliverables.map((item) => (
                      <li key={item.id} className="checklist-item">
                        <input
                          id={`del-${item.id}`}
                          type="checkbox"
                          checked={item.done}
                          onChange={() => handleToggleDeliverable(item.id)}
                        />
                        <label htmlFor={`del-${item.id}`}>
                          <strong>{CATEGORY_LABELS[item.category]}:</strong> {item.text} (
                          &ldquo;{item.quote}&rdquo;)
                        </label>
                      </li>
                    ))}
                  </ul>
                )}

                <h3 className="section-subheading">
                  Needs confirmation ({analysis.points.filter((p) => p.label !== 'confirmed').length})
                </h3>
                <ul className="checklist">
                  {analysis.points
                    .filter((p) => p.label !== 'confirmed')
                    .map((p) => (
                      <li key={`nc-${p.id}`} className="checklist-item">
                        <span>
                          <strong>{CATEGORY_LABELS[p.category]}:</strong>{' '}
                          {p.quote ? `"${p.quote}" (unclear)` : 'Not mentioned'}
                        </span>
                      </li>
                    ))}
                </ul>
              </>
            )}

            {rightTab === 'questions' && (
              <>
                <h3 className="section-subheading" style={{ marginTop: 0 }}>
                  Questions to ask ({analysis.questions.length})
                </h3>
                {analysis.questions.length === 0 ? (
                  <p className="subtitle" style={{ color: 'var(--muted)' }}>
                    No open questions.
                  </p>
                ) : (
                  <ul className="questions-list">
                    {analysis.questions.map((q) => (
                      <li key={q.id} className="question-item">
                        <div>
                          <span
                            className={
                              q.priority === 'High' ? 'priority-high' : 'priority-medium'
                            }
                          >
                            [{q.priority}]
                          </span>{' '}
                          <strong>{CATEGORY_LABELS[q.category]}</strong>
                        </div>
                        <div>{q.question}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </section>
        </>
      )}
    </main>
  );
}
