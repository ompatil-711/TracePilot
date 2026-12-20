export {
  embeddingText,
  EMBED_FRAMES,
  MAX_EMBEDDING_TEXT,
  MAX_NOTE_CHARS,
} from "./embedding-text.js";
export type { EmbeddingInput } from "./embedding-text.js";
export { AI_PROVIDERS, createProviders } from "./factory.js";
export type { AiConfig, AiProviderName, AiProviders } from "./factory.js";
export { FakeEmbeddingProvider, FakeLlmProvider } from "./fake.js";
export type { FakeResponder } from "./fake.js";
export {
  GEMINI_BASE_URL,
  GeminiEmbeddingProvider,
  GeminiLlmProvider,
  LLM_TIMEOUT_MS,
  MAX_EMBED_CHARS,
} from "./gemini.js";
export type { GeminiOptions } from "./gemini.js";
export { AiError, EMBEDDING_DIMENSIONS } from "./types.js";
export type { AiErrorKind, EmbeddingProvider, GenerateRequest, LlmProvider } from "./types.js";
export { cosineSimilarity, normalise } from "./vector.js";
export {
  buildExplainPrompt,
  CONFIDENCE_LEVELS,
  DATA_CLOSE,
  DATA_OPEN,
  evidenceRef,
  EXPLANATION_BASES,
  EXPLAIN_PROMPT_VERSION,
  EXPLAIN_SYSTEM,
  fenceData,
  MAX_EVIDENCE,
  modelAnswerSchema,
  rankEvidence,
  resolveCitations,
  stripRefs,
} from "./explain.js";
export type {
  Citation,
  Confidence,
  ExplainEvidence,
  ExplainIssueInput,
  Explanation,
  ExplanationBasis,
  ModelAnswer,
} from "./explain.js";
