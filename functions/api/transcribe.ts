import { ApiError, authenticate, enabled, failure, json, price, reserve, settle, type PageContext } from '../_lib/shared'
import { inspectPcmWav } from '../_lib/audio'
import { audioActual } from '../_lib/pricing'

const maxAudioBytes = 640044
export const onRequestPost = async ({ request, env }: PageContext): Promise<Response> => {
  try {
    const user = await authenticate(request,env)
    if (!enabled(env)) throw new ApiError(503,'Trascrizione AI non attiva')
    if (Number(request.headers.get('content-length') ?? 0)>maxAudioBytes+10000) throw new ApiError(413,'Audio troppo grande')
    const form = await request.formData()
    const file = form.get('audio')
    if (!(file instanceof File) || file.size===0) throw new ApiError(400,'Audio vuoto')
    await inspectPcmWav(file)
    const rates={perMinute:price(env.AI_TRANSCRIBE_USD_PER_MINUTE),
      audioInput:price(env.AI_TRANSCRIBE_AUDIO_INPUT_USD_PER_MILLION),
      textInput:price(env.AI_TRANSCRIBE_TEXT_INPUT_USD_PER_MILLION),
      output:price(env.AI_TRANSCRIBE_OUTPUT_USD_PER_MILLION)}
    // gpt-transcribe can report duration or token billing. Until a documented
    // maximum tokenization rate is available, hold the full $1 request ceiling.
    // A provider charge above it is recorded and freezes this month's budget.
    const maxMicrousd = 1_000_000
    const id = await reserve(env,user.id,'transcription',env.AI_TRANSCRIBE_MODEL as string,maxMicrousd)
    const providerForm = new FormData()
    providerForm.set('model',env.AI_TRANSCRIBE_MODEL as string)
    providerForm.set('languages[]','it')
    providerForm.set('response_format','json')
    providerForm.set('file',file,'registrazione.wav')
    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', { method:'POST',
      headers:{ authorization:`Bearer ${env.OPENAI_API_KEY}` }, body:providerForm,
      signal:AbortSignal.timeout(30000), cache:'no-store' })
    if (!response.ok) throw new ApiError(502,'Trascrizione non riuscita; la riserva resta prudenzialmente contabilizzata')
    const data = await response.json() as { text?: string; usage?: unknown }
    if (!data.text || data.text.length>3000) throw new ApiError(502,'Trascrizione vuota o non valida')
    const actual=audioActual(data.usage,rates)
    if (actual!==null) await settle(env,id,actual)
    return json({ text:data.text, requestId:id })
  } catch (cause) { return failure(cause) }
}
