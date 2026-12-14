// SPDX-License-Identifier: EUPL-1.2
import type {
  EvaluationRequest,
  TriageProvider,
  TriageResult,
} from "@ariada-org/semantic-triage"

import { estimateTokens } from "./quantise.js"

/** Injectable clock so tests can run throttling and waits deterministically. */
export interface SchedulerClock {
  now(): number
  sleep(ms: number): Promise<void>
}

export const realSchedulerClock: SchedulerClock = {
  now: () => Date.now(),
  sleep: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms)
    }),
}

export interface SchedulerPricing {
  inputUsdPerMillionTokens: number
  outputUsdPerMillionTokens: number
}

export interface SchedulerOptions {
  /** Requests-per-minute ceiling (token bucket, capacity = one minute). */
  requestsPerMinute?: number
  /** Tokens-per-minute ceiling (token bucket, capacity = one minute). */
  tokensPerMinute?: number
  /** Retries after a rate-limited/overloaded answer. Default 3. */
  maxRetries?: number
  /** First backoff when no Retry-After hint arrives. Default 1000 ms. */
  retryBaseMs?: number
  /** Backoff ceiling. Default 60000 ms. */
  retryMaxMs?: number
  /** When set, counters carry a running USD cost. */
  pricing?: SchedulerPricing
  clock?: SchedulerClock
  /** Default: chars/4 of the serialized request. */
  estimateRequestTokens?: (request: EvaluationRequest) => number
  /** Called with a counters snapshot after every completed attempt. */
  onCounters?: (counters: SchedulerCounters) => void
}

export interface SchedulerCounters {
  /** Actual calls into the inner provider, retries included. */
  requestsSent: number
  retries: number
  /** Sleeps performed (throttling waits plus Retry-After backoffs). */
  waits: number
  waitedMs: number
  /** Estimated input tokens across every attempt (retries re-counted). */
  estimatedInputTokens: number
  /** Input tokens as reported by the provider in `usage`, when sent. */
  reportedInputTokens: number
  reportedOutputTokens: number
  /**
   * Running cost in USD. Uses provider-reported usage when present;
   * otherwise the per-attempt estimate (output then counts as 0).
   * Zero without pricing.
   */
  costUsd: number
  rateLimitedResponses: number
  /** Requests that exhausted retries and returned the failure. */
  exhaustedRetries: number
}

export interface ScheduledProvider extends TriageProvider {
  readonly inner: TriageProvider
  counters(): SchedulerCounters
}

const RETRYABLE = new Set(["rate-limited", "overloaded"])

class TokenBucket {
  private tokens: number
  private lastRefillMs: number

  constructor(
    private readonly capacity: number,
    private readonly refillPerMs: number,
    nowMs: number,
  ) {
    this.tokens = capacity
    this.lastRefillMs = nowMs
  }

  private refill(nowMs: number): void {
    const elapsed = Math.max(0, nowMs - this.lastRefillMs)
    this.tokens = Math.min(
      this.capacity,
      this.tokens + elapsed * this.refillPerMs,
    )
    this.lastRefillMs = nowMs
  }

  /** Spend `cost`; when the bucket runs dry, sleep out the deficit. */
  async acquire(
    cost: number,
    clock: SchedulerClock,
    onWait: (waitedMs: number) => void,
  ): Promise<void> {
    this.refill(clock.now())
    this.tokens -= cost
    if (this.tokens >= 0) return
    const waitMs = -this.tokens / this.refillPerMs
    onWait(waitMs)
    await clock.sleep(waitMs)
    this.refill(clock.now())
  }
}

function assertPositiveMinuteBudget(name: string, value: number | undefined): void {
  if (value !== undefined && !(value > 0)) {
    throw new RangeError(`scheduler: ${name} must be positive, got ${value}`)
  }
}

/**
 * Wrap a provider with the full-pass scheduler: two token buckets
 * (requests/minute and tokens/minute), Retry-After-aware retries on
 * rate-limited/overloaded answers (exponential backoff when the
 * endpoint sends no hint), and running token/cost counters readable
 * at any moment via `counters()`. Resumption after an interruption
 * comes from pairing this with `FileQuantumCache` in
 * `evaluateQuanta`: answered quanta are cached per quantum, so a
 * resumed run only sends what is still missing.
 */
