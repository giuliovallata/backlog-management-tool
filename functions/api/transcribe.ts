import { ApiError, authenticate, enabled, failure, json, price, reserve, settle, type PageContext } from '../_lib/shared'

const maxAudioBytes = 1_000_000
const maxAudioSeconds = 20
export const onRequestPost = async ({ request, env }: PageContext): Promise<Response> => {
  try {
    const user = await authenticate(request,env)
    if (!enabled(env)) throw new ApiError(503,'Trascrizione AI non attiva')
    if (Number(request.headers.get('content-length') ?? 0)>maxAudioBytes+10000) throw new ApiError(413,'Audio troppo grande')
    const form = await request.formData()
    const file = form.get('audio')
    const duration = Number(form.get('duration_seconds'))
    if (!(file instanceof File) || file.size===0) throw new ApiError(400,'Audio vuoto')
    if (file.size>maxAudioBytes || !Number.isFinite(duration) || duration<=0 || duration>maxAudioSeconds) throw new ApiError(413,'Audio oltre 20 secondi o 1 MB')
    if (!['audio/webm','audio/ogg','audio/mp4'].includes(file.type)) throw new ApiError(415,'Formato audio non supportato')
    const rate = price(env.AI_TRANSCRIBE_USD_PER_MINUTE)
    // Reserve conservatively for 1 MB, even if a forged duration is shorter.
    const maxMicrousd = Math.max(1,Math.ceil(Math.max(maxAudioSeconds,500)*rate*1_000_000/60))
    const id = await reserve(env,user.id,'transcription',env.AI_TRANSCRIBE_MODEL as string,maxMicrousd)
    const providerForm = new FormData()
    providerForm.set('model',env.AI_TRANSCRIBE_MODEL as string)
    providerForm.set('language','it')
    providerForm.set('response_format','verbose_json')
    providerForm.set('file',file,'registrazione.'+file.type.split('/')[1])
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
