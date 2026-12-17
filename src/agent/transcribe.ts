import { generateText, type LanguageModel } from "ai";
import { z } from "zod";
import { createAgentModel } from "@/agent/model";
import { getEnv, type AppEnv } from "@/lib/env";
import { ModelUnavailableError } from "@/lib/errors";
import { logger } from "@/lib/logger";

const TRANSCRIPTION_TIMEOUT_MS = 30_000;

export const detectedSpokenLanguageSchema = z.enum(["en-IN", "hi-IN", "hinglish"]);
export type DetectedSpokenLanguage = z.infer<typeof detectedSpokenLanguageSchema>;

const transcriptionPayloadSchema = z.object({
  transcript: z.string().trim(),
  detectedLanguage: detectedSpokenLanguageSchema,
});

export interface TranscribeAudioOptions {
  data: Uint8Array;
  mediaType: string;
  requestId?: string;
  modelOverride?: LanguageModel;
  envOverride?: AppEnv;
  timeoutMs?: number;
}

export interface VoiceTranscriptionResult {
  transcript: string;
  detectedLanguage: DetectedSpokenLanguage;
  speechLang: "en-IN" | "hi-IN";
}

function parseJsonResponse(rawText: string): z.infer<typeof transcriptionPayloadSchema> {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const parsed = JSON.parse(cleaned) as unknown;
  return transcriptionPayloadSchema.parse(parsed);
}

export async function transcribeAudio(
  options: TranscribeAudioOptions,
): Promise<VoiceTranscriptionResult> {
  const env = options.envOverride ?? getEnv();
  const model = options.modelOverride ?? createAgentModel(env);

  try {
    const result = await generateText({
      model,
      maxOutputTokens: 256,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(options.timeoutMs ?? TRANSCRIPTION_TIMEOUT_MS),
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: [
                "Listen carefully to this voice command for a personal TODO app and auto-detect the speaker's language.",
                "Choose detectedLanguage from:",
                '- "en-IN": spoken in English',
                '- "hinglish": mixed Hindi and English (Indian colloquial task phrasing like "kal 5 baje milk lana add kar")',
                '- "hi-IN": spoken predominantly in Hindi',
                "Rules:",
                "- Transcribe accurately. Use Roman script for English and Hinglish; use Devanagari or natural Hindi phrasing for hi-IN.",
                "- If there is no intelligible speech, return an empty transcript string.",
                '- Respond ONLY with valid JSON: {"transcript":"...","detectedLanguage":"en-IN"|"hi-IN"|"hinglish"}',
              ].join("\n"),
            },
            {
              type: "file",
              data: options.data,
              mediaType: options.mediaType,
            },
          ],
        },
      ],
    });

    const payload = parseJsonResponse(result.text);
    const speechLang: "en-IN" | "hi-IN" =
      payload.detectedLanguage === "hi-IN" ? "hi-IN" : "en-IN";

    logger.info("Voice audio transcribed", {
      requestId: options.requestId,
      detectedLanguage: payload.detectedLanguage,
      hasTranscript: payload.transcript.length > 0,
      inputTokens: result.usage?.inputTokens,
      outputTokens: result.usage?.outputTokens,
    });

    return {
      transcript: payload.transcript,
      detectedLanguage: payload.detectedLanguage,
      speechLang,
    };
  } catch (error) {
    logger.error("Voice audio transcription failed", {
      requestId: options.requestId,
      error,
    });
    throw new ModelUnavailableError(
      "Could not transcribe audio automatically. Try typing or switching to manual browser mic.",
    );
  }
}
