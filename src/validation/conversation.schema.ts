import { z } from "zod";

export const conversationIdSchema = z.string().uuid("conversationId must be a valid UUID.");

export const createConversationSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Title cannot be empty.")
    .max(200, "Title must be at most 200 characters.")
    .optional(),
});

export type CreateConversationInput = z.infer<typeof createConversationSchema>;

export const renameConversationSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Title is required.")
    .max(200, "Title must be at most 200 characters."),
});

export type RenameConversationInput = z.infer<typeof renameConversationSchema>;
