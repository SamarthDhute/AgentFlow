// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { UIMessage } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { ConversationSidebar } from "@/components/chat/ConversationSidebar";
import { MessageList } from "@/components/chat/MessageList";
import { ToolCallCard, type AnyToolUIPart } from "@/components/chat/ToolCallCard";

const mockMutate = vi.fn();
const mockRegenerate = vi.fn();
const mockSendMessage = vi.fn();
const mockStop = vi.fn();
const mockClearError = vi.fn();
const mockSetMessages = vi.fn();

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
    setMessages: mockSetMessages,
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

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockChatState = { messages: [], status: "ready", error: undefined };
});

describe("Chat UI & ConversationSidebar components (FR-CHAT-002, 003, 005, 006, 008, FR-CONV-007, FR-UI-009, T9)", () => {
  it("renders ToolCallCard running, success, and error states (FR-CHAT-002)", () => {
    const runningPart = {
      type: "tool-createTask",
      toolCallId: "call-run",
      state: "input-available",
      input: { title: "Buy milk" },
    } as unknown as AnyToolUIPart;

    const successPart = {
      type: "tool-createTask",
      toolCallId: "call-ok",
      state: "output-available",
      input: { title: "Buy milk", dueDate: "2026-12-17T17:00:00+05:30" },
      output: {
        ok: true,
        data: { title: "Buy milk", dueDateFormatted: "17 Dec 2026, 5:00 PM" },
      },
    } as unknown as AnyToolUIPart;

    const errorPart = {
      type: "tool-completeTask",
      toolCallId: "call-err",
      state: "output-available",
      input: { id: "bad-id" },
      output: {
        ok: false,
        error: { code: "NOT_FOUND", message: "Task not found." },
      },
    } as unknown as AnyToolUIPart;

    render(
      <div>
        <ToolCallCard toolName="createTask" part={runningPart} />
        <ToolCallCard toolName="createTask" part={successPart} />
        <ToolCallCard toolName="completeTask" part={errorPart} />
      </div>,
    );

    expect(screen.getByText("Running")).toBeTruthy();
    expect(screen.getByText("Success")).toBeTruthy();
    expect(screen.getByText('Created "Buy milk" (Due: 17 Dec 2026, 5:00 PM)')).toBeTruthy();
    expect(screen.getByText("Error")).toBeTruthy();
    expect(screen.getByText("Task not found.")).toBeTruthy();
  });

  it("renders text safely without HTML injection and shows completed tools after stop (FR-CHAT-008, T9)", () => {
    const messages: UIMessage[] = [
      {
        id: "u1",
        role: "user",
        parts: [{ type: "text", text: "kal 5 baje milk lana add kar" }],
      },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-createTask",
            toolCallId: "call-1",
            state: "output-available",
            input: { title: "<script>alert(1)</script>" },
            output: {
              ok: true,
              data: { title: "<script>alert(1)</script>", dueDateFormatted: "17 Dec 2026, 5:00 PM" },
            },
          } as unknown as UIMessage["parts"][number],
          { type: "text", text: "Added <script>alert(1)</script>" },
        ],
      },
    ];

    const { container } = render(
      <MessageList messages={messages} isBusy={false} wasStopped={true} />,
    );

    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText("Added <script>alert(1)</script>")).toBeTruthy();
    expect(screen.getByText(/Response stopped/i)).toBeTruthy();
    expect(screen.getByTestId("tool-card-createTask").getAttribute("data-status")).toBe("success");
  });

  it("does not render an empty assistant bubble when an assistant message has no visible parts (regression)", () => {
    const messages: UIMessage[] = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "Hello" }] },
      { id: "a-empty", role: "assistant", parts: [{ type: "step-start" } as never] },
    ];

    render(<MessageList messages={messages} isBusy={false} />);
    expect(screen.queryByText("AgentFlow")).toBeNull();
  });

  it("shows AI-unavailable state and disables input when AI is not configured (FR-UI-009)", () => {
    render(<ChatPanel availabilityOverride={{ available: false }} />);

    expect(screen.getByTestId("ai-unavailable-banner")).toBeTruthy();
    expect(screen.getByText(/AI assistant is currently unavailable/i)).toBeTruthy();
    const input = screen.getByLabelText("Chat message") as HTMLInputElement;
    expect(input.disabled).toBe(true);
  });

  it("auto-refreshes tasks on successful mutating tool call and shows friendly error with Retry (FR-CHAT-003, FR-CHAT-006)", () => {
    mockChatState = {
      status: "error",
      error: new Error(
        JSON.stringify({
          error: {
            code: "MODEL_UNAVAILABLE",
            message: "AI assistant is currently unavailable. Please try again.",
          },
        }),
      ),
      messages: [
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "tool-createTask",
              toolCallId: "mut-1",
              state: "output-available",
              input: { title: "Buy milk" },
              output: { ok: true, data: { id: "t1", title: "Buy milk" } },
            } as unknown as UIMessage["parts"][number],
          ],
        },
      ],
    };

    render(
      <ChatPanel
        availabilityOverride={{
          available: true,
          provider: "google",
          modelId: "gemini-3.8-flash",
        }}
      />,
    );

    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText("AI assistant is currently unavailable. Please try again."),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(mockRegenerate).toHaveBeenCalledTimes(1);
  });

  it("supports switching, renaming, and confirmed deleting in ConversationSidebar (FR-CHAT-005, FR-CONV-007)", async () => {
    const onSelect = vi.fn();
    const onNew = vi.fn();
    const onRename = vi.fn().mockResolvedValue(undefined);
    const onDelete = vi.fn().mockResolvedValue(undefined);

    render(
      <ConversationSidebar
        conversations={[
          {
            id: "c1",
            userId: "u1",
            title: "Morning tasks",
            createdAt: "2026-12-16T08:00:00.000Z",
            updatedAt: "2026-12-16T08:05:00.000Z",
          },
        ]}
        activeId="c1"
        onSelect={onSelect}
        onNew={onNew}
        onRename={onRename}
        onDelete={onDelete}
      />,
    );

    fireEvent.click(screen.getByText("+ New Chat"));
    expect(onNew).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Morning tasks"));
    expect(onSelect).toHaveBeenCalledWith("c1");

    fireEvent.click(screen.getByRole("button", { name: 'Rename "Morning tasks"' }));
    const titleInput = screen.getByLabelText("Conversation title");
    fireEvent.change(titleInput, { target: { value: "Evening tasks" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onRename).toHaveBeenCalledWith("c1", "Evening tasks");

    const deleteTrigger = await screen.findByRole("button", { name: 'Delete "Morning tasks"' });
    fireEvent.click(deleteTrigger);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete Conversation" }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith("c1"));
  });
});
