import type {
  ProviderAvailability,
  ProviderId,
  ValidationCheck,
} from "./provider-contract.ts";

export type ValidationStatus = "valid" | "invalid" | "limited";

export type Operation = "validate" | "models" | "chat" | "benchmark";

// A chat sends one provider call per user message, up to this many messages.
export const MAX_CHAT_MESSAGES = 20;

// A benchmark runs one prompt against up to this many provider pairs.
export const MAX_BENCHMARK_PAIRS = 4;

export function normalizeOperation(value: unknown): Operation {
  if (value === undefined) return "validate";
  if (typeof value === "string") {
    const operation = value as Operation;
    if (
      operation === "validate" || operation === "models" ||
      operation === "chat" || operation === "benchmark"
    ) {
      return operation;
    }
  }
  throw new Error(`Unknown operation: ${typeof value === "string" ? value : "unknown"}`);
}

export type ApiErrorCode =
  | "AUTHENTICATION_REQUIRED"
  | "INVALID_REQUEST"
  | "INVALID_PROVIDER"
  | "UNSUPPORTED_CHECK"
  | "PROVIDER_PLANNED"
  | "VALIDATION_UNAVAILABLE"
  | "ENDPOINT_REJECTED"
  | "DNS_RESOLUTION_FAILED"
  | "ENDPOINT_REDIRECT"
  | "ENDPOINT_TIMEOUT"
  | "PROVIDER_TIMEOUT"
  | "NETWORK_ERROR"
  | "PROVIDER_UNAVAILABLE"
  | "RATE_LIMITED"
  | "INVALID_API_KEY"
  | "INVALID_TOKEN"
  | "ACCESS_FORBIDDEN"
  | "PROVIDER_REJECTED"
  | "INTERNAL_ERROR"
  | "CHAT_UNSUPPORTED"
  | "MODEL_LIST_UNAVAILABLE"
  | "INVALID_MODEL"
  | "PROMPT_TOO_LARGE"
  | "TOO_MANY_PAIRS";

export type StructuredApiError = {
  code: ApiErrorCode;
  message: string;
  retryable: boolean;
};

export type RateLimitInfo = {
  remaining?: number;
  resetAt?: string;
};

export type TestApiKeyRequest = {
  operation?: Operation;
  provider: ProviderId;
  apiKey: string;
  checks?: ValidationCheck[];
  customEndpoint?: string;
  customAuthHeader?: string;
  method?: string;
  requestBody?: string;
};

export type TestApiKeyResponse = {
  provider: ProviderId;
  capability: ProviderAvailability;
  checks: ValidationCheck[];
  status: ValidationStatus;
  docsUrl?: string;
  scopes?: string[];
  rateLimit?: RateLimitInfo;
  latencyMs?: number;
  healthScore?: number;
  error?: string;
  errorDetails?: StructuredApiError;
  statusCode?: number;
  headers?: Record<string, string>;
  body?: string;
};

export type TestApiKeyErrorResponse = {
  status: ValidationStatus;
  error: string;
  errorDetails: StructuredApiError;
  provider?: ProviderId;
  capability?: ProviderAvailability;
  checks?: ValidationCheck[];
};

export type ValidationResult = {
  status: ValidationStatus;
  scopes?: string[];
  rateLimit?: RateLimitInfo;
  error?: StructuredApiError;
};

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type TokenUsage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

export type ModelListRequest = {
  operation: "models";
  provider: ProviderId;
  apiKey: string;
};

export type ModelListResponse = {
  operation: "models";
  provider: ProviderId;
  models: string[];
  rateLimit?: RateLimitInfo;
};

export type ChatRequest = {
  operation: "chat";
  provider: ProviderId;
  apiKey: string;
  model: string;
  messages: ChatMessage[];
};

export type ChatResponse = {
  operation: "chat";
  provider: ProviderId;
  model: string;
  text: string;
  latencyMs: number;
  usage: TokenUsage;
};

export type BenchmarkPair = {
  provider: ProviderId;
  model: string;
  key: string;
  keyPreview: string;
};

export type BenchmarkRequest = {
  operation: "benchmark";
  pairs: BenchmarkPair[];
  prompt: string;
};

export type BenchmarkPairResult = {
  provider: ProviderId;
  model: string;
  keyPreview: string;
  status: ValidationStatus;
  usage: TokenUsage;
  latencyMs: number;
};

export type BenchmarkResponse = {
  operation: "benchmark";
  results: BenchmarkPairResult[];
  successRate: number;
};

export function calculateHealthScore(
  result: Pick<ValidationResult, "status" | "scopes" | "rateLimit">,
  latencyMs: number,
): number {
  if (result.status === "invalid") return 0;

  let score = result.status === "valid" ? 50 : 25;

  if (result.scopes && result.scopes.length > 0) score += 15;
  else if (result.status === "valid") score += 10;

  if (result.rateLimit?.remaining !== undefined) {
    if (result.rateLimit.remaining > 100) score += 20;
    else if (result.rateLimit.remaining > 10) score += 10;
    else score += 5;
  } else if (result.status === "valid") {
    score += 15;
  }

  if (latencyMs < 500) score += 15;
  else if (latencyMs < 1000) score += 10;
  else if (latencyMs < 3000) score += 5;

  return Math.min(100, score);
}
