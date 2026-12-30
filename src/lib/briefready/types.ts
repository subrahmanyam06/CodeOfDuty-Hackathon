import { z } from 'zod';

export const CATEGORIES = [
  'pages',
  'features',
  'content',
  'design',
  'deadline',
  'budget',
  'audience',
  'responsibilities',
  'definition_of_done',
] as const;

export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  pages: 'Pages',
  features: 'Features',
  content: 'Content',
  design: 'Design',
  deadline: 'Deadline',
  budget: 'Budget',
  audience: 'Audience',
  responsibilities: 'Responsibilities',
  definition_of_done: 'Definition of done',
};

export type PointLabel = 'confirmed' | 'unclear' | 'missing';
export type PointPolarity = 'wanted' | 'not_wanted' | 'neutral';
export type QuestionPriority = 'High' | 'Medium';

export interface BriefPoint {
  id: string;
  category: Category;
  label: PointLabel;
  polarity: PointPolarity;
  summary: string;
  quote: string | null;
  startIndex: number | null;
  endIndex: number | null;
  source: 'rules' | 'gemini_verified';
}

export interface BriefQuestion {
  id: string;
  category: Category;
  priority: QuestionPriority;
  question: string;
  reason: string;
}

export interface DeliverableItem {
  id: string;
  category: Category;
  text: string;
  quote: string;
  done: boolean;
}

export interface WireframeBlock {
  id: string;
  title: string;
  category: Category;
  status: 'confirmed' | 'unclear' | 'missing' | 'not_wanted';
  pointId: string | null;
}

export type DraftBriefFields = Record<Category, string>;

export interface AnalysisResult {
  requestText: string;
  points: BriefPoint[];
  brief: DraftBriefFields;
  deliverables: DeliverableItem[];
  questions: BriefQuestion[];
  wireframe: WireframeBlock[];
  analysisMode: 'rules' | 'gemini+rules';
  warning?: string;
}

export const AnalyzeRequestSchema = z.object({
  requestText: z
    .string()
    .trim()
    .min(10, 'Request must be at least 10 characters.')
    .max(8000, 'Request must be 8,000 characters or fewer.'),
});

export const GeminiCandidatePointSchema = z.object({
  category: z.enum(CATEGORIES),
  polarity: z.enum(['wanted', 'not_wanted', 'neutral']),
  summary: z.string().min(1).max(200),
  quote: z.string().min(1).max(400),
});

export const GeminiExtractionSchema = z.object({
  points: z.array(GeminiCandidatePointSchema).max(30),
});

export type GeminiCandidatePoint = z.infer<typeof GeminiCandidatePointSchema>;
