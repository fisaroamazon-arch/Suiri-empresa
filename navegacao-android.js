(() => {
    'use strict';
    const app=document.getElementById('tela-app');
    const ponto=document.getElementById('cartao-registro-ponto');
    const avisos=document.getElementById('central-secao-avisos');
    const barra=window.SuiriAtalhos;
    if (!app || (!barra && !window.SuiriAndroidNative)) return;
    const historico=[];
    let usuario, voltando=false, ultima;
    const visivel=e=>e && !e.hidden && !e.classList.contains('oculto') && !!e.getClientRects().length;
    const modal=()=>[...document.querySelectorAll('.modal-overlay:not(.oculto)')].filter(visivel).at(-1);
    const livre=()=>visivel(app) && !document.querySelector('dialog[open]') && !modal();
    function sessao(){
        const id=usuarioAtual?.id && empresaAtualId ? usuarioAtual.id+':'+empresaAtualId : null;
        if (id!==usuario || !visivel(app)) historico.length=0;
        usuario=id;
        return !!id && visivel(app);
    }
    function sincronizar(){
        const ativa=sessao() && livre();
        const guia=!ativa?-1:app.dataset.tela==='operacao'?(ponto.open?1:0):
            app.dataset.tela==='central' && !avisos.hidden?2:3;
        const permitePonto=!ponto.hidden && !ponto.classList.contains('oculto') && !ponto.classList.contains('suiri-sem-acesso');
        const estado=[guia,permitePonto,document.documentElement.dataset.tema==='escuro'];
        if(ultima!==estado.join()){
            ultima=estado.join();
            barra?.atualizar(...estado);
        }
    }
    window.suiriRotas={
        registrar(de,para,secao){
            if(!sessao() || voltando || !de) return;
            const sub=de==='central'?document.querySelector('[data-central-secao][aria-pressed="true"]')?.dataset.centralSecao:undefined;
            if(de===para && (de!=='central'||sub===(secao||'resumo')))return;
            historico.push([de,sub]);
            if(historico.length>30) historico.shift();
        },
        abrir(indice){
            if(!sessao() || !livre())return;
            if(indice===0){
                ponto.open=false;
                window.alternarTelas('operacao');
                window.scrollTo(0,0);
            }else if(indice===1)window.suiriCentral?.abrirPonto();
            else if(indice===2)window.alternarTelas('central','avisos');
            sincronizar();
        }
    };
    window.suiriTratarVoltarAndroid=()=>{
        const dialogo=document.querySelector('#convivencia[open]') || [...document.querySelectorAll('dialog[open]')].at(-1);
        if(dialogo){
            const fechar=dialogo.querySelector('button[aria-label^="Fechar"],[data-missao-voltar]');
            if(fechar) fechar.click();
            else if(dialogo.dispatchEvent(new Event('cancel',{cancelable:true}))) dialogo.close();
            return true;
        }
        const janela=modal();
        if(janela){
            janela.querySelector('[data-fechar-suiri], button[onclick*="fecharModal"], #btn-cancelar-onboarding-cnpj, button[onclick*="cancelar"]')?.click();
            return true;
        }
        if(!sessao())return false;
        if(visivel(ponto)&&ponto.open){ponto.open=false;return true;}
        voltando=true;
        try{
            while(historico.length){
                const [destino,secao]=historico.pop();
                if(suiriTelasPermitidas().some(([id])=>id===destino)){
                    window.alternarTelas(destino,secao);
                    return true;
                }
            }
            if(app.dataset.tela!=='operacao'){window.alternarTelas('operacao');return true;}
            return false;
        }finally{voltando=false;sincronizar();}
    };
    const observar=new MutationObserver(sincronizar);
    for(const node of [app,ponto,avisos,document.documentElement]){
        observar.observe(node,{attributes:true,attributeFilter:['data-tela','class','hidden','open','data-tema']});
    }
    for(const node of document.querySelectorAll('.modal-overlay,dialog')){
        observar.observe(node,{attributes:true,attributeFilter:['class','open','hidden']});
    }
    document.addEventListener('toggle',sincronizar,true);
    document.addEventListener('close',sincronizar,true);
    sincronizar();
})();
