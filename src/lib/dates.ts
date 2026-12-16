import { getEnv } from "./env";
import { ValidationError } from "./errors";

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const NAIVE_DATETIME_REGEX = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const TZ_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(?:Z|[+-]\d{2}:\d{2})$/;

export function getAppTimezone(): string {
  try {
    return getEnv().APP_TIMEZONE;
  } catch {
    return "Asia/Kolkata";
  }
}

function assertValidCalendarDate(year: number, month: number, day: number): void {
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new ValidationError("Invalid calendar date.");
  }
}

function assertValidTime(hour: number, minute: number, second: number): void {
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    throw new ValidationError("Invalid time value.");
  }
}

function getTimeZoneOffsetMs(utcDate: Date, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(utcDate);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = part.value;
    }
  }

  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  );

  return asUtc - utcDate.getTime();
}

export function zonedDateTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms = 0,
  timeZone = getAppTimezone(),
): Date {
  assertValidCalendarDate(year, month, day);
  assertValidTime(hour, minute, second);

  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const firstOffset = getTimeZoneOffsetMs(new Date(utcGuess), timeZone);
  const candidate = new Date(utcGuess - firstOffset);
  const secondOffset = getTimeZoneOffsetMs(candidate, timeZone);

  if (secondOffset !== firstOffset) {
    return new Date(utcGuess - secondOffset);
  }
  return candidate;
}

/**
 * Parses an ISO 8601 date (`YYYY-MM-DD`) or date-time string into a UTC Date.
 * Date-only inputs default to 11:59 PM in APP_TIMEZONE (FR-TASK-012).
 */
export function parseDueDateInput(input: string, timeZone = getAppTimezone()): Date {
  const trimmed = input.trim();

  const dateOnlyMatch = DATE_ONLY_REGEX.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    return zonedDateTimeToUtc(year, month, day, 23, 59, 0, 0, timeZone);
  }

  const naiveMatch = NAIVE_DATETIME_REGEX.exec(trimmed);
  if (naiveMatch) {
    const year = Number(naiveMatch[1]);
    const month = Number(naiveMatch[2]);
    const day = Number(naiveMatch[3]);
    const hour = Number(naiveMatch[4]);
    const minute = Number(naiveMatch[5]);
    const second = Number(naiveMatch[6] ?? "0");
    const ms = Number((naiveMatch[7] ?? "0").padEnd(3, "0"));
    return zonedDateTimeToUtc(year, month, day, hour, minute, second, ms, timeZone);
  }

  const tzMatch = TZ_DATETIME_REGEX.exec(trimmed);
  if (tzMatch) {
    const year = Number(tzMatch[1]);
    const month = Number(tzMatch[2]);
    const day = Number(tzMatch[3]);
    const hour = Number(tzMatch[4]);
    const minute = Number(tzMatch[5]);
    const second = Number(tzMatch[6] ?? "0");
    assertValidCalendarDate(year, month, day);
    assertValidTime(hour, minute, second);
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }

  throw new ValidationError("dueDate must be a valid ISO 8601 date or date-time string.");
}

export function formatTime12Hour(date: Date, timeZone = getAppTimezone()): string {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);

  return formatted.replace(/\s?(am|pm)$/i, (match) => match.toUpperCase());
}

export function formatDateTime12Hour(date: Date, timeZone = getAppTimezone()): string {
  const datePart = new Intl.DateTimeFormat("en-IN", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);

  return `${datePart}, ${formatTime12Hour(date, timeZone)}`;
}

/**
 * A pending task is overdue when its due date-time is earlier than the current time (FR-TASK-013).
 */
export function isTaskOverdue(
  dueDate: Date | null,
  completed: boolean,
  now: Date = new Date(),
): boolean {
  if (completed || dueDate === null) {
    return false;
  }
  return dueDate.getTime() < now.getTime();
}
