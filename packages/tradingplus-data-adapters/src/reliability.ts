// Reliability for provider calls: timeout, retry with exponential backoff and jitter, and a circuit breaker per provider.
// Only idempotent calls (GET, HEAD, OPTIONS) are timed out and retried: a write that failed or timed out may still have
// been performed, so it is sent exactly once and its outcome is left to the caller.

export interface Policy {
  // per attempt, idempotent calls only
  timeoutMs: number
  // extra attempts after the first, idempotent calls only
  retries: number
  baseMs: number
  capMs: number
  // consecutive failed calls that open the breaker
  failures: number
  // how long an open breaker refuses calls before one probe is let through
  cooldownMs: number
}

export const DEFAULT_POLICY: Policy = {
  timeoutMs: 30000,
  retries: 2,
  baseMs: 400,
  capMs: 8000,
  failures: 5,
  cooldownMs: 15000
}

export interface Deps {
  now: () => number
  sleep: (ms: number) => Promise<void>
  random: () => number
}

const REAL: Deps = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((ok) => setTimeout(ok, ms)),
  random: () => Math.random()
}

/** Thrown instead of calling a provider whose breaker is open. */
export class ProviderUnavailableError extends Error {
  constructor(public readonly providerId: string) {
    super(providerId + ' is not answering: calls are paused for a moment')
    this.name = 'ProviderUnavailableError'
  }
}

interface Breaker {
  fails: number
  openUntil: number
}
// one breaker per provider: a failing provider never blocks the others
const breakers = new Map<string, Breaker>()

function breakerOf(id: string): Breaker {
  let b = breakers.get(id)
  if (!b) breakers.set(id, (b = { fails: 0, openUntil: 0 }))
  return b
}

/** True while calls to this provider are refused. */
export const breakerOpen = (id: string, now: () => number = REAL.now): boolean =>
  (breakers.get(id)?.openUntil ?? 0) > now()

/** Closes one breaker, or every breaker (tests). */
export function resetBreaker(id?: string): void {
  if (id) breakers.delete(id)
  else breakers.clear()
}

const IDEMPOTENT = new Set(['GET', 'HEAD', 'OPTIONS'])
// replies that say the provider is down or busy: worth another attempt
const retryable = (status: number): boolean => status === 429 || (status >= 500 && status !== 501)

function delayOf(attempt: number, res: Response | null, p: Policy, d: Deps): number {
  const asked = Number(res?.headers.get('retry-after'))
  if (asked > 0) return Math.min(p.capMs, asked * 1000)
  return Math.min(p.capMs, p.baseMs * 2 ** attempt) * (0.5 + d.random() * 0.5)
}

/**
 * Runs `send` under the policy. `signal` is the caller's: its abort is never a provider fault and never retried.
 * A reply (any status) is returned as it is once attempts run out; only a thrown network error propagates.
 */
export async function guarded(
  id: string,
  method: string,
  send: (signal?: AbortSignal) => Promise<Response>,
  signal?: AbortSignal | null,
  deps: Deps = REAL,
  policy: Policy = DEFAULT_POLICY
): Promise<Response> {
  const b = breakerOf(id)
  if (b.openUntil > deps.now()) throw new ProviderUnavailableError(id)
  const idempotent = IDEMPOTENT.has(method.toUpperCase())
  const attempts = idempotent ? policy.retries + 1 : 1
  let outcome: Response | Error | null = null
  for (let n = 0; n < attempts; n++) {
    const s = idempotent
      ? AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(policy.timeoutMs)])
      : (signal ?? undefined)
    let res: Response | null = null
    try {
      res = await send(s)
      outcome = res
      // a 4xx is the caller's problem, a 429 is a limit and not an outage: neither is retried as a fault here
      if (!retryable(res.status)) break
    } catch (e) {
      if (signal?.aborted) throw e
      outcome = e instanceof Error ? e : new Error(String(e))
    }
    if (n < attempts - 1) {
      await deps.sleep(delayOf(n, res, policy, deps))
      if (signal?.aborted) throw signal.reason ?? new Error('Aborted')
    }
  }
  // the call counts once, however many attempts it took; a 429 is rate limiting, not an outage
  const failed = outcome instanceof Error || (outcome !== null && outcome.status >= 500)
  if (failed) {
    b.fails++
    if (b.fails >= policy.failures) b.openUntil = deps.now() + policy.cooldownMs
  } else b.fails = 0
  if (outcome instanceof Error) throw outcome
  return outcome as Response
}
