import {
  AnalysisResult,
  BriefPoint,
  BriefQuestion,
  CATEGORIES,
  CATEGORY_LABELS,
  Category,
  DeliverableItem,
  DraftBriefFields,
  GeminiCandidatePoint,
  PointLabel,
  PointPolarity,
  QuestionPriority,
  WireframeBlock,
} from './types';

const VAGUE_TERMS = [
  'modern',
  'clean',
  'nice',
  'sleek',
  'fresh',
  'minimal',
  'minimalist',
  'simple',
  'cool',
  'good',
  'great',
  'professional',
  'quickly',
  'quick',
  'fast',
  'asap',
  'soon',
  'maybe',
  'perhaps',
  'possibly',
  'probably',
  'around',
  'roughly',
  'approximately',
  'approx',
  'something like',
  'kind of',
  'sort of',
  'not sure',
  'unsure',
  'flexible',
  'tbd',
  'to be decided',
  'depends',
  'etc',
  'and more',
  'and stuff',
  'a few',
  'some',
  'various',
  'cheap',
  'affordable',
  'low budget',
  'reasonable',
  'whatever works',
  'you decide',
  'open to ideas',
  'might need',
  'could use',
  'eventually',
  'later',
  'if possible',
  'ideally',
];

const NEGATION_PREFIXES = [
  'no ',
  'not ',
  "don't want ",
  'do not want ',
  "don't need ",
  'do not need ',
  'without ',
  'skip ',
  'exclude ',
  'avoid ',
  'never ',
  'no need for ',
  'not looking for ',
];

interface Clause {
  text: string;
  startIndex: number;
  endIndex: number;
}

/**
 * Splits request text into clauses with exact character offsets so every
 * extracted quote maps directly to a slice of the original request.
 */
export function splitIntoClauses(text: string): Clause[] {
  const clauses: Clause[] = [];
  const regex = /[^.!?\n;]+(?:[.!?\n;]+|$)/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const leadingWs = raw.indexOf(trimmed);
    const baseStart = match.index + leadingWs;

    // Further split on ", not " or " but not " or " instead of " only when contrasting
    // e.g. "We need a form, not a blog" -> ["We need a form", "not a blog"]
    const contrastRegex = /,\s+(?=not\b|no\b|without\b)|\s+(?=but\s+not\b|but\s+no\b|instead\s+of\b)/gi;
    let lastIdx = 0;
    let cMatch: RegExpExecArray | null;
    const subParts: Array<{ part: string; offset: number }> = [];

    while ((cMatch = contrastRegex.exec(trimmed)) !== null) {
      const part = trimmed.slice(lastIdx, cMatch.index).trim();
      if (part) {
        const partStart = trimmed.indexOf(part, lastIdx);
        subParts.push({ part, offset: baseStart + partStart });
      }
      const sepLen = cMatch[0].length;
      lastIdx = cMatch.index + (cMatch[0].startsWith(',') ? cMatch[0].indexOf(cMatch[0].trimStart()) : 1);
      if (lastIdx <= cMatch.index) lastIdx = cMatch.index + sepLen;
    }

    const tail = trimmed.slice(lastIdx).trim();
    if (tail) {
      const tailStart = trimmed.indexOf(tail, lastIdx);
      subParts.push({ part: tail, offset: baseStart + tailStart });
    }

    for (const sp of subParts) {
      const cleaned = sp.part.replace(/[.!?;,]+$/, '').trim();
      if (cleaned.length >= 2) {
        clauses.push({
          text: cleaned,
          startIndex: sp.offset,
          endIndex: sp.offset + cleaned.length,
        });
      }
    }
  }

  return clauses;
}

/**
 * Deterministic rule classifier: code rules decide the label, never the AI.
 * If a quote contains vague/hedging terms without concrete specifics, it is Unclear.
 * If a quote has concrete details (or explicit negation), it is Confirmed.
 */
