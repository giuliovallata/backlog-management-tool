// Canonical 16 kHz, mono, 16-bit PCM WAV. The server verifies the sample count.
export const pcmSampleRate = 16000
export const maxRecordingSeconds = 20

export function encodePcmWav(chunks: Float32Array[], sourceRate: number): Blob {
  if (!Number.isFinite(sourceRate) || sourceRate < 8000 || sourceRate > 192000) throw new Error('Frequenza audio non supportata')
  const count = chunks.reduce((total, chunk) => total + chunk.length, 0)
  if (!count) throw new Error('Audio vuoto; riprova')
  if (count / sourceRate > maxRecordingSeconds) throw new Error('Audio oltre 20 secondi; usa il testo')
  const source = new Float32Array(count)
  let offset = 0
  for (const chunk of chunks) { source.set(chunk, offset); offset += chunk.length }
  const samples = Math.floor(count * pcmSampleRate / sourceRate)
  const dataBytes = samples * 2
  const buffer = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buffer)
  const label = (at: number, value: string) => { for (let i=0; i<value.length; i++) view.setUint8(at+i,value.charCodeAt(i)) }
  label(0,'RIFF'); view.setUint32(4,36+dataBytes,true); label(8,'WAVE')
  label(12,'fmt '); view.setUint32(16,16,true); view.setUint16(20,1,true)
  view.setUint16(22,1,true); view.setUint32(24,pcmSampleRate,true)
  view.setUint32(28,pcmSampleRate*2,true); view.setUint16(32,2,true); view.setUint16(34,16,true)
  label(36,'data'); view.setUint32(40,dataBytes,true)
  for (let i=0; i<samples; i++) {
    const position = i*sourceRate/pcmSampleRate
    const left = Math.floor(position)
    const fraction = position-left
    const sample = Math.max(-1,Math.min(1,source[left]*(1-fraction)+(source[Math.min(left+1,count-1)]*fraction)))
    view.setInt16(44+i*2,sample<0 ? Math.round(sample*32768) : Math.round(sample*32767),true)
  }
  return new Blob([buffer],{type:'audio/wav'})
}
