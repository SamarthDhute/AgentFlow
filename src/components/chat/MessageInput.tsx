"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import {
  formatDetectedLanguageLabel,
  getSpeechRecognitionConstructor,
  isAudioRecorderSupported,
  isSpeechSynthesisSupported,
  type DetectedVoiceLanguage,
  type VoiceLanguageSetting,
} from "./voice";
import { VoiceButton, type VoiceTranscriptMeta } from "./VoiceButton";

interface MessageInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (textOverride?: string) => void;
  onStop: () => void;
  isBusy: boolean;
  disabled?: boolean;
  aiAvailable?: boolean;
  voiceLanguage?: VoiceLanguageSetting;
  onVoiceLanguageChange?: (lang: VoiceLanguageSetting) => void;
  detectedVoiceLanguage?: DetectedVoiceLanguage | null;
  onDetectedVoiceLanguageChange?: (lang: DetectedVoiceLanguage | null) => void;
  autoSendVoice?: boolean;
  onAutoSendVoiceChange?: (enabled: boolean) => void;
  speakReplies?: boolean;
  onSpeakRepliesChange?: (enabled: boolean) => void;
}

const subscribeNoop = () => () => {};

function useVoiceCapabilities(): {
  recognition: boolean | null;
  recorder: boolean | null;
  synthesis: boolean | null;
} {
  const recognition = useSyncExternalStore(
    subscribeNoop,
    () => getSpeechRecognitionConstructor() !== null,
    () => null,
  );
  const recorder = useSyncExternalStore(
    subscribeNoop,
    () => isAudioRecorderSupported(),
    () => null,
  );
  const synthesis = useSyncExternalStore(
    subscribeNoop,
    () => isSpeechSynthesisSupported(),
    () => null,
  );
  return { recognition, recorder, synthesis };
}

export function MessageInput({
  value,
  onChange,
  onSubmit,
  onStop,
  isBusy,
  disabled = false,
  aiAvailable = true,
  voiceLanguage = "auto",
  onVoiceLanguageChange,
  detectedVoiceLanguage = null,
  onDetectedVoiceLanguageChange,
  autoSendVoice = false,
  onAutoSendVoiceChange,
  speakReplies = false,
  onSpeakRepliesChange,
}: MessageInputProps) {
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const { recognition, recorder, synthesis } = useVoiceCapabilities();

  const capResolved = recognition !== null && recorder !== null;
  const anyVoiceInputSupported = recognition === true || (recorder === true && aiAvailable);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!value.trim() || isBusy || disabled) return;
    setVoiceError(null);
    onSubmit();
  }

  function handleVoiceTranscript(transcript: string, meta: VoiceTranscriptMeta) {
    setVoiceError(null);
    if (meta.detectedLanguage) {
      onDetectedVoiceLanguageChange?.(meta.detectedLanguage);
    }
    onChange(transcript);
    if (meta.isFinal && autoSendVoice && transcript.trim() && !isBusy && !disabled) {
      onSubmit(transcript.trim());
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-2 border-t border-slate-200 bg-white p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5">
            <span>Voice:</span>
            <select
              aria-label="Voice language"
              value={voiceLanguage}
              onChange={(e) => onVoiceLanguageChange?.(e.target.value as VoiceLanguageSetting)}
              className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-800 focus:border-slate-900 focus:outline-none"
            >
              <option value="auto">Auto</option>
              <option value="en-IN">en-IN</option>
              <option value="hi-IN">hi-IN</option>
            </select>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-1 select-none">
            <input
              type="checkbox"
              aria-label="Auto-send voice transcript"
              checked={autoSendVoice}
              onChange={(e) => onAutoSendVoiceChange?.(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            <span>Auto-send</span>
          </label>

          <label
            className={`inline-flex items-center gap-1 select-none ${
              synthesis === false ? "cursor-not-allowed opacity-50" : "cursor-pointer"
            }`}
            title={
              synthesis === false
                ? "Speech synthesis is unavailable in this browser"
                : "Read assistant replies aloud"
            }
          >
            <input
              type="checkbox"
              aria-label="Speak assistant replies"
              checked={speakReplies}
              disabled={synthesis === false}
              onChange={(e) => onSpeakRepliesChange?.(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            <span>Speak replies</span>
          </label>
        </div>

        <div className="flex items-center gap-2">
          {detectedVoiceLanguage ? (
            <span
              data-testid="detected-voice-language"
              className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700"
            >
              Detected: {formatDetectedLanguageLabel(detectedVoiceLanguage)}
            </span>
          ) : null}

          {capResolved && !anyVoiceInputSupported ? (
            <span data-testid="voice-unsupported-note" className="text-[11px] text-amber-700">
              Voice input unsupported in this browser
            </span>
          ) : null}
        </div>
      </div>

      {voiceError ? (
        <p role="alert" className="text-xs text-rose-700">
          {voiceError}
        </p>
      ) : null}

      <div className="flex gap-2">
        <label htmlFor="agent-chat-input" className="sr-only">
          Chat message
        </label>
        <input
          id="agent-chat-input"
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={isBusy || disabled}
          placeholder={
            disabled ? "AI assistant is unavailable" : "Type or speak in English or Hinglish..."
          }
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 disabled:bg-slate-100 disabled:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
        />
        <VoiceButton
          language={voiceLanguage}
          aiAvailable={aiAvailable}
          disabled={isBusy || disabled}
          onTranscript={handleVoiceTranscript}
          onError={setVoiceError}
        />
        {isBusy ? (
          <Button variant="secondary" onClick={onStop}>
            Stop
          </Button>
        ) : (
          <Button type="submit" disabled={disabled || !value.trim()}>
            Send
          </Button>
        )}
      </div>
    </form>
  );
}
