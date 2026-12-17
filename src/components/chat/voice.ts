export type VoiceLanguageSetting = "auto" | "en-IN" | "hi-IN";
export type SpeechSynthesisLanguage = "en-IN" | "hi-IN";
export type DetectedVoiceLanguage = "en-IN" | "hi-IN" | "hinglish";

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

export interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike | undefined;
  };
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface WindowWithSpeech extends Window {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
}

const DEVANAGARI_REGEX = /[\u0900-\u097F]/;
const HINGLISH_HINT_REGEX =
  /\b(kal|aaj|parso|baje|subah|shaam|raat|kar|karo|karna|kr|krna|lana|lena|jana|dena|hai|hain|mera|meri|mere|mujhe|tum|aap|hata|nikal|dikhao|batao|kaam|wala|wali|nahi|urgent)\b/i;

export function getSpeechRecognitionConstructor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") {
    return null;
  }
  const win = window as WindowWithSpeech;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isAudioRecorderSupported(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return (
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

export function getPreferredAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "";
  }
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
}

export function isSpeechSynthesisSupported(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return (
    typeof window.speechSynthesis !== "undefined" &&
    typeof SpeechSynthesisUtterance !== "undefined"
  );
}

export function detectLanguageFromText(text: string): DetectedVoiceLanguage {
  if (DEVANAGARI_REGEX.test(text)) {
    return "hi-IN";
  }
  if (HINGLISH_HINT_REGEX.test(text)) {
    return "hinglish";
  }
  return "en-IN";
}

export function resolveSpeechLanguageForReply(
  replyText: string,
  setting: VoiceLanguageSetting,
  lastDetected?: DetectedVoiceLanguage | null,
): SpeechSynthesisLanguage {
  if (setting === "hi-IN") return "hi-IN";
  if (setting === "en-IN") return "en-IN";

  if (DEVANAGARI_REGEX.test(replyText)) {
    return "hi-IN";
  }
  if (lastDetected === "hi-IN") {
    return "hi-IN";
  }
  return "en-IN";
}

export function formatDetectedLanguageLabel(lang: DetectedVoiceLanguage): string {
  if (lang === "hi-IN") return "Hindi (hi-IN)";
  if (lang === "hinglish") return "Hinglish";
  return "English (en-IN)";
}

export function cleanTextForSpeech(rawText: string): string {
  return rawText
    .replace(/\s*\[ref:[0-9a-f-]+\]/gi, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function speakAssistantReply(rawText: string, lang: SpeechSynthesisLanguage): boolean {
  if (!isSpeechSynthesisSupported()) {
    return false;
  }
  const cleaned = cleanTextForSpeech(rawText);
  if (!cleaned) {
    return false;
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(cleaned);
  utterance.lang = lang;
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeaking(): void {
  if (typeof window !== "undefined" && typeof window.speechSynthesis !== "undefined") {
    window.speechSynthesis.cancel();
  }
}

export interface TranscribeResponseBody {
  transcript: string;
  detectedLanguage: DetectedVoiceLanguage;
  speechLang: SpeechSynthesisLanguage;
}

export async function uploadAudioForTranscription(
  audioBlob: Blob,
): Promise<TranscribeResponseBody> {
  const formData = new FormData();
  const extension = audioBlob.type.includes("mp4")
    ? "mp4"
    : audioBlob.type.includes("ogg")
      ? "ogg"
      : "webm";
  formData.append("audio", audioBlob, `recording.${extension}`);

  const response = await fetch("/api/voice/transcribe", {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    let message = "Could not transcribe voice input.";
    try {
      const errBody = (await response.json()) as { error?: { message?: string } };
      if (errBody.error?.message) {
        message = errBody.error.message;
      }
    } catch {
      // Ignore parse failures
    }
    throw new Error(message);
  }

  return (await response.json()) as TranscribeResponseBody;
}

export function formatSpeechError(errorCode: string): string {
  switch (errorCode) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission denied. Please allow mic access in browser settings.";
    case "no-speech":
      return "No speech detected. Try speaking again.";
    case "audio-capture":
      return "No microphone found on this device.";
    case "network":
      return "Speech recognition network error. Please try again.";
    case "aborted":
      return "";
    default:
      return "Could not capture voice input. You can type your message instead.";
  }
}
