// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { UIMessage } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { MessageInput } from "@/components/chat/MessageInput";
import {
  cleanTextForSpeech,
  detectLanguageFromText,
  resolveSpeechLanguageForReply,
} from "@/components/chat/voice";

const mockSendMessage = vi.fn();
const mockStop = vi.fn();
const mockClearError = vi.fn();
const mockRegenerate = vi.fn();
const mockMutate = vi.fn();

let mockChatState: {
  messages: UIMessage[];
  status: "ready" | "submitted" | "streaming" | "error";
  error: Error | undefined;
} = {
  messages: [],
  status: "ready",
  error: undefined,
};

vi.mock("@ai-sdk/react", () => ({
  useChat: () => ({
    messages: mockChatState.messages,
    setMessages: vi.fn(),
    sendMessage: mockSendMessage,
    status: mockChatState.status,
    stop: mockStop,
    error: mockChatState.error,
    regenerate: mockRegenerate,
    clearError: mockClearError,
  }),
}));

vi.mock("swr", async (importOriginal) => {
  const actual = await importOriginal<typeof import("swr")>();
  return {
    ...actual,
    default: () => ({ data: undefined, error: undefined, isLoading: false, mutate: vi.fn() }),
    useSWRConfig: () => ({ mutate: mockMutate }),
  };
});

class MockSpeechRecognition {
  public static instances: MockSpeechRecognition[] = [];
  public lang = "en-IN";
  public interimResults = false;
  public continuous = false;
  public maxAlternatives = 1;
  public onresult: ((event: { results: Array<{ isFinal?: boolean; length: number; 0?: { transcript: string } }> }) => void) | null = null;
  public onerror: ((event: { error: string }) => void) | null = null;
  public onend: (() => void) | null = null;
  public started = false;

  constructor() {
    MockSpeechRecognition.instances.push(this);
  }

  public start() {
    this.started = true;
  }

  public stop() {
    this.onend?.();
  }

  public abort() {
    this.onend?.();
  }
}

class MockMediaRecorder {
  public static instances: MockMediaRecorder[] = [];
  public static isTypeSupported = () => true;
  public mimeType = "audio/webm";
  public state: "inactive" | "recording" = "inactive";
  public ondataavailable: ((event: { data: Blob }) => void) | null = null;
  public onstop: (() => void) | null = null;
  public onerror: (() => void) | null = null;

  constructor() {
    MockMediaRecorder.instances.push(this);
  }

  public start() {
    this.state = "recording";
  }

  public stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3])], { type: "audio/webm" }) });
    this.onstop?.();
  }
}

function clearSpeechGlobals() {
  const win = window as unknown as Record<string, unknown>;
  delete win.SpeechRecognition;
  delete win.webkitSpeechRecognition;
  delete win.speechSynthesis;
  delete win.MediaRecorder;
  delete (globalThis as unknown as Record<string, unknown>).SpeechSynthesisUtterance;
  delete (globalThis as unknown as Record<string, unknown>).MediaRecorder;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  MockSpeechRecognition.instances = [];
  MockMediaRecorder.instances = [];
  clearSpeechGlobals();
  mockChatState = { messages: [], status: "ready", error: undefined };
});

