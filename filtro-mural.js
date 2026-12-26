// Lista local em português. A validação no banco usa as mesmas expressões.
// A verificação considera palavras inteiras para preservar termos como "disputa".
(() => {
    'use strict';
    const expressoes = [
        'idiota','idiotas','imbecil','imbecis','babaca','babacas','otario','otaria',
        'otarios','otarias','arrombado','arrombada','arrombados','arrombadas',
        'cretino','cretina','cretinos','cretinas','desgracado','desgracada',
        'filho da puta','filha da puta','filhos da puta','filhas da puta','fdp',
        'puta','putas','vagabundo','vagabunda','vagabundos','vagabundas',
        'vadia','vadias','piranha de merda','bosta','merda','caralho','porra',
        'vai se foder','vai se fuder','vai tomar no cu','vai pra puta que pariu',
        'seu lixo','sua inutil','seu inutil','voce e um lixo','voce e uma inutil',
        'voce e um inutil','seu burro','sua burra','seu viado','seu viadinho',
        'seu macaco','sua macaca','preto de merda','preta de merda',
        'vou te matar','vou matar voce','vou te bater','vou te quebrar',
        'vou te espancar','vou te estuprar','se mata logo','vai se ferrar','voce e burro','voce e burra','voce e um merda',
        'voce e uma merda','seu retardado','sua retardada','macaco de merda','sua puta',
        'vou acabar com a sua vida','vou acabar com sua vida','vou te dar uma surra',
        'manda nude','manda nudes','me manda foto pelada','me manda foto pelado'
    ];
    const mapa = {'0':'o','1':'i','3':'e','4':'a','5':'s','7':'t','@':'a','$':'s'};
    // Repetições não devem aumentar o custo de conferir uma sequência longa.
    const padrao = new RegExp('(?:^| )(?:' + expressoes.map(frase =>
        [...frase.replace(/ /g,'')].map(letra=>letra+'{1,2}').join(' *')
    ).join('|') + ')(?: |$)');
    function ofensivo(texto) {
        const forma=String(texto??'').normalize('NFKD')
            .replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff]/g,'')
            .toLowerCase().replace(/[013457@$]/g,c=>mapa[c])
            .replace(/[^a-z0-9]+/g,' ').replace(/([a-z])\1{2,}/g,'$1$1');
        return padrao.test(forma);
    }
    function limpar(campo) {
        const id=campo.id+'-convivencia';
        document.getElementById(id)?.remove();
        if(campo.getAttribute('aria-errormessage')===id){
            campo.removeAttribute('aria-errormessage');
            campo.removeAttribute('aria-invalid');
        }
    }
    function sinalizar(campo) {
        if(!campo) return;
        limpar(campo);
        const aviso=document.createElement('p');
        aviso.id=campo.id+'-convivencia';
        aviso.className='alerta-convivencia';
        aviso.setAttribute('role','alert');
        aviso.textContent='Texto não enviado. Revise a expressão que pode ser ofensiva e tente novamente.';
        campo.after(aviso);
        campo.setAttribute('aria-invalid','true');
        campo.setAttribute('aria-errormessage',aviso.id);
        campo.addEventListener('input',()=>limpar(campo),{once:true});
        campo.focus();
        campo.scrollIntoView({block:'center'});
    }
    function validar(...ids) {
        const campos=ids.map(id=>document.getElementById(id));
        if(campos.some(campo=>!campo))return false;
        campos.forEach(limpar);
        const alvo=campos.find(campo=>ofensivo(campo.value));
        if(alvo) sinalizar(alvo);
        return !alvo;
    }
    function recusado(erro,direta=false) {
        if(erro?.code!=='SU401' && erro?.code!=='SU402')return false;
        const id=direta?'input-texto-msg-direta':erro.code==='SU401'?'input-titulo-aviso':'input-msg-aviso';
        sinalizar(document.getElementById(id));
        return true;
    }
    window.suiriFiltroMural=Object.freeze({validar,recusado,limpar,ofensivo});
})();
