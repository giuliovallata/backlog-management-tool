import { describe,expect,it } from 'vitest'
import { audioActual, textActual, textReservation } from '../../functions/_lib/pricing'

const textRates={input:0.1,cached:0.01,cacheWrite:0.125,output:0.5}
const audioRates={perMinute:0.01,audioInput:2,textInput:0.3,output:4}

describe('contabilizzazione provider simulata',() => {
  it('prenota testo al prezzo massimo e separa input, cache letta e scritta',() => {
    expect(textReservation(1000,700,textRates)).toBe(Math.ceil((1000*4+4096)*0.125+700*0.5))
    expect(textActual({prompt_tokens:1000,completion_tokens:100,
      prompt_tokens_details:{cached_tokens:400,cache_write_tokens:100}},textRates)).toBe(117)
    expect(textActual({prompt_tokens:100,completion_tokens:10,
      prompt_tokens_details:{cached_tokens:90,cache_write_tokens:20}},textRates)).toBeNull()
  })
  it('legge consumi audio per token o durata senza inventare dettagli assenti',() => {
    expect(audioActual({type:'tokens',input_tokens:100,output_tokens:20,
      input_token_details:{audio_tokens:90,text_tokens:10}},audioRates)).toBe(263)
    expect(audioActual({type:'duration',seconds:2},audioRates)).toBe(334)
    expect(audioActual({type:'tokens',input_tokens:100,output_tokens:20},audioRates)).toBeNull()
  })
})