describe("Phase 7 Voice Controls (FR-VOICE-001..004)", () => {
  it("degrades gracefully when browser speech and audio APIs are unsupported (FR-VOICE-004)", () => {
    clearSpeechGlobals();
    render(
      <MessageInput
        value=""
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        onStop={vi.fn()}
        isBusy={false}
      />,
    );

    const unsupportedBtn = screen.getByTestId("voice-button-unsupported") as HTMLButtonElement;
    expect(unsupportedBtn.disabled).toBe(true);
    expect(screen.getByTestId("voice-unsupported-note")).toBeTruthy();

    const speakCheckbox = screen.getByLabelText("Speak assistant replies") as HTMLInputElement;
    expect(speakCheckbox.disabled).toBe(true);
  });

  it("auto-detects spoken language via MediaRecorder + /api/voice/transcribe in default Auto mode", async () => {
    const win = window as unknown as Record<string, unknown>;
    win.MediaRecorder = MockMediaRecorder;
    (globalThis as unknown as Record<string, unknown>).MediaRecorder = MockMediaRecorder;
    const stopTrackMock = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: stopTrackMock }],
        }),
      },
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          transcript: "kal 5 baje milk lana add kar",
          detectedLanguage: "hinglish",
          speechLang: "en-IN",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const onChange = vi.fn();
    const onDetected = vi.fn();
    const onSubmit = vi.fn();

    render(
      <MessageInput
        value=""
        onChange={onChange}
        onSubmit={onSubmit}
        onStop={vi.fn()}
        isBusy={false}
        aiAvailable={true}
        voiceLanguage="auto"
        detectedVoiceLanguage="hinglish"
        onDetectedVoiceLanguageChange={onDetected}
        autoSendVoice={false}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId("voice-button"));
    });

    expect(MockMediaRecorder.instances).toHaveLength(1);
    expect(screen.getByTestId("voice-button").textContent).toBe("Listening...");

    await act(async () => {
      fireEvent.click(screen.getByTestId("voice-button"));
    });

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledWith("/api/voice/transcribe", expect.any(Object)));
    expect(stopTrackMock).toHaveBeenCalledTimes(1);
    expect(onDetected).toHaveBeenCalledWith("hinglish");
    expect(onChange).toHaveBeenCalledWith("kal 5 baje milk lana add kar");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByTestId("detected-voice-language").textContent).toContain("Hinglish");
  });

  it("falls back to SpeechRecognition when MediaRecorder is unavailable and supports manual en-IN / hi-IN", () => {
    const win = window as unknown as Record<string, unknown>;
    win.SpeechRecognition = MockSpeechRecognition;

    const onChange = vi.fn();
    const onSubmit = vi.fn();
    const onDetected = vi.fn();
    const onLangChange = vi.fn();

    render(
      <MessageInput
        value=""
        onChange={onChange}
        onSubmit={onSubmit}
        onStop={vi.fn()}
        isBusy={false}
        voiceLanguage="auto"
        onVoiceLanguageChange={onLangChange}
        onDetectedVoiceLanguageChange={onDetected}
        autoSendVoice={false}
      />,
    );

    fireEvent.change(screen.getByLabelText("Voice language"), { target: { value: "hi-IN" } });
    expect(onLangChange).toHaveBeenCalledWith("hi-IN");

    fireEvent.click(screen.getByTestId("voice-button"));
    const instance = MockSpeechRecognition.instances[0]!;
    expect(instance.started).toBe(true);

    act(() => {
      instance.onresult?.({
        results: [{ isFinal: true, length: 1, 0: { transcript: "kal 5 baje milk lana" } }],
      });
    });

    expect(onChange).toHaveBeenCalledWith("kal 5 baje milk lana");
    expect(onDetected).toHaveBeenCalledWith("hinglish");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("auto-submits final transcript when auto-send is enabled and handles mic errors cleanly", () => {
    const win = window as unknown as Record<string, unknown>;
    win.webkitSpeechRecognition = MockSpeechRecognition;

    const onChange = vi.fn();
    const onSubmit = vi.fn();

    render(
      <MessageInput
        value=""
        onChange={onChange}
        onSubmit={onSubmit}
        onStop={vi.fn()}
        isBusy={false}
        voiceLanguage="hi-IN"
        autoSendVoice={true}
      />,
    );

    fireEvent.click(screen.getByTestId("voice-button"));
    const instance = MockSpeechRecognition.instances[0]!;
    expect(instance.lang).toBe("hi-IN");

    act(() => {
      instance.onresult?.({
        results: [{ isFinal: true, length: 1, 0: { transcript: "add workout tomorrow" } }],
      });
      instance.onend?.();
    });

    expect(onChange).toHaveBeenCalledWith("add workout tomorrow");
    expect(onSubmit).toHaveBeenCalledWith("add workout tomorrow");

    fireEvent.click(screen.getByTestId("voice-button"));
    const second = MockSpeechRecognition.instances[1]!;
    act(() => {
      second.onerror?.({ error: "not-allowed" });
    });
    expect(screen.getByRole("alert").textContent).toContain("Microphone permission denied");
  });

  it("auto-detects reply language for Speak replies in Auto mode (FR-VOICE-003)", async () => {
    const speakMock = vi.fn();
    const cancelMock = vi.fn();
    const win = window as unknown as Record<string, unknown>;
    win.SpeechRecognition = MockSpeechRecognition;
    win.speechSynthesis = { speak: speakMock, cancel: cancelMock };
    (globalThis as unknown as Record<string, unknown>).SpeechSynthesisUtterance = class {
      public text: string;
      public lang = "";
      constructor(text: string) {
        this.text = text;
      }
    };

    expect(cleanTextForSpeech('Deleted "**milk**" [ref:11111111-1111-4111-8111-111111111111]')).toBe(
      'Deleted "milk"',
    );
    expect(detectLanguageFromText("kal 5 baje milk lana")).toBe("hinglish");
    expect(detectLanguageFromText("कल दूध लाना")).toBe("hi-IN");
    expect(resolveSpeechLanguageForReply("कल दूध लाना जोड़ दिया", "auto", "en-IN")).toBe("hi-IN");

    const { rerender } = render(
      <ChatPanel
        availabilityOverride={{
          available: true,
          provider: "google",
          modelId: "gemini-3.5-flash-lite",
        }}
      />,
    );

    fireEvent.click(screen.getByLabelText("Speak assistant replies"));

    mockChatState = {
      status: "ready",
      error: undefined,
      messages: [
        { id: "u1", role: "user", parts: [{ type: "text", text: "add milk" }] },
        {
          id: "a1",
          role: "assistant",
          parts: [{ type: "text", text: "कल 5 बजे दूध लाना जोड़ दिया गया है।" }],
        },
      ],
    };

    rerender(
      <ChatPanel
        availabilityOverride={{
          available: true,
          provider: "google",
          modelId: "gemini-3.5-flash-lite",
        }}
      />,
    );

    await waitFor(() => expect(speakMock).toHaveBeenCalledTimes(1));
    const spokenArg = speakMock.mock.calls[0]?.[0] as { text: string; lang: string };
    expect(spokenArg.text).toBe("कल 5 बजे दूध लाना जोड़ दिया गया है।");
    expect(spokenArg.lang).toBe("hi-IN");
  });
});
