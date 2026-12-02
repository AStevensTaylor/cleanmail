import { z } from 'zod';
import {
  AICapabilities,
  AIProviderKind,
  EmailMessage,
  EmailThread,
  FilterAction,
  FilterCriteria,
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
import {
  buildNLFilterPrompts,
  buildNLSearchPrompts,
  matchUserLabel,
  NaturalLanguageContext,
  NaturalLanguageFilterResult,
  NaturalLanguageSearchResult,
  NLFilterAiSchema,
  NLSearchAiSchema,
  parseNaturalLanguageFilterLocally,
  parseNaturalLanguageSearchLocally,
} from './naturalLanguageSearch';
import { parseGmailQuery } from '@/services/search/gmailQueryParser';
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

  async parseNaturalLanguageSearch(
    rawText: string,
    context: NaturalLanguageContext,
    options?: {
      preferredProvider: AIProviderKind | 'auto';
      activeLlamaModelPath?: string;
    }
  ): Promise<NaturalLanguageSearchResult> {
    const fallback = parseNaturalLanguageSearchLocally(rawText, context);
    if (!rawText.trim() || !options) {
      return fallback;
    }

    const caps = await this.getCapabilities(
      options.preferredProvider,
      options.activeLlamaModelPath
    );
    if (caps.activeProvider === 'heuristic') {
      return fallback;
    }

    try {
      const { system, prompt } = buildNLSearchPrompts(rawText, context);
      const res = await nativeAIProviders.generateWithNativeProvider({
        provider: caps.activeProvider,
        llamaModelPath: caps.activeLlamaModelPath,
        maxOutputTokens: 180,
        system,
        prompt,
      });

      const parsed = NLSearchAiSchema.safeParse(extractFirstJsonObject(res.text));
      if (parsed.success) {
        const cleanedQuery = parsed.data.gmailQuery.trim();
        const gmailParsed = parseGmailQuery(cleanedQuery);
        if (cleanedQuery && gmailParsed.raw.length > 0) {
          return {
            originalText: rawText.trim(),
            gmailQuery: cleanedQuery,
            explanation:
              parsed.data.explanation?.trim() ||
              fallback.explanation ||
              cleanedQuery,
            provider: res.provider,
            usedAI: true,
          };
        }
      }
    } catch {
      // Fall back cleanly to deterministic NL search parser
    }

    return fallback;
  }

  async parseNaturalLanguageFilter(
    rawText: string,
    context: NaturalLanguageContext,
    options?: {
      preferredProvider: AIProviderKind | 'auto';
      activeLlamaModelPath?: string;
    }
  ): Promise<NaturalLanguageFilterResult> {
    const fallback = parseNaturalLanguageFilterLocally(rawText, context);
    if (!rawText.trim() || !options) {
      return fallback;
    }

    const caps = await this.getCapabilities(
      options.preferredProvider,
      options.activeLlamaModelPath
    );
    if (caps.activeProvider === 'heuristic') {
      return fallback;
    }

    try {
      const { system, prompt } = buildNLFilterPrompts(rawText, context);
      const res = await nativeAIProviders.generateWithNativeProvider({
        provider: caps.activeProvider,
        llamaModelPath: caps.activeLlamaModelPath,
        maxOutputTokens: 260,
        system,
        prompt,
      });

      const parsed = NLFilterAiSchema.safeParse(extractFirstJsonObject(res.text));
      if (parsed.success) {
        const c = parsed.data.criteria;
        const criteria: FilterCriteria = {
          ...(c.from?.trim() ? { from: c.from.trim() } : {}),
          ...(c.to?.trim() ? { to: c.to.trim() } : {}),
          ...(c.subject?.trim() ? { subject: c.subject.trim() } : {}),
          ...(c.query?.trim() ? { query: c.query.trim() } : {}),
          ...(c.negatedQuery?.trim()
            ? { negatedQuery: c.negatedQuery.trim() }
            : {}),
          ...(c.hasAttachment ? { hasAttachment: true } : {}),
        };

        const hasCriterion = Object.keys(criteria).length > 0;
        if (hasCriterion) {
          const a = parsed.data.action;
          const action: FilterAction = {
            ...(a.skipInbox ? { skipInbox: true } : {}),
            ...(a.markAsRead ? { markAsRead: true } : {}),
            ...(a.star ? { star: true } : {}),
            ...(a.markImportant ? { markImportant: true } : {}),
            ...(a.neverSpam ? { neverSpam: true } : {}),
            ...(a.deleteIt ? { deleteIt: true } : {}),
            ...(a.category ? { category: a.category } : {}),
            ...(a.notifyOverride ? { notifyOverride: a.notifyOverride } : {}),
          };

          let suggestedNewLabelName: string | undefined;
          if (a.labelName?.trim()) {
            const matched = matchUserLabel(a.labelName, context.labels);
            if (matched) {
              action.addLabelIds = [matched.id];
            } else {
              suggestedNewLabelName = a.labelName.trim();
            }
          }

          return {
            originalText: rawText.trim(),
            name: parsed.data.name?.trim() || fallback.name,
            criteria,
            action,
            explanation:
              parsed.data.explanation?.trim() || fallback.explanation,
            provider: res.provider,
            ...(suggestedNewLabelName ? { suggestedNewLabelName } : {}),
          };
        }
      }
    } catch {
      // Fall back cleanly to deterministic NL filter builder
    }

    return fallback;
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
