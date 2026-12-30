// O login comum continua no servidor original. Cada perfil de demonstração
// usa sua própria sessão anônima no projeto isolado de testes.
(() => {
    'use strict';
    const el=id=>document.getElementById(id);
    const cfg=window.suiriConfig, qa=cfg?.revisao;
    const area=el('play-demo');
    if(!area || cfg?.ambiente!=='producao' || !window.SuiriAndroidNative) return;
    const params=new URLSearchParams(location.search);
    if(params.get('revisao')==='1') return;
    const online=qa?.testadores===true && /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(qa.url)
        && new URL(qa.url).origin!==new URL(cfg.supabaseUrl).origin && /^sb_publishable_[a-zA-Z0-9_-]+$/.test(qa.chave);
    const papeis={gestao:'Administrador',equipe:'Funcionário',convidado:'Convidado'};
    const perfil=params.get('experiencia');
    const chave=p=>'suiri-play-'+new URL(qa.url).hostname+'-'+p;
    const navegar=p=>location.replace('./index.html'+(p?'?experiencia='+p:''));
    const rpc=async (client,acao,codigo=null)=>{
        const r=await client.rpc('suiri_experimentar_v1',{p_acao:acao,p_codigo:codigo});
        if(r.error || !r.data) throw Error('Não foi possível abrir o teste online. Confira a conexão ou use a demonstração local.');
        if(r.data.erro==='limite') throw Error('Aguarde 15 minutos antes de tentar outro código.');
        if(r.data.erro==='convite') throw Error('Código inválido, utilizado ou vencido. Peça um novo ao administrador.');
        return r.data;
    };
    function botao(pai,texto,acao,classe=''){
        const b=document.createElement('button');
        b.textContent=texto;b.type='button';b.className=classe;b.onclick=acao;
        pai.append(b);return b;
    }
    if(online && Object.hasOwn(papeis,perfil)){
        // Apenas a sessão selecionada participa do Realtime e recebe push.
        window.suiriConfig=Object.freeze({...cfg,ambiente:'teste',supabaseUrl:qa.url,
            supabaseKey:qa.chave,downloadApk:false,storageKey:chave(perfil)});
        document.documentElement.dataset.experiencia='sim';
        const status=el('login-logo-titulo');
        status.textContent='Demonstração online';
        const form=el('form-login');
        form.addEventListener('submit',ev=>{ev.preventDefault();ev.stopImmediatePropagation();},true);
        const voltar=botao(form.parentElement,'Voltar ao início',()=>navegar(),'btn-secundario');
        voltar.id='demo-voltar';
        const faixa=document.createElement('aside');
        faixa.id='teste-faixa';
        const texto=document.createElement('strong');
        texto.textContent='Demonstração · '+papeis[perfil];
        faixa.append(texto);
        const sair=destino=>{
            window.pararNotificacoesSuiri?.();
            window.suiriRealtime?.parar();
            navegar(destino);
        };
        window.suiriTeste={sair:()=>sair(),async conferir(client){
            const d=await rpc(client,'estado');
            if(d.papel!==perfil || !d.empresa)throw Error('Retorne ao início para abrir o perfil de teste.');
            return d.empresa;
        }};
        const menu=document.createElement('dialog');
        menu.id='teste-menu';
        menu.setAttribute('aria-labelledby','teste-titulo');
        menu.innerHTML='<h2 id="teste-titulo">Minha demonstração</h2><p>Use só dados fictícios. O acesso fica salvo neste aparelho. Limpar os dados do app remove o acesso.</p>';
        document.body.append(menu);
        botao(faixa,'Opções',()=>menu.showModal());
        if(perfil!=='convidado'){
            const outro=perfil==='gestao'?'equipe':'gestao';
            botao(menu,'Trocar para '+papeis[outro],()=>sair(outro));
        }
        if(perfil==='gestao'){
            const msg=document.createElement('p');
            msg.setAttribute('role','status');
            const gerar=botao(menu,'Convidar outro testador',async()=>{
                gerar.disabled=true;
                try{
                    const r=await rpc(window.cliente,'convidar');
                    msg.textContent='Compartilhe em particular. O código vale por 15 minutos e uma pessoa pode usá-lo em “Tenho um convite”.';
                    codigo.textContent=r.codigo.match(/.{4}/g).join(' ');
                    codigo.hidden=copiar.hidden=revogar.hidden=false;
                }catch(e){msg.textContent=e.message;}finally{gerar.disabled=false;}
            });
            const codigo=document.createElement('output');
            menu.append(msg,codigo);
            const copiar=botao(menu,'Copiar código',async()=>{
                try{await navigator.clipboard.writeText(codigo.textContent.replaceAll(' ',''));msg.textContent='Código copiado. Compartilhe em particular.';}
                catch{msg.textContent='Selecione o código para copiar.';}
            });
            const revogar=botao(menu,'Cancelar convite',async()=>{
                try{
                    await rpc(window.cliente,'revogar');
                    codigo.textContent='';codigo.hidden=copiar.hidden=revogar.hidden=true;
                    msg.textContent='Convite cancelado.';
                }catch(e){msg.textContent=e.message;}
            });
            codigo.hidden=copiar.hidden=revogar.hidden=true;
        }
        botao(menu,'Voltar ao início',()=>sair());
        const fechar=botao(menu,'Continuar testando',()=>menu.close());
        fechar.setAttribute('aria-label','Fechar opções e continuar testando');
        el('tela-app').prepend(faixa);
        return;
    }
    area.replaceChildren();
    area.removeAttribute('style');
    el('form-login').before(area);
    const acesso=botao(area,'Acesso para testadores',()=>{
        const aberto=acesso.getAttribute('aria-expanded')==='true';
        acesso.setAttribute('aria-expanded',String(!aberto));
        detalhes.hidden=aberto;
    });
    acesso.id='acesso-testadores';
    acesso.setAttribute('aria-expanded','false');
    acesso.setAttribute('aria-controls','opcoes-testadores');
    const detalhes=document.createElement('div');
    detalhes.id='opcoes-testadores';
    detalhes.hidden=true;
    area.append(detalhes);
    detalhes.innerHTML='<h2>Conheça o Suíri Empresa</h2><p>Sem CNPJ ou cadastro. Use apenas dados fictícios.</p><div class="teste-perfis"></div>';
    const opcoes=area.querySelector('.teste-perfis');
    const status=document.createElement('p');
    status.setAttribute('role','status');
    const local=p=>window.SuiriAndroidNative.abrirPerfilDemo(p==='equipe');
    const clientes=new Map();
    async function conta(p){
        if(!clientes.has(p))clientes.set(p,window.supabase.createClient(qa.url,qa.chave,{auth:{
            storageKey:chave(p),persistSession:true,detectSessionInUrl:false,autoRefreshToken:false
        }}));
        const client=clientes.get(p);
        const info=await client.auth.getSession();
        if(info.error)throw Error('Não foi possível recuperar seu acesso. Confira a conexão e tente de novo.');
        if(!info.data.session){
            const r=await client.auth.signInAnonymously();
            if(r.error||!r.data.session)throw Error('Teste online indisponível agora. Tente novamente ou use a demonstração local.');
        }
        return client;
    }
    let ocupado=false;
    async function abrir(p,codigo){
        if(!online)return local(p);
        if(ocupado)return;
        if(!navigator.onLine){status.textContent='Sem internet. A demonstração local pode ser usada neste aparelho.';return;}
        ocupado=true;
        const botoes=area.querySelectorAll('button');
        botoes.forEach(b=>b.disabled=true);
        status.textContent='Abrindo sua empresa de teste…';
        try{
            if(p==='convidado'){
                const convidado=await conta(p);
                const dados=await rpc(convidado,codigo?'aceitar':'estado',codigo);
                if(dados.papel!=='convidado')throw Error('Informe um convite válido para entrar.');
                localStorage.setItem(chave(p)+'-ativo','1');
            }else{
                const admin=await conta('gestao');
                const empresa=await rpc(admin,'criar');
                if(empresa.papel!=='gestao') throw Error('Não foi possível localizar a sua empresa de teste.');
                if(!empresa.equipe || p==='equipe'){
                    const equipe=await conta('equipe');
                    const acesso=empresa.equipe ? await rpc(equipe,'estado')
                        : await rpc(equipe,'aceitar',(await rpc(admin,'parear')).codigo);
                    if(acesso.empresa!==empresa.empresa||acesso.papel!=='equipe')
                        throw Error('Não foi possível confirmar a equipe de teste. Tente novamente.');
                }
            }
            navegar(p);
        }catch(e){
            status.textContent=e.message||'Não foi possível conectar. Tente novamente.';
            botoes.forEach(b=>b.disabled=false);
            ocupado=false;
        }
    }
    for(const p of ['gestao','equipe']){
        const b=botao(opcoes,papeis[p],()=>abrir(p));
        b.setAttribute('aria-label','Experimentar como '+papeis[p].toLowerCase());
        b.id='teste-'+p;
    }
    if(online){
        const ativo=localStorage.getItem(chave('convidado')+'-ativo')==='1';
        if(ativo)botao(detalhes,'Retomar como convidado',()=>abrir('convidado'));
        else{
            const convite=document.createElement('div');
            convite.hidden=true;
            convite.innerHTML='<label for="teste-codigo">Código do administrador</label><input id="teste-codigo" spellcheck="false" autocomplete="off" maxlength="19" placeholder="0000 0000 0000 0000">';
            botao(detalhes,'Tenho um convite',()=>{convite.hidden=!convite.hidden;if(!convite.hidden)el('teste-codigo').focus();});
            botao(convite,'Entrar como convidado',()=>{
                const c=el('teste-codigo').value.toUpperCase().replace(/[\s-]/g,'');
                if(!/^[A-F0-9]{16}$/.test(c)){status.textContent='Confira os 16 caracteres do convite.';return;}
                el('teste-codigo').value='';
                abrir('convidado',c);
            });
            detalhes.append(convite);
        }
        botao(detalhes,'Explorar demonstração local',()=>local('gestao'));
        status.textContent='A empresa online fica salva neste aparelho. A demonstração local usa outros dados.';
    }else status.textContent='A mesma empresa fica salva neste aparelho para os dois perfis. Sem sincronização ou notificações remotas.';
    detalhes.append(status);
})();
