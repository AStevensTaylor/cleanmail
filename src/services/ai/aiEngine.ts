import { z } from 'zod';
import {
  AICapabilities,
  AIProviderKind,
  EmailMessage,
  EmailThread,
  MagicCueEntity,
  MagicCueSuggestion,
  ThreadSummary,
} from '@/types/mail';
import {
  extractMagicCuesLocally,
  findCrossEmailMagicCues,
  generateSmartRepliesLocally,
  polishDraftLocally,
  stripQuotedTextAndSignatures,
  summarizeThreadLocally,
} from './localHeuristicEngine';
import { nativeAIProviders } from './nativeProviders';

const SummaryJsonSchema = z.object({
  tldr: z.string().min(4),
  bullets: z.array(z.string()).min(1).max(5),
  actionItems: z.array(z.string()).max(5).default([]),
  sentiment: z
    .enum(['urgent', 'action-needed', 'informational', 'fyi'])
    .default('informational'),
});

const NotificationClassifySchema = z.object({
  importanceBoost: z.number().min(-30).max(30),
  preview: z.string().min(4).max(160),
});

function extractFirstJsonObject(raw: string): unknown | null {
  const cleaned = raw
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

export class OnDeviceAIEngine {
  async getCapabilities(
    preferredProvider: AIProviderKind | 'auto',
    activeLlamaModelPath?: string
  ): Promise<AICapabilities> {
    return nativeAIProviders.probeCapabilities(
      preferredProvider,
      activeLlamaModelPath
    );
  }

  async summarizeThread(
    thread: EmailThread,
    messages: EmailMessage[],
    options: {
      preferredProvider: AIProviderKind | 'auto';
      activeLlamaModelPath?: string;
    }
  ): Promise<ThreadSummary> {
    const fallback = summarizeThreadLocally(thread, messages);
    const caps = await this.getCapabilities(
      options.preferredProvider,
      options.activeLlamaModelPath
    );

    if (caps.activeProvider === 'heuristic') {
      return fallback;
    }

    const sorted = [...messages].sort((a, b) => a.date - b.date);
    const condensed = sorted
      .slice(-6)
      .map((m) => {
        const clean = stripQuotedTextAndSignatures(m.bodyText).slice(0, 900);
        return `From: ${m.from.name || m.from.email}\n${clean}`;
      })
      .join('\n---\n');

    try {
      const res = await nativeAIProviders.generateWithNativeProvider({
        provider: caps.activeProvider,
        llamaModelPath: caps.activeLlamaModelPath,
        maxOutputTokens: 320,
        system:
          'You summarize email threads concisely on device. Reply ONLY with valid JSON: {"tldr":"1 sentence","bullets":["..."],"actionItems":["..."],"sentiment":"urgent|action-needed|informational|fyi"}.',
        prompt: `Subject: ${thread.subject}\n\n${condensed}`,
      });

      const parsedJson = extractFirstJsonObject(res.text);
      const validated = SummaryJsonSchema.safeParse(parsedJson);
      if (validated.success) {
        return {
          tldr: validated.data.tldr,
          bullets: validated.data.bullets,
          actionItems: validated.data.actionItems,
          sentiment: validated.data.sentiment,
          provider: res.provider,
          generatedAt: Date.now(),
          messageCountAtGeneration: messages.length,
        };
      }
    } catch {
      // Fall back cleanly to local deterministic NLP summary
    }

    return fallback;
  }

  extractMagicCues(message: EmailMessage): MagicCueEntity[] {
    return extractMagicCuesLocally(message);
  }

  findCrossEmailMagicCues(
    queryText: string,
    currentThreadId: string | undefined,
    allThreads: EmailThread[]
  ): MagicCueSuggestion[] {
    return findCrossEmailMagicCues(queryText, currentThreadId, allThreads);
  }

  async generateSmartReplies(
    thread: EmailThread,
    messages: EmailMessage[],
    crossEmailSuggestions: MagicCueSuggestion[],
    options?: {
      preferredProvider: AIProviderKind | 'auto';
      activeLlamaModelPath?: string;
    }
  ): Promise<string[]> {
    const fallback = generateSmartRepliesLocally(
      thread,
      messages,
      crossEmailSuggestions
    );
    if (!options) return fallback;

    const caps = await this.getCapabilities(
      options.preferredProvider,
      options.activeLlamaModelPath
    );
    if (caps.activeProvider === 'heuristic') {
      return fallback;
    }

    const latest = messages[messages.length - 1];
    if (!latest) return fallback;

    const cueHints = crossEmailSuggestions
      .map((s) => s.insertText)
      .join(' | ');

    try {
      const res = await nativeAIProviders.generateWithNativeProvider({
        provider: caps.activeProvider,
        llamaModelPath: caps.activeLlamaModelPath,
        maxOutputTokens: 160,
        system:
          'Write 3 short email reply options as JSON {"replies":["...","...","..."]}. Keep each under 22 words.',
        prompt: `Email from ${latest.from.name}: ${stripQuotedTextAndSignatures(latest.bodyText).slice(0, 700)}\n${cueHints ? `Helpful context from user inbox: ${cueHints}` : ''}`,
      });
      const json = extractFirstJsonObject(res.text);
      const parsed = z.object({ replies: z.array(z.string()).min(1) }).safeParse(json);
      if (parsed.success) {
        return parsed.data.replies.slice(0, 3);
      }
    } catch {
      // Fallback
    }

    return fallback;
  }

  async polishDraft(
    bodyText: string,
    tone: 'concise' | 'professional' | 'friendly',
    options?: {
      preferredProvider: AIProviderKind | 'auto';
      activeLlamaModelPath?: string;
    }
  ): Promise<string> {
    if (!options) return polishDraftLocally(bodyText, tone);

    const caps = await this.getCapabilities(
      options.preferredProvider,
      options.activeLlamaModelPath
    );
    if (caps.activeProvider === 'heuristic') {
      return polishDraftLocally(bodyText, tone);
    }

    try {
      const res = await nativeAIProviders.generateWithNativeProvider({
        provider: caps.activeProvider,
        llamaModelPath: caps.activeLlamaModelPath,
        maxOutputTokens: 320,
        system: `Rewrite the email draft in a ${tone} tone while preserving all facts, dates, and codes. Output only the rewritten email text.`,
        prompt: bodyText,
      });
      if (res.text.trim().length > 0) {
        return res.text.trim();
      }
    } catch {
      // Fallback
    }

    return polishDraftLocally(bodyText, tone);
  }

  async classifyNotificationWithAI(
    message: EmailMessage,
    options: {
      preferredProvider: AIProviderKind | 'auto';
      activeLlamaModelPath?: string;
    }
  ): Promise<{ importanceBoost: number; preview: string } | null> {
    const caps = await this.getCapabilities(
      options.preferredProvider,
      options.activeLlamaModelPath
    );
    if (caps.activeProvider === 'heuristic') {
      return null;
    }

    try {
      const res = await nativeAIProviders.generateWithNativeProvider({
        provider: caps.activeProvider,
        llamaModelPath: caps.activeLlamaModelPath,
        maxOutputTokens: 120,
        system:
          'Score whether a user wants a push notification right now for this email. Reply ONLY with JSON {"importanceBoost":number (-30 to 30),"preview":"1 concise sentence"}. Negative for marketing/newsletters/spam; positive for direct human requests, travel alerts, security codes, bills due.',
        prompt: `From: ${message.from.name} <${message.from.email}>\nSubject: ${message.subject}\nBody: ${stripQuotedTextAndSignatures(message.bodyText).slice(0, 500)}`,
      });
      const parsed = NotificationClassifySchema.safeParse(
        extractFirstJsonObject(res.text)
      );
      if (parsed.success) {
        return parsed.data;
      }
    } catch {
      // Ignore and let deterministic scorer decide
    }

    return null;
  }

  async downloadLlamaModel(
    repoFile: string,
    onProgress?: (percentage: number) => void
  ): Promise<string> {
    return nativeAIProviders.downloadLlamaModel(repoFile, onProgress);
  }

  async removeLlamaModel(repoFileOrPath: string): Promise<void> {
    return nativeAIProviders.removeLlamaModel(repoFileOrPath);
  }
}

export const aiEngine = new OnDeviceAIEngine();
