export type TextRates = { input: number; cached: number; cacheWrite: number; output: number }
export type AudioRates = { perMinute: number; audioInput: number; textInput: number; output: number }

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

export function audioActual(usage: unknown, rates: AudioRates): number | null {
  if (!usage || typeof usage!=='object') return null
  const value=usage as {type?:unknown;seconds?:unknown;input_tokens?:unknown;output_tokens?:unknown;
    input_token_details?:{audio_tokens?:unknown;text_tokens?:unknown}}
  if (value.type==='duration') {
    if (typeof value.seconds!=='number' || !Number.isFinite(value.seconds) || value.seconds<0) return null
    return Math.ceil(value.seconds*rates.perMinute*1_000_000/60)
  }
  if (value.type==='tokens') {
    const audio=value.input_token_details?.audio_tokens
    const text=value.input_token_details?.text_tokens
    if (!tokenCount(value.input_tokens) || !tokenCount(value.output_tokens) || !tokenCount(audio) ||
      !tokenCount(text) || audio+text!==value.input_tokens) return null
    return Math.ceil(audio*rates.audioInput+text*rates.textInput+value.output_tokens*rates.output)
  }
  return null
}
