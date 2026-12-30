import { GoogleGenAI } from '@google/genai';
import { analyzeRequestWithRules } from './rules';
import { AnalysisResult, GeminiExtractionSchema } from './types';

const SYSTEM_PROMPT = `You extract project requirements from a client request into JSON.
Return ONLY JSON matching:
{
  "points": [
    {
      "category": "pages" | "features" | "content" | "design" | "deadline" | "budget" | "audience" | "definition_of_done",
      "polarity": "wanted" | "not_wanted" | "neutral",
      "summary": "short 3-10 word summary",
      "quote": "exact verbatim substring copied character-for-character from the client request"
    }
  ]
}

Rules:
- Every quote MUST be an exact, verbatim substring from the client request. Never paraphrase or invent quotes.
- If a clause says something is NOT wanted (e.g. "No online payment", "not a blog"), set polarity to "not_wanted".
- Do not guess or infer anything that is not written in the request.
- Omit categories that are not mentioned at all.`;

export async function analyzeRequest(requestText: string): Promise<AnalysisResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return analyzeRequestWithRules(
      requestText,
      undefined,
      'Gemini API key not configured; analyzed using rules only.'
    );
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const modelName = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);

    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: `Client request:\n"""\n${requestText}\n"""`,
        config: {
          systemInstruction: SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          temperature: 0.1,
          abortSignal: controller.signal,
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        return analyzeRequestWithRules(
          requestText,
          undefined,
          'Gemini returned an empty response; analyzed using rules only.'
        );
      }

      const parsedJson: unknown = JSON.parse(rawText);
      const validated = GeminiExtractionSchema.safeParse(parsedJson);
      if (!validated.success) {
        return analyzeRequestWithRules(
          requestText,
          undefined,
          'Gemini output failed validation; analyzed using rules only.'
        );
      }

      return analyzeRequestWithRules(requestText, validated.data.points);
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return analyzeRequestWithRules(
      requestText,
      undefined,
      'Gemini request failed; analyzed using rules only.'
    );
  }
}
