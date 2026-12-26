import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
const code=stripTypeScriptTypes(readFileSync('supabase/functions/suiri-enviar-push/index.ts','utf8'));
let delivered=[];
const ctx={TextEncoder,Deno:{serve:()=>{}},AbortSignal,fetch:async(_,o)=>{delivered.push(JSON.parse(o.body).message);return {ok:true}}};
runInNewContext(code,ctx);
for(const categoria of ['tarefaNova','tarefaInicio','mural','mensagem','teste']){
const retorno=await ctx.entregar('','',{categoria,evento:'e',instante:new Date().toISOString(),conteudo:{referencia:'registro',tarefa:'privado'}});
assert.equal(retorno,categoria==='teste'?'rejeitado':'enviado');
}
assert.equal(delivered.length,4);
assert.equal(delivered[0].data.chave,'tarefaNova:registro');
assert.ok(!JSON.stringify(delivered[0]).includes('privado'));
console.log('Worker FCM com transporte simulado OK');
