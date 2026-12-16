import { simulateReadableStream, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgentModel, resolveModelConfig } from "@/agent/model";
import { buildSystemPrompt } from "@/agent/prompts";
import {
  createAgentUIMessageResponse,
  FRIENDLY_AI_ERROR_MESSAGE,
  FRIENDLY_TIMEOUT_ERROR_MESSAGE,
  runChatAgent,
  trimChatHistory,
} from "@/agent/run-agent";
import { GET as chatGetRoute, POST as chatPostRoute } from "@/app/api/chat/route";
import { V1_DEFAULT_USER_ID } from "@/lib/current-user";
import { parseEnv, resetEnvCache } from "@/lib/env";
import { ModelUnavailableError } from "@/lib/errors";

function makeUserMessage(id: string, text: string): UIMessage {
  return {
    id,
    role: "user",
    parts: [{ type: "text", text }],
  };
}

describe("Phase 2 Agent & Streaming Chat (FR-AGENT-001, 008, 011, 012, 013)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  it("resolves provider and model from env vars and throws ModelUnavailableError when missing (FR-AGENT-008, FR-AGENT-013)", () => {
    const validEnv = parseEnv({
      AI_PROVIDER: "google",
      AI_MODEL: "gemini-3.8-flash",
      GEMINI_API_KEY: "test-key-not-real",
    });
    expect(resolveModelConfig(validEnv)).toEqual({
      provider: "google",
      modelId: "gemini-3.8-flash",
      apiKey: "test-key-not-real",
    });
    expect(createAgentModel(validEnv)).toBeDefined();

    const missingKeyEnv = parseEnv({
      AI_PROVIDER: "google",
      AI_MODEL: "gemini-3.8-flash",
    });
    expect(() => resolveModelConfig(missingKeyEnv)).toThrow(ModelUnavailableError);

    const missingProviderEnv = parseEnv({});
    expect(() => resolveModelConfig(missingProviderEnv)).toThrow(ModelUnavailableError);
  });

  it("includes current date, 12-hour time, ISO date, and timezone in system prompt (FR-AGENT-006, FR-AGENT-014)", () => {
    const prompt = buildSystemPrompt({
      now: new Date("2026-12-18T11:30:00.000Z"), // 5:00 PM IST
      timezone: "Asia/Kolkata",
    });
    expect(prompt).toContain("Asia/Kolkata");
    expect(prompt).toContain("5:00 PM");
    expect(prompt).toContain("18 Dec 2026");
    expect(prompt).toContain("2026-12-18");
    expect(prompt).toContain("12-hour");
  });

  it("streams text from MockLanguageModelV4 and enforces MAX_OUTPUT_TOKENS & MAX_HISTORY_MESSAGES (FR-AGENT-001, FR-AGENT-012)", async () => {
    const mockModel = new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: "text-start", id: "t-1" },
            { type: "text-delta", id: "t-1", delta: "Namaste! " },
            { type: "text-delta", id: "t-1", delta: "Kaise madad karoon?" },
            { type: "text-end", id: "t-1" },
            {
              type: "finish",
              finishReason: { unified: "stop", raw: undefined },
              logprobs: undefined,
              usage: {
                inputTokens: {
                  total: 12,
                  noCache: 12,
                  cacheRead: undefined,
                  cacheWrite: undefined,
                },
                outputTokens: {
                  total: 8,
                  text: 8,
                  reasoning: undefined,
                },
              },
            },
          ],
        }),
      }),
    });

    const env = parseEnv({
      MAX_HISTORY_MESSAGES: "2",
      MAX_OUTPUT_TOKENS: "256",
    });

    const messages = [
      makeUserMessage("m1", "First old message"),
      makeUserMessage("m2", "Second message"),
      makeUserMessage("m3", "Third message"),
    ];

    expect(trimChatHistory(messages, 2).map((m) => m.id)).toEqual(["m2", "m3"]);

    const { result } = await runChatAgent({
      userId: V1_DEFAULT_USER_ID,
      messages,
      modelOverride: mockModel,
      envOverride: env,
    });

    let fullText = "";
    for await (const chunk of result.textStream) {
      fullText += chunk;
    }

    expect(fullText).toBe("Namaste! Kaise madad karoon?");
    expect(mockModel.doStreamCalls).toHaveLength(1);
    expect(mockModel.doStreamCalls[0]?.maxOutputTokens).toBe(256);
    const promptMessages = mockModel.doStreamCalls[0]?.prompt ?? [];
    const userTurns = promptMessages.filter((m) => m.role === "user");
    expect(userTurns).toHaveLength(2);
  });

  it("returns 503 MODEL_UNAVAILABLE on POST /api/chat when AI is unconfigured (FR-AGENT-013)", async () => {
    vi.stubEnv("AI_PROVIDER", "");
    vi.stubEnv("AI_MODEL", "");
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    resetEnvCache();

    const response = await chatPostRoute(
      new Request("http://localhost:3000/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [makeUserMessage("u1", "Hello")],
        }),
      }),
    );

    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error.code).toBe("MODEL_UNAVAILABLE");
    expect(body.error.message).toContain("unavailable");

    const statusResponse = await chatGetRoute(new Request("http://localhost:3000/api/chat"));
    expect(statusResponse.status).toBe(200);
    expect(await statusResponse.json()).toEqual({ available: false });
  });

  it("returns available: true on GET /api/chat without leaking API key (FR-UI-009)", async () => {
    vi.stubEnv("AI_PROVIDER", "google");
    vi.stubEnv("AI_MODEL", "gemini-3.8-flash");
    vi.stubEnv("GEMINI_API_KEY", "super-secret-gemini-key");
    resetEnvCache();

    const response = await chatGetRoute(new Request("http://localhost:3000/api/chat"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      available: true,
      provider: "google",
      modelId: "gemini-3.8-flash",
    });
    expect(JSON.stringify(body)).not.toContain("super-secret-gemini-key");
  });

  it("masks internal provider error details in stream errors (FR-AGENT-011)", async () => {
    const failingModel = new MockLanguageModelV4({
      doStream: async () => {
        throw new Error("RAW_PROVIDER_SECRET_ERROR_BODY_401");
      },
    });

    const { result, maxSteps } = await runChatAgent({
      userId: V1_DEFAULT_USER_ID,
      messages: [makeUserMessage("u1", "Hello")],
      modelOverride: failingModel,
      maxRetries: 0,
      envOverride: parseEnv({}),
    });

    const streamResponse = createAgentUIMessageResponse(result, maxSteps, "req-err-1");

    const bodyText = await streamResponse.text();
    expect(bodyText).toContain(FRIENDLY_AI_ERROR_MESSAGE);
    expect(bodyText).not.toContain("RAW_PROVIDER_SECRET_ERROR_BODY_401");
  });

  it("emits a friendly timeout error chunk when the server timeout fires (regression)", async () => {
    const slowModel = new MockLanguageModelV4({
      doStream: async ({ abortSignal }) =>
        new Promise((_, reject) => {
          abortSignal?.addEventListener("abort", () => {
            reject(new DOMException("Timed out", "TimeoutError"));
          });
        }),
    });

    const { result, maxSteps, timeoutSignal } = await runChatAgent({
      userId: V1_DEFAULT_USER_ID,
      messages: [makeUserMessage("u-timeout", "Hello")],
      modelOverride: slowModel,
      maxRetries: 0,
      timeoutMs: 25,
      envOverride: parseEnv({}),
    });

    const streamResponse = createAgentUIMessageResponse(result, maxSteps, "req-timeout", {
      timeoutSignal,
    });
    const bodyText = await streamResponse.text();
    expect(bodyText).toContain(FRIENDLY_TIMEOUT_ERROR_MESSAGE);
  });
});