export function classifyLabel(quote: string, category: Category, polarity: PointPolarity): PointLabel {
  const lower = quote.toLowerCase();

  // Explicit exclusions like "No online payment" or "not a blog" are Confirmed (not wanted)
  // unless they themselves are hedged ("maybe no blog").
  const hasHedge = /\b(maybe|perhaps|possibly|probably|not sure|unsure|might|could|if possible|ideally|tbd|depends|flexible|around|roughly|approximately|approx)\b/i.test(
    lower
  );

  if (polarity === 'not_wanted') {
    return hasHedge ? 'unclear' : 'confirmed';
  }

  if (hasHedge) {
    return 'unclear';
  }

  // Category-specific vagueness checks
  if (category === 'design') {
    const hasSpecificDesign =
      /(#[0-9a-f]{3,8}\b|\b(blue|red|green|black|white|navy|orange|purple|beige|gray|grey)\b|\b(font|typography|figma|brand guide|brand guidelines|palette|dark mode|light mode|like\s+https?:\/\/|reference\s+site)\b)/i.test(
        lower
      );
    const hasVagueDesign = /\b(modern|clean|nice|sleek|fresh|minimal|minimalist|simple|basic|cool|good|great|professional|eye-catching|pop)\b/i.test(
      lower
    );
    if (hasVagueDesign && !hasSpecificDesign) return 'unclear';
  }

  if (category === 'deadline') {
    const hasConcreteDate =
      /\b(\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}|\d+\s+(?:day|days|week|weeks|month|months)|end\s+of\s+(?:week|month|q[1-4]))\b/i.test(
        lower
      );
    const hasRelativeWeekday = /\b(next|this)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(
      lower
    );
    const hasVagueTime = /\b(quickly|quick|fast|asap|soon|rush|urgent|no rush|whenever|eventually|this year)\b/i.test(
      lower
    );
    if (hasRelativeWeekday && !hasConcreteDate) return 'unclear';
    if (hasVagueTime && !hasConcreteDate) return 'unclear';
    if (!hasConcreteDate) return 'unclear';
  }

  if (category === 'budget') {
    const hasConcreteAmount = /(?:[$€£₹]\s*\d[\d,]*(?:\.\d+)?k?|\b\d[\d,]*\s*(?:usd|eur|gbp|inr|rs|dollars?|k)\b)/i.test(
      lower
    );
    const hasRangeOrApprox = /\b(around|about|roughly|approx|up to|max|or so|depends|flexible|cheap|affordable|low|small|tight|tbd)\b/i.test(
      lower
    );
    if (!hasConcreteAmount || hasRangeOrApprox) return 'unclear';
  }

  if (category === 'pages' || category === 'features') {
    // Check if the clause only says vague things like "a few pages" or "some features"
    const hasVagueScope = /\b(a few|some|several|various|basic|standard|etc|and more|and stuff|whatever|typical)\b/i.test(
      lower
    );
    const hasConcreteItem =
      /\b(home|landing|about|contact|pricing|services|menu|portfolio|gallery|shop|store|blog|faq|booking|calendar|form|payment|checkout|stripe|paypal|login|account|signup|dashboard|search|newsletter|map|chat|cms|analytics|multilingual|testimonials|reviews)\b/i.test(
        lower
      );
    if (hasVagueScope && !hasConcreteItem) return 'unclear';
  }

  // General vague term check if no concrete anchor
  for (const term of VAGUE_TERMS) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(lower)) {
      // Allow confirmed if it's a concrete budget/date/item alongside non-hedging words
      if (category === 'budget' || category === 'deadline' || category === 'design') {
        return 'unclear';
      }
    }
  }

  return 'confirmed';
}

