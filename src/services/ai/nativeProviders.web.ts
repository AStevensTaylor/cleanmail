import { AICapabilities, AIProviderKind } from '@/types/mail';
import {
  NativeAIProviderBridge,
  NativeTextGenResult,
} from './nativeProviders.types';

export const nativeAIProviders: NativeAIProviderBridge = {
  async probeCapabilities(
    preferredProvider: AIProviderKind | 'auto'
  ): Promise<AICapabilities> {
    return {
      activeProvider: 'heuristic',
      preferredProvider,
      appleAvailable: false,
      appleReason: 'Available on iOS 26+ dev builds via Apple Foundation Models',
      androidAvailable: false,
      androidReason: 'Available on Android 8+ dev builds via Gemini Nano (ML Kit GenAI)',
      llamaAvailable: false,
      llamaDownloadedModels: [],
      llamaReason: 'GGUF local inference runs on iOS/Android native builds via llama.rn',
      platform: 'web',
    };
  },

  async generateWithNativeProvider(): Promise<NativeTextGenResult> {
    throw new Error('Native LLM providers are not supported on web');
  },

  async downloadLlamaModel(): Promise<string> {
    throw new Error('GGUF model downloads require an iOS or Android native build.');
  },

  async removeLlamaModel(): Promise<void> {
    // No-op on web
  },

  async getDownloadedLlamaModels(): Promise<
    Array<{ modelId: string; path: string }>
  > {
    return [];
  },

  async unloadLlama(): Promise<void> {
    // No-op on web
  },
};
