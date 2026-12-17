import { NextResponse } from "next/server";
import { resolveModelConfig } from "@/agent/model";
import { transcribeAudio } from "@/agent/transcribe";
import { ValidationError } from "@/lib/errors";
import { handleRoute } from "@/lib/http";

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const ALLOWED_AUDIO_MIME_PREFIXES = ["audio/", "video/webm"];

function normalizeAudioMimeType(rawType: string): string {
  const base = rawType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!base) return "audio/webm";
  if (base === "video/webm") return "audio/webm";
  return base;
}

export const POST = handleRoute(async (request, ctx) => {
  // Fail fast with 503 if AI provider/key is unconfigured
  resolveModelConfig();

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    throw new ValidationError("Request body must be multipart/form-data containing an audio file.");
  }

  const audioEntry = formData.get("audio");
  if (!(audioEntry instanceof Blob) || audioEntry.size === 0) {
    throw new ValidationError("Audio recording is required and cannot be empty.");
  }

  if (audioEntry.size > MAX_AUDIO_BYTES) {
    throw new ValidationError("Audio recording must be 5 MB or smaller.");
  }

  const normalizedType = normalizeAudioMimeType(audioEntry.type || "audio/webm");
  const isSupportedMime = ALLOWED_AUDIO_MIME_PREFIXES.some((prefix) =>
    normalizedType.startsWith(prefix),
  );
  if (!isSupportedMime) {
    throw new ValidationError(`Unsupported audio media type: ${normalizedType}`);
  }

  const bytes = new Uint8Array(await audioEntry.arrayBuffer());
  const transcription = await transcribeAudio({
    data: bytes,
    mediaType: normalizedType,
    requestId: ctx.requestId,
  });

  return NextResponse.json(transcription, { status: 200 });
});
