// O app só recebe a URL e a chave publicável do segundo projeto. Nenhum login é embutido.
(() => {
    'use strict';
    const cfg=window.suiriConfig;
    if(cfg?.ambiente!=='producao'||!window.SuiriAndroidNative)return;
    const qa=cfg.revisao;
    const modo=new URLSearchParams(location.search).get('revisao')==='1';
    const ok=qa && /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(qa.url)
        && new URL(qa.url).origin!==new URL(cfg.supabaseUrl).origin
        && /^sb_publishable_[a-zA-Z0-9_-]+$/.test(qa.chave);
    const form=document.getElementById('form-login');
    const email=document.getElementById('email');
    const senha=document.getElementById('senha');
    const loginTeste=valor=>/^(gestao|equipe)-[a-f0-9]{16}@revisao\.example\.com$/i.test(valor.trim());
    form.addEventListener('submit',event=>{
        if(loginTeste(email.value)===(modo && !!ok))return;
        event.preventDefault();
        event.stopImmediatePropagation();
        senha.value='';
        const aviso=document.getElementById('msg-erro');
        aviso.textContent=modo?'Use o e-mail de teste fornecido para esta avaliação.':'Para testar online, abra o acesso de avaliação.';
        aviso.classList.remove('oculto');
    },true);
    if(!ok)return;
    const alternar=document.createElement('button');
    alternar.type='button';
    alternar.id='alternar-revisao';
    alternar.className='btn-secundario';
    alternar.textContent=modo?'Voltar ao acesso da equipe':'Acesso do revisor';
    alternar.onclick=()=>{senha.value='';location.replace(modo?'./index.html':'./index.html?revisao=1');};
    if(modo)form.after(alternar);else (document.getElementById('play-demo') || form).after(alternar);
    if(!modo)return;
    window.suiriConfig=Object.freeze({...cfg,ambiente:'revisao',supabaseUrl:qa.url,supabaseKey:qa.chave,downloadApk:false});
    const ocultar=['play-demo','link-esqueci-senha','link-alternar-modo','suiri-convite-receber','play-links'];
    for(const id of ocultar)document.getElementById(id)?.style.setProperty('display','none','important');
    document.getElementById('login-logo-titulo').textContent='Avaliação online';
    const mensagem='Use só dados fictícios. A atividade de teste é restaurada diariamente às 03h de Brasília.';
    const aviso=document.createElement('p');
    aviso.className='status-texto';
    aviso.textContent=mensagem;
    form.before(aviso);
    const faixa=document.createElement('aside');
    faixa.id='faixa-revisao';
    faixa.textContent='Empresa de teste • '+mensagem;
    document.getElementById('tela-app').prepend(faixa);
    const sair=document.createElement('button');
    sair.type='button';
    sair.textContent='Sair da avaliação';
    sair.onclick=()=>window.fazerLogoff();
    faixa.append(sair);
    // Neste ambiente não transportar dados pendentes de um ciclo de teste para o seguinte.
    window.addEventListener('pageshow',()=>{if(document.visibilityState==='visible')senha.value='';});
})();