export function createScheduledProvider(
  inner: TriageProvider,
  options: SchedulerOptions = {},
): ScheduledProvider {
  assertPositiveMinuteBudget("requestsPerMinute", options.requestsPerMinute)
  assertPositiveMinuteBudget("tokensPerMinute", options.tokensPerMinute)
  const clock = options.clock ?? realSchedulerClock
  const maxRetries = options.maxRetries ?? 3
  const retryBaseMs = options.retryBaseMs ?? 1000
  const retryMaxMs = options.retryMaxMs ?? 60000
  const estimate =
    options.estimateRequestTokens ??
    ((request: EvaluationRequest) => estimateTokens(JSON.stringify(request)))

  const requestBucket =
    options.requestsPerMinute === undefined
      ? null
      : new TokenBucket(
          options.requestsPerMinute,
          options.requestsPerMinute / 60000,
          clock.now(),
        )
  const tokenBucket =
    options.tokensPerMinute === undefined
      ? null
      : new TokenBucket(
          options.tokensPerMinute,
          options.tokensPerMinute / 60000,
          clock.now(),
        )

  const counters: SchedulerCounters = {
    requestsSent: 0,
    retries: 0,
    waits: 0,
    waitedMs: 0,
    estimatedInputTokens: 0,
    reportedInputTokens: 0,
    reportedOutputTokens: 0,
    costUsd: 0,
    rateLimitedResponses: 0,
    exhaustedRetries: 0,
  }
  const recordWait = (waitedMs: number): void => {
    counters.waits += 1
    counters.waitedMs += waitedMs
  }
  const snapshot = (): SchedulerCounters => ({ ...counters })

  const chargeCost = (result: TriageResult, estimatedTokens: number): void => {
    // Reported usage is counted whether or not pricing is configured;
    // only the USD figure depends on pricing.
    if (result.status === "answered" && result.usage !== undefined) {
      counters.reportedInputTokens += result.usage.inputTokens
      counters.reportedOutputTokens += result.usage.outputTokens
      if (options.pricing !== undefined) {
        counters.costUsd +=
          (result.usage.inputTokens * options.pricing.inputUsdPerMillionTokens +
            result.usage.outputTokens * options.pricing.outputUsdPerMillionTokens) /
          1_000_000
      }
      return
    }
    if (options.pricing !== undefined) {
      counters.costUsd +=
        (estimatedTokens * options.pricing.inputUsdPerMillionTokens) / 1_000_000
    }
  }

  const backoffMs = (attempt: number): number => {
    const hint = inner.lastRetryAfterMs?.()
    if (hint !== undefined) return hint
    return Math.min(retryMaxMs, retryBaseMs * 2 ** attempt)
  }

  return {
    id: `${inner.id}:scheduled`,
    inner,
    ...(inner.endpointHost === undefined
      ? {}
      : { endpointHost: inner.endpointHost }),
    counters: snapshot,
    trafficStats: () => inner.trafficStats?.() ?? { bytesSent: 0 },
    lastRetryAfterMs: () => inner.lastRetryAfterMs?.(),
    async evaluate(request: EvaluationRequest): Promise<TriageResult> {
      const estimatedTokens = estimate(request)
      let attempt = 0
      for (;;) {
        if (requestBucket !== null) {
          await requestBucket.acquire(1, clock, recordWait)
        }
        if (tokenBucket !== null) {
          await tokenBucket.acquire(estimatedTokens, clock, recordWait)
        }
        counters.requestsSent += 1
        counters.estimatedInputTokens += estimatedTokens
        const result = await inner.evaluate(request)
        chargeCost(result, estimatedTokens)
        if (result.status === "answered") {
          options.onCounters?.(snapshot())
          return result
        }
        if (!RETRYABLE.has(result.reason)) {
          options.onCounters?.(snapshot())
          return result
        }
        counters.rateLimitedResponses += 1
        if (attempt >= maxRetries) {
          counters.exhaustedRetries += 1
          options.onCounters?.(snapshot())
          return result
        }
        attempt += 1
        counters.retries += 1
        const waitMs = backoffMs(attempt - 1)
        recordWait(waitMs)
        await clock.sleep(waitMs)
      }
    },
  }
}
