import { config } from "dotenv";
import { formatStepLimitMessage, runChatAgent } from "@/agent/run-agent";
import { closeDb } from "@/db/client";
import { getCurrentUserId } from "@/lib/current-user";

config({ path: ".env.local" });

async function main() {
  const prompt = process.argv.slice(2).join(" ").trim();
  if (!prompt) {
    console.error('Usage: npm run agent:cli -- "add task buy milk tomorrow 5pm"');
    process.exit(1);
  }

  const userId = getCurrentUserId();
  let stepNumber = 0;

  console.log(`\nPrompt: ${prompt}`);
  console.log("=".repeat(60));

  try {
    const { result, maxSteps } = await runChatAgent({
      userId,
      messages: [
        {
          id: `cli-${Date.now()}`,
          role: "user",
          parts: [{ type: "text", text: prompt }],
        },
      ],
      onStepFinish: (step) => {
        stepNumber += 1;
        console.log(`\n[Step ${stepNumber}]`);

        if (step.text.trim()) {
          console.log(`Model text: ${step.text.trim()}`);
        }

        if (step.toolCalls.length === 0) {
          console.log("Tool calls: none");
          return;
        }

        for (const call of step.toolCalls) {
          const matchingResult = step.toolResults.find((r) => r.toolCallId === call.toolCallId);
          console.log(`  Tool: ${call.toolName}`);
          console.log(`  Args: ${JSON.stringify(call.input)}`);
          console.log(
            `  Result: ${JSON.stringify(matchingResult ? matchingResult.output : null)}`,
          );
        }
      },
    });

    const finalText = await result.text;
    const stoppedBy = await result.stoppedBy;
    const steps = await result.steps;
    const usage = await result.usage;

    console.log("\n" + "=".repeat(60));
    if (stoppedBy === "stop-condition") {
      const limitMsg = formatStepLimitMessage(steps, maxSteps);
      console.log(`Final Answer (step limit):\n${finalText ? `${finalText}\n\n` : ""}${limitMsg}`);
    } else {
      console.log(`Final Answer:\n${finalText}`);
    }

    console.log(
      `\nUsage: input=${usage.inputTokens ?? 0}, output=${usage.outputTokens ?? 0}, total=${usage.totalTokens ?? 0}`,
    );
  } finally {
    await closeDb();
  }
}

main().catch((err) => {
  console.error("agent:cli failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
