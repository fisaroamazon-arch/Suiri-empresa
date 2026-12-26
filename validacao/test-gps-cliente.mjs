import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const trecho=(arquivo,inicio,fim)=>{
    const s=readFileSync(new URL('../'+arquivo,import.meta.url),'utf8');
    const i=s.indexOf(inicio),j=s.indexOf(fim,i);
    assert.ok(i>=0 && j>i);
    return s.slice(i,j);
};
let coords={latitude:0,longitude:0,accuracy:10},idade=0,erro=0,permissoes={};
const ctx={window:{isSecureContext:true,suiriAndroid:{estadoPermissoes:()=>permissoes}},
    empresaAtualId:'teste',dadosEmpresaAtual:{id:'teste',ponto_latitude:0,ponto_longitude:0,ponto_raio_m:100},
    navigator:{geolocation:{getCurrentPosition(ok,falha,opcoes){
        assert.equal(opcoes.maximumAge,0);assert.equal(opcoes.enableHighAccuracy,true);
        if (erro) falha({code:erro});else ok({coords,timestamp:Date.now()-idade});
    }}}};
runInNewContext(trecho('app-core.js','window.suiriObterLocalizacao =','let capturaLocalizacaoEmpresa')
    +trecho('app-operacional.js','function configuracaoPontoEmpresa()', "document.getElementById('ponto-verificar-gps')?.addEventListener"),ctx);
const ler=()=>ctx.obterLocalizacaoPonto();
assert.equal((await ler()).ponto_geolocalizacao.precisao,10);
idade=32000;await assert.rejects(ler,/desatualizada/);
idade=0;coords.accuracy=0;await assert.rejects(ler,/válida/);
coords.accuracy=12;coords.latitude=1;await assert.rejects(ler,/fora da área/);
coords.latitude=0.00084;await assert.rejects(ler,/imprecisa/);
erro=1;await assert.rejects(ler,/Autorize/);
erro=3;await assert.rejects(ler,/demorou/);
permissoes={localizacao:'aproximada'};await assert.rejects(ler,/precisa/);
permissoes={localizacaoLigada:false};await assert.rejects(ler,/Ative/);
ctx.dadosEmpresaAtual.ponto_raio_m=null;await assert.rejects(ler,/incompleta/);
ctx.dadosEmpresaAtual={id:'teste'};assert.equal(Object.keys(await ler()).length,0);
ctx.empresaAtualId='outra';await assert.rejects(ler,/verificar as regras/);
console.log('GPS • precisão, validade, área, permissões, falhas e isolamento passaram.');
