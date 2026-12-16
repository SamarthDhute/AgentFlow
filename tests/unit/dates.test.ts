import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/errors";
import {
  formatDateTime12Hour,
  formatTime12Hour,
  isTaskOverdue,
  parseDueDateInput,
} from "@/lib/dates";

describe("dates helpers (FR-TASK-012, FR-TASK-013, FR-UI-010)", () => {
  it("stores date-only dueDate as 11:59 PM in APP_TIMEZONE converted to UTC (FR-TASK-012)", () => {
    const parsed = parseDueDateInput("2026-12-18", "Asia/Kolkata");
    // 23:59 Asia/Kolkata (UTC+05:30) == 18:29 UTC
    expect(parsed.toISOString()).toBe("2026-12-18T18:29:00.000Z");
    expect(formatTime12Hour(parsed, "Asia/Kolkata")).toBe("11:59 PM");
  });

  it("preserves explicit ISO 8601 date-time with offset", () => {
    const parsed = parseDueDateInput("2026-12-18T17:00:00+05:30", "Asia/Kolkata");
    expect(parsed.toISOString()).toBe("2026-12-18T11:30:00.000Z");
    expect(formatTime12Hour(parsed, "Asia/Kolkata")).toBe("5:00 PM");
  });

  it("interprets naive date-time in APP_TIMEZONE", () => {
    const parsed = parseDueDateInput("2026-12-18T09:15", "Asia/Kolkata");
    expect(parsed.toISOString()).toBe("2026-12-18T03:45:00.000Z");
    expect(formatDateTime12Hour(parsed, "Asia/Kolkata")).toContain("9:15 AM");
  });

  it("rejects invalid calendar dates like Feb 30", () => {
    expect(() => parseDueDateInput("2026-02-30", "Asia/Kolkata")).toThrow(ValidationError);
  });

  it("marks task overdue only when pending and dueDate is earlier than now (FR-TASK-013)", () => {
    const due = parseDueDateInput("2026-12-18", "Asia/Kolkata"); // 11:59 PM IST
    const duringDay = parseDueDateInput("2026-12-18T14:00:00+05:30", "Asia/Kolkata");
    const nextDay = parseDueDateInput("2026-12-19T00:01:00+05:30", "Asia/Kolkata");

    expect(isTaskOverdue(due, false, duringDay)).toBe(false);
    expect(isTaskOverdue(due, false, nextDay)).toBe(true);
    expect(isTaskOverdue(due, true, nextDay)).toBe(false);
    expect(isTaskOverdue(null, false, nextDay)).toBe(false);
  });
});
