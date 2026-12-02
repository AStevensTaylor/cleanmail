import { Platform } from 'react-native';
import type { LanguageModel } from 'ai';
import { AICapabilities, AIProviderKind } from '@/types/mail';
import {
  NativeAIProviderBridge,
  NativeTextGenResult,
} from './nativeProviders.types';

let cachedLlamaModel: { path: string; instance: unknown } | null = null;

function safeRequire<T>(loader: () => T): T | null {
  try {
    return loader();
  } catch {
    return null;
  }
}

async function getAppleModule() {
  if (Platform.OS !== 'ios') return null;
  return safeRequire(() => require('@react-native-ai/apple'));
}

async function getAndroidModule() {
  if (Platform.OS !== 'android') return null;
  return safeRequire(() => require('@react-native-ai/android'));
}

async function getLlamaModule() {
  if (Platform.OS === 'web') return null;
  return safeRequire(() => require('@react-native-ai/llama'));
}

async function getAISdkGenerateText(): Promise<
  ((opts: {
    model: LanguageModel;
    system?: string;
    prompt: string;
    maxOutputTokens?: number;
  }) => Promise<{ text: string }>) | null
> {
  const aiMod = safeRequire(() => require('ai'));
  return aiMod?.generateText ?? null;
}

export const nativeAIProviders: NativeAIProviderBridge = {
  async probeCapabilities(
    preferredProvider: AIProviderKind | 'auto',
    activeLlamaModelPath?: string
  ): Promise<AICapabilities> {
    let appleAvailable = false;
    let appleReason: string | undefined =
      Platform.OS === 'ios'
        ? 'Apple Intelligence module not linked (requires dev build on iOS 26+)'
        : 'iOS only';
    let androidAvailable = false;
    let androidReason: string | undefined =
      Platform.OS === 'android'
        ? 'ML Kit GenAI module not linked (requires dev build on Android 8+)'
        : 'Android only';
    let llamaAvailable = false;
    let llamaReason: string | undefined =
      'llama.rn native binary not linked (requires dev build)';
    let llamaDownloadedModels: string[] = [];

    if (Platform.OS === 'ios') {
      const appleMod = await getAppleModule();
      if (appleMod?.apple?.getModelInfo) {
        try {
          const info = await appleMod.apple.getModelInfo();
          appleAvailable = info?.availability === 'available';
          appleReason = appleAvailable
            ? 'Apple Foundation Models ready on device'
            : `Apple Intelligence status: ${info?.availability ?? 'unavailable'}`;
        } catch (err) {
          appleReason =
            err instanceof Error ? err.message : 'Apple Intelligence unavailable';
        }
      }
    }

    if (Platform.OS === 'android') {
      const androidMod = await getAndroidModule();
      if (androidMod?.android?.getModelInfo) {
        try {
          const info = await androidMod.android.getModelInfo();
          androidAvailable =
            info?.availability === 'available' ||
            info?.availability === 'downloadable';
          androidReason =
            info?.availability === 'available'
              ? `Gemini Nano ready (${info.baseModelName ?? 'AICore'})`
              : info?.availability === 'downloadable'
                ? 'Gemini Nano downloadable via AICore'
                : `Gemini Nano status: ${info?.availability ?? 'unavailable'}`;
        } catch (err) {
          androidReason =
            err instanceof Error ? err.message : 'Gemini Nano unavailable';
        }
      }
    }

    const llamaMod = await getLlamaModule();
    if (llamaMod?.getDownloadedModels) {
      try {
        const models = await llamaMod.getDownloadedModels();
        llamaAvailable = true;
        llamaDownloadedModels = (models || []).map(
          (m: { path: string; model_id: string }) => m.path || m.model_id
        );
        llamaReason =
          llamaDownloadedModels.length > 0
            ? `${llamaDownloadedModels.length} GGUF model(s) ready on device`
            : 'llama.rn ready — download a compact GGUF model to enable';
      } catch (err) {
        llamaReason =
          err instanceof Error ? err.message : 'llama.rn unavailable in Expo Go';
      }
    }

    const resolvedLlamaPath =
      activeLlamaModelPath && llamaDownloadedModels.includes(activeLlamaModelPath)
        ? activeLlamaModelPath
        : llamaDownloadedModels[0];

    let activeProvider: AIProviderKind = 'heuristic';

    if (preferredProvider === 'apple' && appleAvailable) {
      activeProvider = 'apple';
    } else if (preferredProvider === 'android' && androidAvailable) {
      activeProvider = 'android';
    } else if (preferredProvider === 'llama' && llamaAvailable && resolvedLlamaPath) {
      activeProvider = 'llama';
    } else if (preferredProvider === 'auto') {
      if (appleAvailable) activeProvider = 'apple';
      else if (androidAvailable) activeProvider = 'android';
      else if (llamaAvailable && resolvedLlamaPath) activeProvider = 'llama';
      else activeProvider = 'heuristic';
    }

    return {
      activeProvider,
      preferredProvider,
      appleAvailable,
      appleReason,
      androidAvailable,
      androidReason,
      llamaAvailable,
      llamaDownloadedModels,
      activeLlamaModelPath: resolvedLlamaPath,
      llamaReason,
      platform: Platform.OS,
    };
  },

  async generateWithNativeProvider({
    provider,
    system,
    prompt,
    maxOutputTokens = 320,
    llamaModelPath,
  }): Promise<NativeTextGenResult> {
    const generateText = await getAISdkGenerateText();
    if (!generateText) {
      throw new Error('Vercel AI SDK unavailable');
    }

    if (provider === 'apple') {
      const appleMod = await getAppleModule();
      if (!appleMod?.apple) {
        throw new Error('Apple Foundation Models unavailable');
      }
      const model = appleMod.apple();
      if (typeof model.prepare === 'function') {
        await model.prepare();
      }
      const res = await generateText({
        model: model as unknown as LanguageModel,
        system,
        prompt,
        maxOutputTokens,
      });
      return { text: res.text, provider: 'apple' };
    }

    if (provider === 'android') {
      const androidMod = await getAndroidModule();
      if (!androidMod?.android) {
        throw new Error('Android Gemini Nano unavailable');
      }
      const model = androidMod.android();
      if (typeof model.prepare === 'function') {
        await model.prepare();
      }
      const res = await generateText({
        model: model as unknown as LanguageModel,
        system,
        prompt,
        maxOutputTokens,
      });
      return { text: res.text, provider: 'android' };
    }

    if (provider === 'llama') {
      const llamaMod = await getLlamaModule();
      if (!llamaMod?.llama || !llamaModelPath) {
        throw new Error('No downloaded llama.rn GGUF model available');
      }
      let model =
        cachedLlamaModel?.path === llamaModelPath
          ? (cachedLlamaModel.instance as { prepare?: () => Promise<unknown> })
          : null;
      if (!model) {
        if (cachedLlamaModel?.instance && typeof (cachedLlamaModel.instance as { unload?: () => Promise<void> }).unload === 'function') {
          await (cachedLlamaModel.instance as { unload: () => Promise<void> }).unload();
        }
        model = llamaMod.llama.languageModel(llamaModelPath, {
          contextParams: { n_ctx: 2048, n_gpu_layers: 99 },
        });
        cachedLlamaModel = { path: llamaModelPath, instance: model };
      }
      if (model && typeof model.prepare === 'function') {
        await model.prepare();
      }
      const res = await generateText({
        model: model as unknown as LanguageModel,
        system,
        prompt,
        maxOutputTokens,
      });
      return { text: res.text, provider: 'llama' };
    }

    throw new Error(`Unsupported native provider: ${provider}`);
  },

  async downloadLlamaModel(
    repoFile: string,
    onProgress?: (percentage: number) => void
  ): Promise<string> {
    const llamaMod = await getLlamaModule();
    if (!llamaMod?.downloadModel) {
      throw new Error(
        'llama.rn native module is not available in this runtime. Build with Expo Dev Client (`npx expo run:ios` or `run:android`) to download GGUF models.'
      );
    }
    return llamaMod.downloadModel(repoFile, (p: { percentage: number }) => {
      onProgress?.(p.percentage);
    });
  },

  async removeLlamaModel(repoFileOrPath: string): Promise<void> {
    const llamaMod = await getLlamaModule();
    if (!llamaMod?.removeModel) return;
    if (
      cachedLlamaModel &&
      cachedLlamaModel.path === repoFileOrPath &&
      typeof (cachedLlamaModel.instance as { unload?: () => Promise<void> }).unload === 'function'
    ) {
      await (cachedLlamaModel.instance as { unload: () => Promise<void> }).unload();
      cachedLlamaModel = null;
    }
    await llamaMod.removeModel(repoFileOrPath);
  },

  async getDownloadedLlamaModels(): Promise<
    Array<{ modelId: string; path: string }>
  > {
    const llamaMod = await getLlamaModule();
    if (!llamaMod?.getDownloadedModels) return [];
    const list = await llamaMod.getDownloadedModels();
    return (list || []).map((item: { model_id: string; path: string }) => ({
      modelId: item.model_id,
      path: item.path,
    }));
  },

  async unloadLlama(): Promise<void> {
    if (
      cachedLlamaModel?.instance &&
      typeof (cachedLlamaModel.instance as { unload?: () => Promise<void> }).unload === 'function'
    ) {
      await (cachedLlamaModel.instance as { unload: () => Promise<void> }).unload();
      cachedLlamaModel = null;
    }
  },
};
