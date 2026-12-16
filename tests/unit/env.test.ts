import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";

describe("env validation", () => {
  it("applies default timezone, log level, and agent limits", () => {
    const parsed = parseEnv({});
    expect(parsed.APP_TIMEZONE).toBe("Asia/Kolkata");
    expect(parsed.LOG_LEVEL).toBe("info");
    expect(parsed.MAX_AGENT_STEPS).toBe(8);
    expect(parsed.MAX_HISTORY_MESSAGES).toBe(30);
    expect(parsed.MAX_OUTPUT_TOKENS).toBe(1024);
  });

  it("rejects invalid IANA timezones", () => {
    expect(() => parseEnv({ APP_TIMEZONE: "Mars/Olympus_Mons" })).toThrow();
  });

  it("treats empty optional strings as undefined", () => {
    const parsed = parseEnv({ DATABASE_URL: "  ", AI_PROVIDER: "" });
    expect(parsed.DATABASE_URL).toBeUndefined();
    expect(parsed.AI_PROVIDER).toBeUndefined();
  });
});