export function detectPolarity(clauseText: string): PointPolarity {
  const lower = clauseText.toLowerCase().trim();
  if (/\bno\s+rush\b/i.test(lower)) {
    return 'wanted';
  }
  for (const prefix of NEGATION_PREFIXES) {
    if (lower.startsWith(prefix) || new RegExp(`\\b${prefix.trim()}\\b`, 'i').test(lower)) {
      return 'not_wanted';
    }
  }
  if (/\b(don't|do not|won't|will not|never|skip|exclude|no need|not needed|without)\b/i.test(lower)) {
    return 'not_wanted';
  }
  return 'wanted';
}

interface PatternRule {
  category: Category;
  regex: RegExp;
  summarize: (matchText: string, polarity: PointPolarity) => string;
}

const PATTERN_RULES: PatternRule[] = [
  // Budget
  {
    category: 'budget',
    regex:
      /(?:[$€£₹]\s*\d[\d,]*(?:\.\d+)?k?|\b\d[\d,]*\s*(?:usd|eur|gbp|inr|rs|dollars?)\b|\bbudget\b|\bcheap\b|\baffordable\b|\blow[- ]cost\b|\bhow much\b)/i,
    summarize: (t, p) => (p === 'not_wanted' ? `Budget constraint: ${t}` : `Budget mentioned: ${t}`),
  },
  // Deadline
  {
    category: 'deadline',
    regex:
      /\b(deadline|launch|due|by\s+(?:monday|tuesday|wednesday|thursday|friday|next|end|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d)|in\s+\d+\s+(?:day|days|week|weeks|month|months)|asap|quickly|quick|fast|soon|no\s+rush|eventually|tbd|timeline|timeframe|this\s+week|next\s+week|next\s+month|rush)\b/i,
    summarize: (t) => `Timeline: ${t}`,
  },
  // Pages
  {
    category: 'pages',
    regex:
      /\b(pages?|landing\s+page|home\s*page|homepage|about\s*(?:us|page)?|contact\s*(?:us|page)?|pricing\s*(?:page)?|services?\s*(?:page)?|menu\s*(?:page)?|portfolio|faq\s*(?:page)?|blog|shop|store|one[- ]pager|single[- ]page|multi[- ]page)\b/i,
    summarize: (t, p) => (p === 'not_wanted' ? `Excluded page: ${t}` : `Page requested: ${t}`),
  },
  // Features
  {
    category: 'features',
    regex:
      /\b(contact\s+form|form|online\s+payment|payments?|checkout|stripe|paypal|booking|appointment|reservation|calendar|search|login|sign\s*up|account|dashboard|newsletter|email\s+list|map|chat|live\s+chat|gallery|cms|admin|analytics|multilingual|dark\s+mode|filter|cart|e-?commerce)\b/i,
    summarize: (t, p) => (p === 'not_wanted' ? `Not wanted: ${t}` : `Feature: ${t}`),
  },
  // Content
  {
    category: 'content',
    regex:
      /\b(copy|copywriting|text|photos?|images?|pictures?|logo|brand\s+assets?|videos?|product\s+list|testimonials?|reviews?|content|write\s+the\s+text|we\s+have\s+photos|need\s+copy)\b/i,
    summarize: (t, p) => (p === 'not_wanted' ? `Content excluded: ${t}` : `Content: ${t}`),
  },
  // Design
  {
    category: 'design',
    regex:
      /\b(design|look|feel|style|modern|clean|minimal|minimalist|sleek|fresh|simple|nice|cool|basic|professional|colors?|palette|fonts?|typography|figma|brand\s+guide|branding|like\s+https?:\/\/|reference)\b/i,
    summarize: (t) => `Design direction: ${t}`,
  },
  // Audience
  {
    category: 'audience',
    regex:
      /\b(audience|customers?|clients?|users?|visitors?|patients?|students?|parents?|homeowners?|businesses|b2b|b2c|restaurants?|startups?|freelancers?|locals?|seniors?|kids|families|members|for\s+(?:local|small|busy|young)\s+\w+)\b/i,
    summarize: (t) => `Target audience: ${t}`,
  },
  // Responsibilities
  {
    category: 'responsibilities',
    regex:
      /\b(we\s+will\s+provide|you\s+will\s+write|we\s+handle|you\s+handle|responsible\s+for|in\s+charge\s+of|who\s+writes|who\s+hosts|domain\s+setup|we\s+already\s+have\s+hosting)\b/i,
    summarize: (t) => `Responsibility: ${t}`,
  },
  // Definition of done
  {
    category: 'definition_of_done',
    regex:
      /\b(definition\s+of\s+done|done\s+when|live\s+on|deploy(?:ed)?|hosting|domain|mobile[- ]friendly|responsive|seo|lighthouse|accessibility|hand\s*off|ready\s+to\s+launch|working\s+on\s+our\s+domain)\b/i,
    summarize: (t) => `Completion criteria: ${t}`,
  },
];

