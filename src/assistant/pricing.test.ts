import { describe,expect,it } from 'vitest'
import { audioActual, audioReservation, textActual, textReservation } from '../../functions/_lib/pricing'

const textRates={input:0.1,cached:0.01,cacheWrite:0.125,output:0.5}
const perMinute=0.0045

describe('contabilizzazione provider simulata',() => {
  it('prenota testo al prezzo massimo e separa input, cache letta e scritta',() => {
    expect(textReservation(1000,700,textRates)).toBe(Math.ceil((1000*4+4096)*0.125+700*0.5))
    expect(textActual({prompt_tokens:1000,completion_tokens:100,
      prompt_tokens_details:{cached_tokens:400,cache_write_tokens:100}},textRates)).toBe(117)
    expect(textActual({prompt_tokens:100,completion_tokens:10,
      prompt_tokens_details:{cached_tokens:90,cache_write_tokens:20}},textRates)).toBeNull()
  })
  it('riserva dalla durata WAV con arrotondamento a cinque secondi e un blocco aggiuntivo',() => {
    expect(audioReservation(2,perMinute)).toBe(750)
    expect(audioReservation(5.001,perMinute)).toBe(1125)
    expect(audioReservation(20,perMinute)).toBe(1875)
    expect(() => audioReservation(21,perMinute)).toThrow('Durata audio non valida')
  })
  it('contabilizza solo durata affidabile e non inventa il costo da token inattesi',() => {
    expect(audioActual({type:'duration',seconds:2},2,perMinute)).toBe(150)
    expect(audioActual({type:'duration',seconds:26},20,perMinute)).toBe(1950)
    expect(audioActual({type:'tokens',input_tokens:100,output_tokens:20},2,perMinute)).toBeNull()
    expect(audioActual({type:'duration',seconds:0},2,perMinute)).toBeNull()
    expect(audioActual({type:'duration',seconds:1},2,perMinute)).toBeNull()
  })
})
