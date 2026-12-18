import { ApiError, authenticate, enabled, failure, json, price, reserve, settle, type PageContext } from '../_lib/shared'
import { inspectPcmWav } from '../_lib/audio'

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
    const rate = price(env.AI_TRANSCRIBE_USD_PER_MINUTE)
    // The verified file is <=20 seconds. Reserve a full minute to also cover
    // provider billing rounded to whole minutes.
    const maxMicrousd = Math.max(1,Math.ceil(rate*1_000_000))
    const id = await reserve(env,user.id,'transcription',env.AI_TRANSCRIBE_MODEL as string,maxMicrousd)
    const providerForm = new FormData()
    providerForm.set('model',env.AI_TRANSCRIBE_MODEL as string)
    providerForm.set('language','it')
    providerForm.set('response_format','verbose_json')
    providerForm.set('file',file,'registrazione.wav')
    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', { method:'POST',
      headers:{ authorization:`Bearer ${env.OPENAI_API_KEY}` }, body:providerForm,
      signal:AbortSignal.timeout(30000), cache:'no-store' })
    if (!response.ok) throw new ApiError(502,'Trascrizione non riuscita; la riserva resta prudenzialmente contabilizzata')
    const data = await response.json() as { text?: string; duration?: number }
    if (!data.text || data.text.length>3000) throw new ApiError(502,'Trascrizione vuota o non valida')
    // Whisper verbose_json reports processed duration. Other formats leave the
    // full reservation in place rather than guessing a lower provider charge.
    if (typeof data.duration==='number' && Number.isFinite(data.duration) && data.duration>=0) {
      await settle(env,id,Math.ceil(data.duration*rate*1_000_000/60))
    }
    return json({ text:data.text, requestId:id })
  } catch (cause) { return failure(cause) }
}
