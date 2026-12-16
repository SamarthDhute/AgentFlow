import { describe, expect, it } from "vitest";
import { runChatAgent } from "@/agent/run-agent";
import { V1_DEFAULT_USER_ID } from "@/lib/current-user";

describe("Live LLM smoke test (manual only)", () => {
  it("streams a real response from the configured provider", async () => {
    const { result } = await runChatAgent({
      userId: V1_DEFAULT_USER_ID,
      messages: [
        {
          id: "live-1",
          role: "user",
          parts: [{ type: "text", text: "Reply with exactly: AgentFlow live check OK" }],
        },
      ],
    });

    let text = "";
    for await (const chunk of result.textStream) {
      text += chunk;
    }

    expect(text.trim().length).toBeGreaterThan(0);
  }, 30_000);
});
