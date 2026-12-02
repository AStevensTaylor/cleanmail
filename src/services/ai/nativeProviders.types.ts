import { AICapabilities, AIProviderKind, LlamaCatalogModel } from '@/types/mail';

export const LLAMA_MODEL_CATALOG: LlamaCatalogModel[] = [
  {
    id: 'qwen3.5-0.8b',
    name: 'Qwen 3.5 0.8B (Q4_K_M)',
    repoFile: 'bartowski/Qwen_Qwen3.5-0.8B-GGUF/Qwen_Qwen3.5-0.8B-Q4_K_M.gguf',
    sizeLabel: '~560 MB',
    ramRecommendation: '4 GB+ RAM',
    description: 'Ultra-fast compact GGUF model for quick summaries, smart replies, and Magic Cue extraction.',
  },
  {
    id: 'llama-3.2-1b',
    name: 'Llama 3.2 1B Instruct (Q4_K_M)',
    repoFile: 'bartowski/Llama-3.2-1B-Instruct-GGUF/Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    sizeLabel: '~808 MB',
    ramRecommendation: '4 GB+ RAM',
    description: 'Balanced 1B instruction model great for email summarization and tone rewrites.',
  },
  {
    id: 'qwen3.5-2b',
    name: 'Qwen 3.5 2B (Q4_K_M)',
    repoFile: 'bartowski/Qwen_Qwen3.5-2B-GGUF/Qwen_Qwen3.5-2B-Q4_K_M.gguf',
    sizeLabel: '~1.45 GB',
    ramRecommendation: '6 GB+ RAM',
    description: 'Higher reasoning quality for dense multi-message threads and subtle notification triage.',
  },
];

export interface NativeTextGenResult {
  text: string;
  provider: AIProviderKind;
}

export interface NativeAIProviderBridge {
  probeCapabilities(
    preferredProvider: AIProviderKind | 'auto',
    activeLlamaModelPath?: string
  ): Promise<AICapabilities>;
  generateWithNativeProvider(options: {
    provider: Exclude<AIProviderKind, 'heuristic'>;
    system: string;
    prompt: string;
    maxOutputTokens?: number;
    llamaModelPath?: string;
  }): Promise<NativeTextGenResult>;
  downloadLlamaModel(
    repoFile: string,
    onProgress?: (percentage: number) => void
  ): Promise<string>;
  removeLlamaModel(repoFileOrPath: string): Promise<void>;
  getDownloadedLlamaModels(): Promise<Array<{ modelId: string; path: string }>>;
  unloadLlama(): Promise<void>;
}
