"use client";

import { useState } from "react";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { TasksPanel } from "@/components/tasks/TasksPanel";

type MobileTab = "tasks" | "chat";

export function SplitWorkspace() {
  const [activeTab, setActiveTab] = useState<MobileTab>("tasks");

  return (
    <div className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-6 sm:py-6">
      <div
        role="tablist"
        aria-label="Workspace panels"
        className="mb-4 grid grid-cols-2 rounded-xl border border-slate-200 bg-white p-1 shadow-2xs lg:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "tasks"}
          onClick={() => setActiveTab("tasks")}
          className={`rounded-lg py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
            activeTab === "tasks"
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Tasks
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "chat"}
          onClick={() => setActiveTab("chat")}
          className={`rounded-lg py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
            activeTab === "chat"
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          AI Chat
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <section
          aria-label="Tasks panel"
          className={`lg:col-span-7 lg:block ${activeTab === "tasks" ? "block" : "hidden"}`}
        >
          <TasksPanel />
        </section>

        <aside
          aria-label="Chat panel"
          className={`lg:sticky lg:top-6 lg:col-span-5 lg:block ${
            activeTab === "chat" ? "block" : "hidden"
          }`}
        >
          <ChatPanel />
        </aside>
      </div>
    </div>
  );
}