/**
 * Finds exact substring index in requestText, trying exact match first.
 */
export function findExactQuoteIndex(
  requestText: string,
  quote: string
): { startIndex: number; endIndex: number; exactQuote: string } | null {
  if (!quote || quote.trim().length < 2) return null;
  const idx = requestText.indexOf(quote);
  if (idx !== -1) {
    return { startIndex: idx, endIndex: idx + quote.length, exactQuote: quote };
  }
  const lowerIdx = requestText.toLowerCase().indexOf(quote.toLowerCase());
  if (lowerIdx !== -1) {
    const exactQuote = requestText.slice(lowerIdx, lowerIdx + quote.length);
    return { startIndex: lowerIdx, endIndex: lowerIdx + quote.length, exactQuote };
  }
  return null;
}

/**
 * Runs deterministic rule-based extraction on the client request.
 */
export function extractRulePoints(requestText: string): BriefPoint[] {
  const clauses = splitIntoClauses(requestText);
  const points: BriefPoint[] = [];
  const seenKeys = new Set<string>();
  let counter = 1;

  for (const clause of clauses) {
    const polarity = detectPolarity(clause.text);

    for (const rule of PATTERN_RULES) {
      if (rule.regex.test(clause.text)) {
        const key = `${rule.category}:${clause.startIndex}:${clause.endIndex}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const label = classifyLabel(clause.text, rule.category, polarity);
        points.push({
          id: `pt-${counter++}`,
          category: rule.category,
          label,
          polarity,
          summary: rule.summarize(clause.text, polarity),
          quote: clause.text,
          startIndex: clause.startIndex,
          endIndex: clause.endIndex,
          source: 'rules',
        });
      }
    }
  }

  return points;
}

/**
 * Verifies AI candidate points:
 * 1. Rejects any point whose quote does not appear verbatim in requestText.
 * 2. Recomputes the label using deterministic code rules (never trusts AI labels).
 * 3. Merges with rule points without duplicating overlapping quotes in the same category.
 */
export function mergeVerifiedGeminiPoints(
  requestText: string,
  rulePoints: BriefPoint[],
  geminiCandidates: GeminiCandidatePoint[]
): BriefPoint[] {
  const merged = [...rulePoints];
  let counter = rulePoints.length + 1;

  for (const candidate of geminiCandidates) {
    const match = findExactQuoteIndex(requestText, candidate.quote);
    if (!match) {
      // Core rule: no proof in the request -> reject AI point
      continue;
    }

    const overlapsExisting = merged.some(
      (existing) =>
        existing.category === candidate.category &&
        existing.startIndex !== null &&
        existing.endIndex !== null &&
        Math.max(existing.startIndex, match.startIndex) < Math.min(existing.endIndex, match.endIndex)
    );
    if (overlapsExisting) continue;

    // Code rules decide polarity & label
    const rulePolarity = detectPolarity(match.exactQuote);
    const polarity: PointPolarity =
      candidate.polarity === 'not_wanted' || rulePolarity === 'not_wanted' ? 'not_wanted' : candidate.polarity;
    const label = classifyLabel(match.exactQuote, candidate.category, polarity);

    merged.push({
      id: `pt-${counter++}`,
      category: candidate.category,
      label,
      polarity,
      summary: candidate.summary.trim(),
      quote: match.exactQuote,
      startIndex: match.startIndex,
      endIndex: match.endIndex,
      source: 'gemini_verified',
    });
  }

  return merged;
}

/**
 * Ensures all 8 required categories are represented. Any category with zero
 * extracted points gets a `missing` point with `quote: null`.
 */
export function ensureAllCategories(points: BriefPoint[]): BriefPoint[] {
  const result = [...points];
  let missingCounter = 1;

  for (const category of CATEGORIES) {
    const hasCategory = result.some((p) => p.category === category);
    if (!hasCategory) {
      result.push({
        id: `missing-${missingCounter++}`,
        category,
        label: 'missing',
        polarity: 'neutral',
        summary: `${CATEGORY_LABELS[category]} not mentioned in request`,
        quote: null,
        startIndex: null,
        endIndex: null,
        source: 'rules',
      });
    }
  }

  return result;
}

export function buildDraftBrief(points: BriefPoint[]): DraftBriefFields {
  const brief = {} as DraftBriefFields;

  for (const category of CATEGORIES) {
    const catPoints = points.filter((p) => p.category === category && p.label !== 'missing');
    const confirmedWanted = catPoints.filter((p) => p.label === 'confirmed' && p.polarity !== 'not_wanted');
    const confirmedNotWanted = catPoints.filter((p) => p.label === 'confirmed' && p.polarity === 'not_wanted');
    const unclear = catPoints.filter((p) => p.label === 'unclear');

    const lines: string[] = [];
    for (const p of confirmedWanted) {
      lines.push(p.quote ? `${p.summary} ("${p.quote}")` : p.summary);
    }
    for (const p of confirmedNotWanted) {
      lines.push(`Excluded (not wanted): "${p.quote}"`);
    }
    if (unclear.length > 0 && confirmedWanted.length === 0) {
      lines.push(`To be confirmed (unclear: ${unclear.map((u) => `"${u.quote}"`).join(', ')})`);
    } else if (unclear.length > 0) {
      lines.push(`Needs clarification: ${unclear.map((u) => `"${u.quote}"`).join(', ')}`);
    }

    brief[category] = lines.length > 0 ? lines.join('\n') : 'To be confirmed';
  }

  return brief;
}

export function buildDeliverables(points: BriefPoint[]): DeliverableItem[] {
  // Deliverables checklist: confirmed wanted items only
  return points
    .filter((p) => p.label === 'confirmed' && p.polarity === 'wanted' && p.quote !== null)
    .map((p, index) => ({
      id: `del-${index + 1}`,
      category: p.category,
      text: p.summary,
      quote: p.quote as string,
      done: false,
    }));
}

const DEFAULT_CATEGORY_QUESTIONS: Record<Category, { priority: QuestionPriority; question: string }> = {
  pages: {
    priority: 'High',
    question: 'Which exact pages do you need in the first version (for example: Home, About, Services, Contact)?',
  },
  features: {
    priority: 'High',
    question: 'What specific interactive features are required at launch, and is anything explicitly out of scope?',
  },
  content: {
    priority: 'Medium',
    question: 'Will you provide the final text, photos, and logo, or do you need help creating them?',
  },
  design: {
    priority: 'Medium',
    question: 'Do you have brand colors, fonts, or 1-2 reference websites whose style you want to follow?',
  },
  deadline: {
    priority: 'High',
    question: 'What is your target launch date, and is that date fixed or flexible?',
  },
  budget: {
    priority: 'High',
    question: 'What budget range have you set aside for this project?',
  },
  audience: {
    priority: 'Medium',
    question: 'Who is the primary target audience for this website, and what action should they take?',
  },
  responsibilities: {
    priority: 'Medium',
    question: 'Who is responsible for providing copy, images, domain access, and hosting setup?',
  },
  definition_of_done: {
    priority: 'High',
    question: 'What must be tested and live for you to consider the project complete and ready to sign off?',
  },
};

export function buildQuestions(points: BriefPoint[]): BriefQuestion[] {
  const questions: BriefQuestion[] = [];
  let qCounter = 1;

  for (const category of CATEGORIES) {
    const catPoints = points.filter((p) => p.category === category);
    const hasConfirmed = catPoints.some((p) => p.label === 'confirmed');
    const unclearPoints = catPoints.filter((p) => p.label === 'unclear');
    const isMissing = catPoints.every((p) => p.label === 'missing');

    if (isMissing) {
      const def = DEFAULT_CATEGORY_QUESTIONS[category];
      questions.push({
        id: `q-${qCounter++}`,
        category,
        priority: def.priority,
        question: def.question,
        reason: `${CATEGORY_LABELS[category]} was not mentioned.`,
      });
    } else if (unclearPoints.length > 0) {
      const quotes = unclearPoints.map((u) => `"${u.quote}"`).join(', ');
      questions.push({
        id: `q-${qCounter++}`,
        category,
        priority: hasConfirmed ? 'Medium' : DEFAULT_CATEGORY_QUESTIONS[category].priority,
        question: `You mentioned ${quotes} for ${CATEGORY_LABELS[category].toLowerCase()}. Can you clarify the exact requirement?`,
        reason: `Unclear wording: ${quotes}`,
      });
    }
  }

  return questions.sort((a, b) => (a.priority === b.priority ? 0 : a.priority === 'High' ? -1 : 1));
}

export function buildWireframe(points: BriefPoint[]): WireframeBlock[] {
  const blocks: WireframeBlock[] = [];

  for (const category of CATEGORIES) {
    const catPoints = points.filter((p) => p.category === category);
    for (const p of catPoints) {
      if (p.label === 'missing') {
        blocks.push({
          id: `wf-${p.id}`,
          title: `${CATEGORY_LABELS[category]}?`,
          category,
          status: 'missing',
          pointId: p.id,
        });
      } else if (p.polarity === 'not_wanted') {
        blocks.push({
          id: `wf-${p.id}`,
          title: p.quote ?? p.summary,
          category,
          status: 'not_wanted',
          pointId: p.id,
        });
      } else {
        blocks.push({
          id: `wf-${p.id}`,
          title: p.quote ?? p.summary,
          category,
          status: p.label,
          pointId: p.id,
        });
      }
    }
  }

  return blocks;
}

export function analyzeRequestWithRules(
  requestText: string,
  geminiCandidates?: GeminiCandidatePoint[],
  warning?: string
): AnalysisResult {
  const rulePoints = extractRulePoints(requestText);
  const combined =
    geminiCandidates && geminiCandidates.length > 0
      ? mergeVerifiedGeminiPoints(requestText, rulePoints, geminiCandidates)
      : rulePoints;

  // Conflicting page counts (e.g. "5 pages" and later "one page") -> both Unclear
  const pageCountPoints = combined.filter(
    (p) => p.category === 'pages' && p.quote && /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+pages?\b/i.test(p.quote)
  );
  if (pageCountPoints.length > 1) {
    for (const p of pageCountPoints) {
      p.label = 'unclear';
    }
  }

  const allPoints = ensureAllCategories(combined);

  return {
    requestText,
    points: allPoints,
    brief: buildDraftBrief(allPoints),
    deliverables: buildDeliverables(allPoints),
    questions: buildQuestions(allPoints),
    wireframe: buildWireframe(allPoints),
    analysisMode: geminiCandidates && geminiCandidates.length > 0 ? 'gemini+rules' : 'rules',
    warning,
  };
}
