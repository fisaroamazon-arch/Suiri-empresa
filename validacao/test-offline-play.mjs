import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
const handlers={};
let cache;
const scope='https://local.invalid/equipe/';
runInNewContext(readFileSync(new URL('../sw.js',import.meta.url),'utf8'),{
    URL,Request,Response,
    self:{registration:{scope}, location:{href:scope+'sw.js?v=teste'},addEventListener:(nome,f)=>handlers[nome]=f},
    fetch:async()=>{throw Error('sem conexão')},
    caches:{open:async()=>({match:async()=>cache})}
});
function buscar(url,mode='navigate'){
    let resposta;
    handlers.fetch({request:{url,method:'GET',mode},respondWith:r=>resposta=r});
    return resposta;
}
assert.match(await (await buscar(scope)).text(),/Tentar novamente/);
cache=new Response('interface salva');
assert.equal(await (await buscar(scope+'index.html')).text(),'interface salva');
assert.equal(buscar('https://outro.invalid/dados','cors'),undefined);
assert.equal(buscar(scope+'dados','cors'),undefined);
console.log('Offline • tela de recuperação, cache e isolamento da API validados');
