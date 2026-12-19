import { ApiError, authenticate, enabled, failure, flagUnverifiedUsage, json, price, reserve, settle, type PageContext } from '../_lib/shared'
import { inspectPcmWav } from '../_lib/audio'
import { audioActual, audioReservation } from '../_lib/pricing'

const maxAudioBytes = 640044
export const onRequestPost = async ({ request, env }: PageContext): Promise<Response> => {
  try {
    const user = await authenticate(request,env)
    if (!enabled(env)) throw new ApiError(503,'Trascrizione AI non attiva')
    if (Number(request.headers.get('content-length') ?? 0)>maxAudioBytes+10000) throw new ApiError(413,'Audio troppo grande')
    const form = await request.formData()
    const file = form.get('audio')
    if (!(file instanceof File) || file.size===0) throw new ApiError(400,'Audio vuoto')
    const verifiedSeconds=await inspectPcmWav(file)
    const perMinute=price(env.AI_TRANSCRIBE_USD_PER_MINUTE)
    const maxMicrousd=audioReservation(verifiedSeconds,perMinute)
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
    let data: { text?: unknown; usage?: unknown }
    try {
      const payload=await response.json() as unknown
      data=payload && typeof payload==='object' && !Array.isArray(payload) ? payload as {text?:unknown;usage?:unknown} : {}
    }
    catch {
      await flagUnverifiedUsage(env,id)
      throw new ApiError(502,'Risposta della trascrizione non verificabile: budget AI bloccato per controllo')
    }
    const actual=audioActual(data.usage,verifiedSeconds,perMinute)
    if (actual===null) {
      await flagUnverifiedUsage(env,id)
      throw new ApiError(502,'Consumo della trascrizione non verificabile: budget AI bloccato per controllo')
    }
    await settle(env,id,actual)
    if (typeof data.text!=='string' || !data.text || data.text.length>3000) throw new ApiError(502,'Trascrizione vuota o non valida')
    return json({ text:data.text, requestId:id })
  } catch (cause) { return failure(cause) }
}
