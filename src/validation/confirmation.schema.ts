import { z } from "zod";

export const confirmationIdSchema = z.string().uuid("confirmationId must be a valid UUID.");

export type ConfirmationActionType = "DELETE_TASK";
export type ConfirmationStatus = "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED";
