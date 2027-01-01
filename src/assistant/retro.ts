export type RetroAdvice={questions:string[];action:{problem:string;title:string;expected_result:string;criterion:string}|null}
const forbidden=/\b(?:s\.?p\.?|story\s*points?|stim\w*|ora|ore|minut\w*|durat\w*|priorit\w*|stato|efficac\w*|inefficac\w*|target\s*kr)\b/i
export function parseRetroAdvice(raw:unknown):RetroAdvice {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Proposta Retro non valida')
  const row=raw as Record<string,unknown>
  if(Object.keys(row).some(key=>!['questions','action'].includes(key))||!Array.isArray(row.questions)||row.questions.length>3)throw new Error('Proposta Retro non valida')
  const safe=(input:unknown,max:number)=>{if(typeof input!=='string'||!input.trim()||input.length>max||forbidden.test(input))throw new Error('Testo Retro non valido');return input.trim()}
  const questions=row.questions.map(item=>safe(item,350))
  if(row.action===null)return {questions,action:null}
  if(!row.action||typeof row.action!=='object'||Array.isArray(row.action))throw new Error('Azione Retro non valida')
  const action=row.action as Record<string,unknown>
  if(Object.keys(action).some(key=>!['problem','title','expected_result','criterion'].includes(key)))throw new Error('Azione Retro non valida')
  return {questions,action:{problem:safe(action.problem,500),title:safe(action.title,200),expected_result:safe(action.expected_result,500),criterion:safe(action.criterion,500)}}
}
