import { ApiError } from './shared'

const rate = 16000
const maxSeconds = 20
const maxBytes = 44 + maxSeconds * rate * 2

// Accept only a canonical PCM container: there are no optional chunks or
// compressed frames whose actual decoded duration could exceed the header.
export async function inspectPcmWav(file: File): Promise<number> {
  if (file.type !== 'audio/wav' && file.type !== 'audio/x-wav') throw new ApiError(415,'Formato audio non supportato; aggiorna la PWA')
  if (file.size < 46 || file.size > maxBytes) throw new ApiError(413,'Audio vuoto o oltre 20 secondi')
  const data = new DataView(await file.arrayBuffer())
  const four = (at: number) => String.fromCharCode(data.getUint8(at),data.getUint8(at+1),data.getUint8(at+2),data.getUint8(at+3))
  const bytes = data.getUint32(40,true)
  if (four(0)!=='RIFF' || four(8)!=='WAVE' || four(12)!=='fmt ' || four(36)!=='data' ||
    data.getUint32(4,true)!==file.size-8 || data.getUint32(16,true)!==16 ||
    data.getUint16(20,true)!==1 || data.getUint16(22,true)!==1 ||
    data.getUint32(24,true)!==rate || data.getUint32(28,true)!==rate*2 ||
    data.getUint16(32,true)!==2 || data.getUint16(34,true)!==16 ||
    bytes!==file.size-44 || bytes%2!==0 || bytes===0) {
    throw new ApiError(415,'Registrazione WAV non verificabile')
  }
  return bytes/(rate*2)
}
