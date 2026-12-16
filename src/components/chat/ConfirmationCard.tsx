"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import {
  cancelPendingActionRequest,
  confirmPendingActionRequest,
} from "./conversation-api";

export type ConfirmationCardStatus = "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED";

interface ConfirmationCardProps {
  confirmationId: string;
  title: string;
  summary?: string;
  expiresAt?: string;
  resolvedOutcome?: Exclude<ConfirmationCardStatus, "PENDING">;
  onResolved?: (outcome: Exclude<ConfirmationCardStatus, "PENDING">) => void;
}

const STATUS_BADGE: Record<ConfirmationCardStatus, { label: string; classes: string }> = {
  PENDING: {
    label: "Awaiting confirmation",
    classes: "border-amber-200 bg-amber-50 text-amber-800",
  },
  CONFIRMED: {
    label: "Confirmed · Deleted",
    classes: "border-rose-200 bg-rose-50 text-rose-800",
  },
  CANCELLED: {
    label: "Cancelled · Kept",
    classes: "border-slate-200 bg-slate-100 text-slate-700",
  },
  EXPIRED: {
    label: "Expired",
    classes: "border-slate-200 bg-slate-100 text-slate-600",
  },
};

function inferStatusFromConflictMessage(message: string): ConfirmationCardStatus | null {
  const lower = message.toLowerCase();
  if (lower.includes("expired")) return "EXPIRED";
  if (lower.includes("cancelled")) return "CANCELLED";
  if (lower.includes("already been used")) return "CONFIRMED";
  return null;
}

export function ConfirmationCard({
  confirmationId,
  title,
  summary,
  expiresAt,
  resolvedOutcome,
  onResolved,
}: ConfirmationCardProps) {
  const [localStatus, setLocalStatus] = useState<ConfirmationCardStatus>(
    resolvedOutcome ?? "PENDING",
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const effectiveStatus: ConfirmationCardStatus = resolvedOutcome ?? localStatus;

  // Check client clock only after mount to avoid hydration mismatches
  useEffect(() => {
    if (resolvedOutcome || !expiresAt) return;
    const expiryTime = Date.parse(expiresAt);
    if (Number.isNaN(expiryTime)) return;

    const remaining = Math.max(0, expiryTime - Date.now());
    const timer = window.setTimeout(() => {
      setLocalStatus((prev) => (prev === "PENDING" ? "EXPIRED" : prev));
    }, remaining);

    return () => {
      window.clearTimeout(timer);
    };
  }, [expiresAt, resolvedOutcome]);

  async function handleConfirm() {
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await confirmPendingActionRequest(confirmationId);
      setLocalStatus("CONFIRMED");
      onResolved?.("CONFIRMED");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not confirm deletion.";
      const inferred = inferStatusFromConflictMessage(msg);
      if (inferred && inferred !== "PENDING") {
        setLocalStatus(inferred);
        if (inferred === "EXPIRED" || inferred === "CANCELLED" || inferred === "CONFIRMED") {
          onResolved?.(inferred);
        }
      }
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCancel() {
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await cancelPendingActionRequest(confirmationId);
      setLocalStatus("CANCELLED");
      onResolved?.("CANCELLED");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not cancel deletion.";
      const inferred = inferStatusFromConflictMessage(msg);
      if (inferred && inferred !== "PENDING") {
        setLocalStatus(inferred);
        onResolved?.(inferred);
      }
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  const badge = STATUS_BADGE[effectiveStatus];

  return (
    <div
      data-testid={`confirmation-card-${confirmationId}`}
      className="mt-2 rounded-lg border border-amber-200 bg-white p-3 text-xs text-slate-800 shadow-2xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-slate-900">Confirm Task Deletion</span>
        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.classes}`}>
          {badge.label}
        </span>
      </div>

      <p className="mt-1.5 text-slate-700">
        {summary ?? `Delete "${title}"? This action cannot be undone once confirmed.`}
      </p>

      {errorMessage ? (
        <p role="alert" className="mt-1.5 text-rose-700">
          {errorMessage}
        </p>
      ) : null}

      {effectiveStatus === "PENDING" ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="danger"
            disabled={isSubmitting}
            onClick={() => void handleConfirm()}
          >
            {isSubmitting ? "Working..." : "Confirm"}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={isSubmitting}
            onClick={() => void handleCancel()}
          >
            Cancel
          </Button>
        </div>
      ) : null}
    </div>
  );
}
