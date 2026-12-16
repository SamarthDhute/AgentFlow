import { z } from "zod";

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().min(1).optional(),
);

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: optionalNonEmptyString,
  DATABASE_URL_MIGRATE: optionalNonEmptyString,
  DATABASE_URL_TEST: optionalNonEmptyString,
  APP_TIMEZONE: z
    .string()
    .default("Asia/Kolkata")
    .refine(isValidTimeZone, { message: "Invalid IANA timezone in APP_TIMEZONE" }),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  AI_PROVIDER: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.enum(["google", "anthropic", "openai"]).optional(),
  ),
  AI_MODEL: optionalNonEmptyString,
  GOOGLE_GENERATIVE_AI_API_KEY: optionalNonEmptyString,
  GEMINI_API_KEY: optionalNonEmptyString,
  ANTHROPIC_API_KEY: optionalNonEmptyString,
  OPENAI_API_KEY: optionalNonEmptyString,
  MAX_AGENT_STEPS: z.coerce.number().int().positive().max(50).default(8),
  MAX_HISTORY_MESSAGES: z.coerce.number().int().positive().max(200).default(30),
  MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().max(16384).default(1024),
});

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  return envSchema.parse(raw);
}

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}

export function requireEnvVar(
  name: "DATABASE_URL" | "DATABASE_URL_MIGRATE" | "DATABASE_URL_TEST",
): string {
  const value = getEnv()[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}
