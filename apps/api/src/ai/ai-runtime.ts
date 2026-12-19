import { createProviders, type EmbeddingProvider, type LlmProvider } from "@tracepilot/ai";
import type { Redis } from "ioredis";
import type { DataSource } from "typeorm";
import type { Env } from "../config/env.js";
import { Switch } from "../db/entities/switch.js";
import {
  createAiQueue,
  embedScheduler,
  type AiQueue,
  type EmbedScheduler,
} from "../queue/ai-queue.js";

export type AiEnv = Pick<
  Env,
  "AI_PROVIDER" | "AI_EMBED_MODEL" | "AI_LLM_MODEL" | "GEMINI_API_KEY" | "TESTER_AI_ENABLED"
>;

export interface AiRuntime {
  embedder: EmbeddingProvider;
  llm: LlmProvider;
  queue: AiQueue;
  scheduleEmbed: EmbedScheduler;
  testerAiOn: () => Promise<boolean>;
}

export function testerAiSwitch(db: DataSource, envAllows: boolean): () => Promise<boolean> {
  return async () => {
    if (!envAllows) return false;
    const row = await db.getRepository(Switch).findOneBy({ name: "tester_ai" });
    return row?.enabled ?? true;
  };
}

export function createAiRuntime(env: AiEnv, db: DataSource, connection: Redis): AiRuntime | null {
  const providers = createProviders({
    provider: env.AI_PROVIDER,
    embedModel: env.AI_EMBED_MODEL,
    llmModel: env.AI_LLM_MODEL,
    geminiApiKey: env.GEMINI_API_KEY,
  });
  if (!providers) return null;
  const queue = createAiQueue(connection);
  return {
    ...providers,
    queue,
    scheduleEmbed: embedScheduler(queue),
    testerAiOn: testerAiSwitch(db, env.TESTER_AI_ENABLED),
  };
}
