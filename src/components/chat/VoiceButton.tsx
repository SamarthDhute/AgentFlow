"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import {
  detectLanguageFromText,
  formatSpeechError,
  getPreferredAudioMimeType,
  getSpeechRecognitionConstructor,
  isAudioRecorderSupported,
  uploadAudioForTranscription,
  type DetectedVoiceLanguage,
  type SpeechRecognitionLike,
  type VoiceLanguageSetting,
} from "./voice";

export interface VoiceTranscriptMeta {
  isFinal: boolean;
  detectedLanguage?: DetectedVoiceLanguage;
}

interface VoiceButtonProps {
  language: VoiceLanguageSetting;
  aiAvailable?: boolean;
  disabled?: boolean;
  onTranscript: (transcript: string, meta: VoiceTranscriptMeta) => void;
  onError?: (message: string | null) => void;
}

const subscribeNoop = () => () => {};
const MAX_RECORDING_MS = 30_000;

function useVoiceInputSupport(): {
  speechRecognition: boolean | null;
  audioRecorder: boolean | null;
} {
  const speechRecognition = useSyncExternalStore(
    subscribeNoop,
    () => getSpeechRecognitionConstructor() !== null,
    () => null,
  );
  const audioRecorder = useSyncExternalStore(
    subscribeNoop,
    () => isAudioRecorderSupported(),
    () => null,
  );
  return { speechRecognition, audioRecorder };
}

export function VoiceButton({
  language,
  aiAvailable = true,
  disabled = false,
  onTranscript,
  onError,
}: VoiceButtonProps) {
  const { speechRecognition, audioRecorder } = useVoiceInputSupport();
  const [phase, setPhase] = useState<"idle" | "listening" | "transcribing">("idle");

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const lastTranscriptRef = useRef("");
  const emittedFinalRef = useRef(false);

  const shouldUseAudioAutoDetect =
    language === "auto" && audioRecorder === true && aiAvailable;
  const hasAnyVoiceCapability =
    speechRecognition === true || (audioRecorder === true && aiAvailable);

  function cleanupMediaStream() {
    if (recordTimerRef.current !== null) {
      window.clearTimeout(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    recorderRef.current = null;
  }

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      cleanupMediaStream();
    };
  }, []);

  function handleStopListening() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
      return;
    }
    recognitionRef.current?.stop();
    setPhase("idle");
  }

  async function startAudioAutoDetectRecording() {
    onError?.(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      audioChunksRef.current = [];

      const mimeType = getPreferredAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const resolvedMime = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(audioChunksRef.current, { type: resolvedMime });
        cleanupMediaStream();

        if (blob.size === 0) {
          setPhase("idle");
          onError?.("No speech detected. Try speaking again.");
          return;
        }

        setPhase("transcribing");
        try {
          const result = await uploadAudioForTranscription(blob);
          if (!result.transcript) {
            onError?.("No speech detected. Try speaking again.");
          } else {
            onTranscript(result.transcript, {
              isFinal: true,
              detectedLanguage: result.detectedLanguage,
            });
          }
        } catch (err) {
          onError?.(
            err instanceof Error
              ? err.message
              : "Could not transcribe voice input. Try typing instead.",
          );
        } finally {
          setPhase("idle");
        }
      };

      recorder.onerror = () => {
        cleanupMediaStream();
        setPhase("idle");
        onError?.("Microphone recording failed. Please try again.");
      };

      recorderRef.current = recorder;
      setPhase("listening");
      recorder.start();

      recordTimerRef.current = window.setTimeout(() => {
        if (recorderRef.current && recorderRef.current.state !== "inactive") {
          recorderRef.current.stop();
        }
      }, MAX_RECORDING_MS);
    } catch {
      cleanupMediaStream();
      setPhase("idle");
      onError?.("Microphone permission denied. Please allow mic access in browser settings.");
    }
  }

  function startBrowserSpeechRecognition() {
    const Ctor = getSpeechRecognitionConstructor();
    if (!Ctor) {
      onError?.("Voice input is not supported in this browser. Try Chrome or Edge.");
      return;
    }

    onError?.(null);
    lastTranscriptRef.current = "";
    emittedFinalRef.current = false;

    const recognition = new Ctor();
    const effectiveLang = language === "auto" ? "en-IN" : language;
    recognition.lang = effectiveLang;
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const parts: string[] = [];
      let hasFinal = false;

      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const alt = result?.[0];
        if (alt?.transcript) {
          parts.push(alt.transcript);
        }
        if (result?.isFinal) {
          hasFinal = true;
        }
      }

      const transcript = parts.join(" ").trim();
      if (!transcript) return;

      lastTranscriptRef.current = transcript;
      if (hasFinal) {
        emittedFinalRef.current = true;
      }
      onTranscript(transcript, {
        isFinal: hasFinal,
        detectedLanguage:
          language === "auto" ? detectLanguageFromText(transcript) : effectiveLang,
      });
    };

    recognition.onerror = (event) => {
      const msg = formatSpeechError(event.error);
      if (msg) {
        onError?.(msg);
      }
      setPhase("idle");
      recognitionRef.current = null;
    };

    recognition.onend = () => {
      setPhase("idle");
      recognitionRef.current = null;
      if (!emittedFinalRef.current && lastTranscriptRef.current) {
        emittedFinalRef.current = true;
        const transcript = lastTranscriptRef.current;
        onTranscript(transcript, {
          isFinal: true,
          detectedLanguage:
            language === "auto" ? detectLanguageFromText(transcript) : effectiveLang,
        });
      }
    };

    recognitionRef.current = recognition;
    setPhase("listening");
    try {
      recognition.start();
    } catch {
      setPhase("idle");
      recognitionRef.current = null;
      onError?.("Could not start voice input. Please try again.");
    }
  }

  function handleStartClick() {
    if (shouldUseAudioAutoDetect) {
      void startAudioAutoDetectRecording();
      return;
    }
    startBrowserSpeechRecognition();
  }

  const isCapUnknown = speechRecognition === null || audioRecorder === null;
  if (!isCapUnknown && !hasAnyVoiceCapability) {
    return (
      <Button
        size="md"
        variant="secondary"
        disabled
        aria-label="Voice input unsupported"
        title="Voice input is not supported in this browser. Use Chrome or Edge, or type your message."
        data-testid="voice-button-unsupported"
      >
        Mic Off
      </Button>
    );
  }

  const label =
    phase === "transcribing" ? "Detecting..." : phase === "listening" ? "Listening..." : "Mic";

  return (
    <Button
      size="md"
      variant={phase === "listening" ? "danger" : "secondary"}
      disabled={disabled || isCapUnknown || phase === "transcribing"}
      onClick={phase === "listening" ? handleStopListening : handleStartClick}
      aria-label={
        phase === "transcribing"
          ? "Detecting spoken language"
          : phase === "listening"
            ? "Stop voice input"
            : "Start voice input"
      }
      aria-pressed={phase === "listening"}
      title={
        phase === "listening"
          ? "Recording... click to stop"
          : language === "auto"
            ? "Speak in English, Hindi, or Hinglish (auto-detected)"
            : `Speak (${language})`
      }
      data-testid="voice-button"
    >
      {label}
    </Button>
  );
}
