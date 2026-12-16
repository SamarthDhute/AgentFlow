import type { UIMessage } from "ai";
import { z } from "zod";

const uiMessagePartSchema = z
  .object({
    type: z.string().min(1),
  })
  .passthrough();

const uiMessageSchema = z
  .object({
    id: z.string().min(1).optional(),
    role: z.enum(["user", "assistant", "system"]),
    parts: z.array(uiMessagePartSchema).min(1),
  })
  .passthrough();

export const chatRequestSchema = z.object({
  messages: z
    .array(uiMessageSchema)
    .min(1, "At least one message is required.") as unknown as z.ZodType<UIMessage[]>,
  conversationId: z.string().uuid("conversationId must be a valid UUID.").optional(),
});

export type ChatRequestBody = z.infer<typeof chatRequestSchema>;

