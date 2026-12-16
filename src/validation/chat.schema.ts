import type { UIMessage } from "ai";
import { z } from "zod";
import { conversationIdSchema } from "./conversation.schema";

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

export const chatRequestSchema = z
  .object({
    conversationId: conversationIdSchema.optional(),
    message: uiMessageSchema.optional() as unknown as z.ZodType<UIMessage | undefined>,
    messages: z.array(uiMessageSchema).min(1).optional() as unknown as z.ZodType<
      UIMessage[] | undefined
    >,
  })
  .refine((data) => Boolean(data.message) || Boolean(data.messages && data.messages.length > 0), {
    message: "Either 'message' or 'messages' must be provided.",
  });

export type ChatRequestBody = z.infer<typeof chatRequestSchema>;
