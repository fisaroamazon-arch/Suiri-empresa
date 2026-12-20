/* Suíri Inteligente — consulta recomendações do servidor; não executa operações de negócio. */
(() => {
    'use strict';
    const el=id=>document.getElementById(id), host=el('suiri-inteligente');
    if(!host)return;
    const dadosEl=el('intel-dados'), lista=el('intel-lista'), estado=el('intel-estado'), detalhe=el('intel-detalhe');
    const nomes={critico:'Crítico',atencao:'Atenção',melhoria:'Melhoria'};
    const areas={missoes:'Missões',ponto:'Livro ponto',desempenho:'Desempenho',aprovacoes:'Aprovações',compras:'Compras e consumo',contas:'Contas',sistema:'Sistema'};
    const chave=()=>typeof usuarioAtual!=='undefined'&&usuarioAtual?.id&&empresaAtualId&&perfilAtual?JSON.stringify([usuarioAtual.id,String(empresaAtualId),!!perfilAtual.is_admin,window.permissoesSuiri?.()||[]]):'';
    const fmt=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}):'';
    const criar=(tag,classe,txt)=>{const e=document.createElement(tag);if(classe)e.className=classe;if(txt!=null)e.textContent=txt;return e;};
    const btn=(txt,fn)=>{const b=criar('button','btn-secundario',txt);b.type='button';b.addEventListener('click',fn);return b;};
    const visaoPermitida=m=>m==='empresa'&&(perfilAtual?.is_admin||['tarefas','inspecao','relatorios','ponto','contas','compras','financeiro'].some(p=>window.podeSuiri?.(p)))?'empresa':'pessoal';
    const cache=new Map(), notificados=new Set();
    let sessao='',visao='pessoal',geracao=0,ultima=0,timer,dados=null,bloqueado=false,mostrarOcultos=false,filtro='todos';
    const cacheKey=()=>sessao+'|'+visao;
    function limpar(){clearTimeout(timer);++geracao;sessao='';ultima=0;dados=null;cache.clear();notificados.clear();detalhe.open=false;dadosEl.replaceChildren();lista.replaceChildren();el('intel-historico').replaceChildren();el('intel-historico').hidden=true;estado.textContent='';host.hidden=true;bloqueado=false;filtro='todos';mostrarOcultos=false;}
    const adiado=a=>a.acao==='adiar'&&Date.parse(a.adiado_ate)>Date.now();
    const oculto=a=>a.acao==='dispensar'||adiado(a);
    function evidencia(e){
        if(!e||typeof e!=='object')return '';
        const v=[];
        if(Number.isFinite(e.quantidade))v.push('Registros: '+e.quantidade);
        if(e.prazo)v.push('Prazo: '+fmt(e.prazo));
        if(e.entrada)v.push('Entrada: '+fmt(e.entrada));
        if(Number.isFinite(e.amostras))v.push(e.amostras+' execuções comparáveis');
        if(Number.isFinite(e.mediana_min))v.push('Mediana: '+Number(e.mediana_min).toLocaleString('pt-BR')+' min');
        if(Number.isFinite(e.atual_min))v.push('Duração ativa: '+Number(e.atual_min).toLocaleString('pt-BR')+' min');
        if(Number.isFinite(e.janela_min))v.push('Janela: '+e.janela_min+' min');
        return v.join(' · ');
    }
    function abrir(a){
        // Rotas fixas; nenhuma instrução do servidor é executada como código.
        if(a.rota==='missoes'){window.alternarTelas?.('operacao');el('secao-tarefas')?.scrollIntoView?.({behavior:'smooth'});}
        else if(a.rota==='meu_ponto'){window.alternarTelas?.('operacao');el('cartao-registro-ponto')?.scrollIntoView?.({behavior:'smooth'});}
        else if(a.rota==='aprovacoes'){window.alternarTelas?.('operacao');el('abrir-alertas')?.click();}
        else if(a.rota==='ponto'&&window.podeSuiri?.('ponto'))window.alternarTelas?.('admin');
        else if(a.rota==='compras'&&window.podeSuiri?.('compras'))window.alternarTelas?.('gestao','compras');
        else if(a.rota==='contas'&&window.podeSuiri?.('contas'))window.alternarTelas?.('gestao','pagar');
        else if(a.rota==='consumo'&&['compras','financeiro'].some(p=>window.podeSuiri?.(p))) {window.alternarTelas?.('operacao');el('consumo-revisao-status')?.scrollIntoView?.({behavior:'smooth'});}
        else if(a.rota==='perfil')window.alternarTelas?.('perfil');
        else if(a.rota==='ajustes')window.alternarTelas?.('configuracoes');
    }
    async function decidir(a,acao){
        if(bloqueado||!navigator.onLine||!sessao||chave()!==sessao)return;
        const s=sessao,v=visao;bloqueado=true;render();
        try{
            const r=await cliente.rpc('suiri_inteligente_decidir_v1',{p_alerta:a.id,p_acao:acao});
            if(chave()!==s||visao!==v)return;
            if(r.error||r.data!==true)throw r.error||new Error('Não confirmado');
            if(acao==='revisar')abrir(a);
            await consultar(true);
        }catch(e){if(chave()===s)window.mostrarToast?.('Não foi possível registrar a decisão. Atualize o assistente.','erro');}
        finally{if(chave()===s){bloqueado=false;render();}}
    }
    async function historico(){
        if(!navigator.onLine||!sessao)return;const s=sessao;
        const h=el('intel-historico');h.replaceChildren(criar('p','','Carregando histórico…'));h.hidden=false;
        try{
            const r=await cliente.rpc('suiri_inteligente_historico_v1');
            if(chave()!==s)return;if(r.error||!Array.isArray(r.data))throw Error();
            h.replaceChildren(criar('h5','','Histórico de decisões'));
            for(const x of r.data){const line=criar('p','intel-evidencia',fmt(x.criado_em)+' · '+x.ator+' · '+({revisar:'Revisão aberta',adiar:'Adiada',dispensar:'Dispensada',reativar:'Reativada'}[x.acao]||'Decisão')+' · '+x.titulo);h.append(line);}
            if(!r.data.length)h.append(criar('p','','Nenhuma decisão registrada.'));
        }catch{if(chave()===s)h.replaceChildren(criar('p','','Histórico indisponível.'));}
    }
    async function configurar(){
        if(!navigator.onLine||!dados?.pode_configurar||bloqueado||chave()!==sessao)return;
        const habilitar=!dados.habilitado;
        if(!confirm(habilitar?'Ativar o assistente nesta empresa?':'Desativar as novas recomendações nesta empresa? O histórico será preservado.'))return;
        const s=sessao;bloqueado=true;render();
        try{const r=await cliente.rpc('suiri_configurar_modulo_v1',{p_modulo:'inteligente',p_habilitado:habilitar});if(r.error)throw r.error;if(chave()===s)await consultar(true);}
        catch{if(chave()===s)window.mostrarToast?.('Não foi possível alterar o módulo.','erro');}
        finally{if(chave()===s){bloqueado=false;render();}}
    }
    function render(){
        dadosEl.replaceChildren();lista.replaceChildren();el('intel-historico').hidden=true;
        host.hidden=false;
        if(!dados){estado.textContent=navigator.onLine?'Aguardando análise do servidor.':'Sem conexão e sem recomendações desta sessão.';detalhe.hidden=true;return;}
        estado.textContent=!navigator.onLine?'Offline · recomendações da última consulta: '+fmt(dados.analisado_em):dados.desatualizado?'Análise pendente ou desatualizada · '+(fmt(dados.analisado_em)||'aguardando primeira análise'):'Analisado em '+fmt(dados.analisado_em);
        if(!dados.habilitado){estado.textContent='Assistente desativado nesta empresa.';detalhe.hidden=true;if(dados.pode_configurar){let b=btn('Ativar assistente',configurar);b.disabled=bloqueado||!navigator.onLine;dadosEl.append(b);}return;}
        const todas=Array.isArray(dados.alertas)?dados.alertas.filter(a=>nomes[a.nivel]):[];
        const ativos=todas.filter(a=>!oculto(a));
        for(const [nivel,nome] of Object.entries(nomes)){
            let b=btn('',()=>{filtro=filtro===nivel?'todos':nivel;detalhe.open=true;render();});
            b.className='intel-kpi intel-'+nivel;b.append(criar('strong','',ativos.filter(a=>a.nivel===nivel).length),criar('span','',nome));b.setAttribute('aria-pressed',String(nivel===filtro));dadosEl.append(b);
        }
        detalhe.hidden=false;
        if(dados.resumo)lista.append(criar('p','intel-evidencia','Oportunidades identificadas: hoje '+(dados.resumo.melhorias_hoje??0)+' · nesta semana '+(dados.resumo.melhorias_semana??0)+(dados.aprendido_em?' · aprendizado '+fmt(dados.aprendido_em):'')));
        const opcoes=criar('div','intel-opcoes');opcoes.append(btn('Todas',()=>{filtro='todos';render();}),btn(mostrarOcultos?'Ocultar adiadas e dispensadas':'Ver adiadas e dispensadas',()=>{mostrarOcultos=!mostrarOcultos;render();}));
        let h=btn('Histórico de decisões',historico);h.disabled=!navigator.onLine;opcoes.append(h);
        if(dados.pode_configurar){let b=btn('Desativar assistente',configurar);b.disabled=bloqueado||!navigator.onLine;opcoes.append(b);}
        lista.append(opcoes);
        const itens=(mostrarOcultos?todas:ativos).filter(a=>filtro==='todos'||a.nivel===filtro);
        if(!itens.length)lista.append(criar('p','intel-evidencia',dados.desatualizado?'Ainda não há uma análise atual para este escopo.':'Nenhuma recomendação neste filtro.'));
        for(const a of itens){
            const card=criar('article','intel-item intel-'+a.nivel);
            card.append(criar('span','intel-categoria',nomes[a.nivel]+' · '+(areas[a.area]||'Suíri')),criar('h5','',a.titulo),criar('p','',a.motivo),criar('p','intel-evidencia',evidencia(a.evidencia)),criar('p','intel-sugestao',a.sugestao));
            const actions=criar('div','intel-opcoes');
            if(oculto(a))actions.append(btn('Reativar',()=>decidir(a,'reativar')));
            else actions.append(btn('Revisar',()=>decidir(a,'revisar')),btn('Adiar 2h',()=>decidir(a,'adiar')),btn('Dispensar',()=>decidir(a,'dispensar')));
            for(const b of actions.children)b.disabled=!!(bloqueado||!navigator.onLine||dados.desatualizado);
            card.append(actions);lista.append(card);
        }
        if(todas.length===200)lista.append(criar('p','intel-evidencia','Mostrando até 200 recomendações por visão.'));
    }
    async function consultar(forcar=false){
        const ctx=chave();if(!ctx){limpar();return;}
        if(sessao!==ctx){limpar();sessao=ctx;}
        if(!navigator.onLine){dados=cache.get(cacheKey())||null;render();return;}
        if(!forcar&&Date.now()-ultima<60000)return;
        const serial=++geracao,v=visao;ultima=Date.now();host.hidden=false;
        try{
            const r=await cliente.rpc('suiri_inteligente_listar_v1',{p_visao:v});
            if(serial!==geracao||ctx!==chave()||visao!==v)return;
            if(r.error||!r.data)throw r.error||Error();
            const primeira=!cache.has(cacheKey());dados=r.data;cache.set(cacheKey(),dados);render();
            // Um único aviso em primeiro plano para novas recomendações críticas.
            const novas=(dados.alertas||[]).filter(a=>a.nivel==='critico'&&!oculto(a)&&!notificados.has(a.id));
            for(const a of novas)notificados.add(a.id);
            if(!primeira&&novas.length&&!dados.desatualizado&&!window.suiriPushAtivo?.('inteligente')&&window.suiriAlertaAtivo?.('inteligente')!==false)window.mostrarToast?.('Suíri Inteligente: '+novas.length+' nova(s) recomendação(ões) crítica(s).','erro');
        }catch(e){if(serial!==geracao||ctx!==chave()||visao!==v)return;dados=null;dadosEl.replaceChildren();lista.replaceChildren();detalhe.hidden=true;estado.textContent='Assistente indisponível ou banco ainda não atualizado.';ultima=0;}
    }
    function carregar(modo,forcar=false){
        const ctx=chave();if(!ctx){limpar();return;}
        const v=visaoPermitida(modo);
        if(ctx!==sessao){limpar();sessao=ctx;visao=v;}else if(v!==visao){++geracao;visao=v;ultima=0;dados=cache.get(cacheKey())||null;filtro='todos';mostrarOcultos=false;render();forcar=true;}
        clearTimeout(timer);timer=setTimeout(()=>void consultar(forcar),150);
    }
    el('intel-atualizar').addEventListener('click',()=>void consultar(true));
    window.addEventListener('offline',()=>{if(sessao)void consultar(true);});
    window.addEventListener('online',()=>{if(sessao)void consultar(true);});
    window.suiriInteligente={carregar,limpar};
})();
