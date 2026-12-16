import { TasksPanel } from "@/components/tasks/TasksPanel";

export default function HomePage() {
  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl px-3 py-5 sm:px-6 sm:py-8">
      <TasksPanel />
    </main>
  );
}
