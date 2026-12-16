import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import { getEnv, type AppEnv } from "@/lib/env";
import { ModelUnavailableError } from "@/lib/errors";
import { logger } from "@/lib/logger";

export interface ResolvedModelConfig {
  provider: "google" | "anthropic" | "openai";
  modelId: string;
  apiKey: string;
}

export function resolveModelConfig(env: AppEnv = getEnv()): ResolvedModelConfig {
  const provider = env.AI_PROVIDER;
  const modelId = env.AI_MODEL;

  if (!provider || !modelId) {
    logger.warn("AI model configuration is incomplete", {
      hasProvider: Boolean(provider),
      hasModel: Boolean(modelId),
    });
    throw new ModelUnavailableError();
  }

  if (provider === "google") {
    const apiKey = env.GOOGLE_GENERATIVE_AI_API_KEY ?? env.GEMINI_API_KEY;
    if (!apiKey) {
      logger.warn("Missing API key for Google Gemini provider");
      throw new ModelUnavailableError();
    }
    return { provider, modelId, apiKey };
  }

  logger.warn("Configured AI provider is not installed in this build", { provider });
  throw new ModelUnavailableError();
}

export interface AiAvailability {
  available: boolean;
  provider?: "google" | "anthropic" | "openai";
  modelId?: string;
}

export function getAiAvailability(env: AppEnv = getEnv()): AiAvailability {
  try {
    const config = resolveModelConfig(env);
    return {
      available: true,
      provider: config.provider,
      modelId: config.modelId,
    };
  } catch {
    return { available: false };
  }
}

export function createAgentModel(env: AppEnv = getEnv()): LanguageModel {
  const config = resolveModelConfig(env);

  if (config.provider === "google") {
    const google = createGoogleGenerativeAI({ apiKey: config.apiKey });
    return google(config.modelId);
  }

  throw new ModelUnavailableError();
}

