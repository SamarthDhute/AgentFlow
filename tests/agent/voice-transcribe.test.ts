import { MockLanguageModelV4 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { transcribeAudio } from "@/agent/transcribe";
import { POST as transcribeRoute } from "@/app/api/voice/transcribe/route";
import { parseEnv, resetEnvCache } from "@/lib/env";
import { ModelUnavailableError } from "@/lib/errors";

const USAGE = {
  inputTokens: { total: 50, noCache: 50, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 20, text: 20, reasoning: undefined },
};

function makeEnv() {
  return parseEnv({
    DATABASE_URL: "postgresql://localhost:5432/test",
    AI_PROVIDER: "google",
    AI_MODEL: "gemini-3.5-flash-lite",
    GOOGLE_GENERATIVE_AI_API_KEY: "test-key",
  });
}

afterEach(() => {
  resetEnvCache();
  vi.unstubAllEnvs();
});

describe("Voice audio language auto-detection & transcription", () => {
  it("transcribes audio and auto-detects hinglish, hi-IN, and en-IN", async () => {
    const hinglishModel = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [
          {
            type: "text",
            text: '```json\n{"transcript":"kal 5 baje milk lana add kar","detectedLanguage":"hinglish"}\n```',
          },
        ],
        finishReason: { unified: "stop", raw: "stop" },
        usage: USAGE,
        warnings: [],
      }),
    });

    const hinglishResult = await transcribeAudio({
      data: new Uint8Array([1, 2, 3]),
      mediaType: "audio/webm",
      modelOverride: hinglishModel,
      envOverride: makeEnv(),
    });
    expect(hinglishResult).toEqual({
      transcript: "kal 5 baje milk lana add kar",
      detectedLanguage: "hinglish",
      speechLang: "en-IN",
    });

    const hindiModel = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [
          {
            type: "text",
            text: '{"transcript":"कल शाम को दूध लाना जोड़ दो","detectedLanguage":"hi-IN"}',
          },
        ],
        finishReason: { unified: "stop", raw: "stop" },
        usage: USAGE,
        warnings: [],
      }),
    });

    const hindiResult = await transcribeAudio({
      data: new Uint8Array([4, 5, 6]),
      mediaType: "audio/webm",
      modelOverride: hindiModel,
      envOverride: makeEnv(),
    });
    expect(hindiResult).toEqual({
      transcript: "कल शाम को दूध लाना जोड़ दो",
      detectedLanguage: "hi-IN",
      speechLang: "hi-IN",
    });
  });

  it("masks raw provider failures behind ModelUnavailableError", async () => {
    const failingModel = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("RAW_SECRET_KEY_FAILURE");
      },
    });

    await expect(
      transcribeAudio({
        data: new Uint8Array([1, 2, 3]),
        mediaType: "audio/webm",
        modelOverride: failingModel,
        envOverride: makeEnv(),
      }),
    ).rejects.toBeInstanceOf(ModelUnavailableError);
  });

  it("returns 503 when AI is unconfigured and 400 VALIDATION_ERROR on invalid uploads", async () => {
    resetEnvCache();
    vi.stubEnv("DATABASE_URL", "postgresql://localhost:5432/test");
    vi.stubEnv("AI_PROVIDER", "");
    vi.stubEnv("AI_MODEL", "");
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");

    const unconfiguredRes = await transcribeRoute(
      new Request("http://localhost:3000/api/voice/transcribe", { method: "POST" }),
    );
    expect(unconfiguredRes.status).toBe(503);

    resetEnvCache();
    vi.stubEnv("AI_PROVIDER", "google");
    vi.stubEnv("AI_MODEL", "gemini-3.5-flash-lite");
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-key");

    const formData = new FormData();
    formData.append("audio", new Blob(["hello"], { type: "text/plain" }), "bad.txt");

    const badMimeRes = await transcribeRoute(
      new Request("http://localhost:3000/api/voice/transcribe", {
        method: "POST",
        body: formData,
      }),
    );
    expect(badMimeRes.status).toBe(400);
  });
});
