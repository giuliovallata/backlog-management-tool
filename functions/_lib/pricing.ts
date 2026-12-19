export type TextRates = { input: number; cached: number; cacheWrite: number; output: number }

const tokenCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number)>=0

// Rates are USD per million tokens, so token * rate is in micro-USD.
export function textReservation(bytes: number, outputLimit: number, rates: TextRates): number {
  return Math.max(1,Math.ceil((bytes*4+4096)*Math.max(rates.input,rates.cached,rates.cacheWrite)+outputLimit*rates.output))
}
export function textActual(usage: unknown, rates: TextRates): number | null {
  if (!usage || typeof usage!=='object') return null
  const value=usage as {prompt_tokens?:unknown;completion_tokens?:unknown;
    prompt_tokens_details?:{cached_tokens?:unknown;cache_write_tokens?:unknown}}
  if (!tokenCount(value.prompt_tokens) || !tokenCount(value.completion_tokens)) return null
  const cached=value.prompt_tokens_details?.cached_tokens ?? 0
  const cacheWrite=value.prompt_tokens_details?.cache_write_tokens ?? 0
  if (!tokenCount(cached) || !tokenCount(cacheWrite) || cached+cacheWrite>value.prompt_tokens) return null
  return Math.ceil((value.prompt_tokens-cached-cacheWrite)*rates.input+cached*rates.cached+
    cacheWrite*rates.cacheWrite+value.completion_tokens*rates.output)
}

// Round up to five-second billing blocks, then hold one extra block as a
// cushion. The verified WAV is at most 20 seconds, so the reserve is <=25s.
export function audioReservation(verifiedSeconds: number, perMinute: number): number {
  if (!Number.isFinite(verifiedSeconds) || verifiedSeconds<=0 || verifiedSeconds>20) throw new Error('Durata audio non valida')
  return Math.max(1,Math.ceil((Math.ceil(verifiedSeconds/5)+1)*5*perMinute*1_000_000/60))
}
export function audioActual(usage: unknown, verifiedSeconds: number, perMinute: number): number | null {
  if (!usage || typeof usage!=='object') return null
  const value=usage as {type?:unknown;seconds?:unknown}
  if (value.type==='duration') {
    if (typeof value.seconds!=='number' || !Number.isFinite(value.seconds) ||
      value.seconds+0.001<verifiedSeconds) return null
    const cost=Math.ceil(value.seconds*perMinute*1_000_000/60)
    return Number.isSafeInteger(cost) ? cost : null
  }
  return null
}
