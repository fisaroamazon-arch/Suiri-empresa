/* Suíri Inteligente — consulta recomendações do servidor; não executa operações de negócio. */
(() => {
    'use strict';
    const el=id=>document.getElementById(id), host=el('suiri-inteligente');
    if(!host)return;
    const dadosEl=el('intel-dados'), lista=el('intel-lista'), estado=el('intel-estado'), detalhe=el('intel-detalhe');
    const opcoes=el('intel-opcoes'), criticos=el('intel-criticos');
    const nomes={critico:'Crítico',atencao:'Atenção',melhoria:'Melhoria'};
    const areas={missoes:'Missões',ponto:'Livro ponto',desempenho:'Desempenho',aprovacoes:'Aprovações',compras:'Compras e consumo',contas:'Contas',sistema:'Sistema'};
    const chave=()=>typeof usuarioAtual!=='undefined'&&usuarioAtual?.id&&empresaAtualId&&perfilAtual?JSON.stringify([usuarioAtual.id,String(empresaAtualId),!!perfilAtual.is_admin,window.permissoesSuiri?.()||[]]):'';
    const fmt=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}):'';
    const criar=(tag,classe,txt)=>{const e=document.createElement(tag);if(classe)e.className=classe;if(txt!=null)e.textContent=txt;return e;};
    const btn=(txt,fn)=>{const b=criar('button','btn-secundario',txt);b.type='button';b.addEventListener('click',fn);return b;};
    const visaoPermitida=m=>m==='empresa'&&perfilAtual?.is_admin===true?'empresa':'pessoal';
    const cache=new Map(), notificados=new Set();
    let destinoAviso=null;
    let sessao='',visao='pessoal',geracao=0,ultima=0,timer,dados=null,bloqueado=false,mostrarOcultos=false,filtro='todos';
    let limite=1,consultaHistorico=0,ultimaDecisao=null,proximaConsulta;
    const cacheKey=()=>sessao+'|'+visao;
    function limparVisor(){
        ++consultaHistorico;
        criticos.hidden=true;criticos.textContent='';
        dadosEl.replaceChildren();
        lista.replaceChildren();
        opcoes.replaceChildren();
        el('intel-historico').replaceChildren();
        el('intel-historico').hidden=true;
    }
    function limpar(){
        clearTimeout(timer);clearTimeout(proximaConsulta);++geracao;sessao='';ultima=0;dados=null;
        destinoAviso=null;
        cache.clear();notificados.clear();detalhe.open=false;limparVisor();
        estado.textContent='';host.hidden=true;bloqueado=false;filtro='todos';mostrarOcultos=false;limite=1;ultimaDecisao=null;
    }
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
        if(a.rota==='missoes'){
            window.alternarTelas?.('operacao');
            if(!window.filtroTurno?.revisar?.(a.evidencia?.tarefa)){
                el('secao-tarefas')?.scrollIntoView?.({block:'start'});
                if(a.evidencia?.tarefa!=null)window.mostrarToast?.('A missão já não aparece na sua lista. Atualize para conferir.');
            }
        }
        else if(a.rota==='meu_ponto'){window.suiriCentral?.abrirPonto();}
        else if(a.rota==='aprovacoes'){window.suiriCentral?.abrirAprovacoes('missoes');}
        else if(a.rota==='ponto'&&window.podeSuiri?.('ponto')){
            if(a.area==='aprovacoes')window.suiriCentral?.abrirAprovacoes('diarias');
            else window.alternarTelas?.('admin');
        }
        else if(a.rota==='compras'&&window.podeSuiri?.('compras'))window.alternarTelas?.('gestao','compras');
        else if(a.rota==='contas'&&window.podeSuiri?.('contas'))window.suiriCentral?.abrirContas();
        else if(a.rota==='consumo'&&window.podeRevisarConsumoSuiri?.()) {window.alternarTelas?.('central','avisos');el('btn-consumo-pendencias')?.click();}
        else if(a.rota==='perfil')window.alternarTelas?.('perfil');
        else if(a.rota==='ajustes')window.alternarTelas?.('configuracoes','notificacoes');
        else window.mostrarToast?.('Esta área está indisponível para o perfil atual.');
    }
    async function decidir(a,acao){
        if(suspenso()||!sessao||chave()!==sessao||!dados.alertas?.includes(a))return;
        const s=sessao,v=visao;bloqueado=true;render();
        try{
            const r=await cliente.rpc('suiri_inteligente_decidir_v1',{p_alerta:a.id,p_acao:acao});
            if(chave()!==s||visao!==v)return;
            if(r.error||r.data!==true)throw r.error||new Error('Não confirmado');
            ultimaDecisao=['adiar','dispensar'].includes(acao)?a.id:null;
            if(acao==='reativar'){mostrarOcultos=false;filtro='todos';limite=1;}
            if(acao==='revisar')abrir(a);
            await consultar(true);
        }catch(e){if(chave()===s)window.mostrarToast?.('Não foi possível registrar a decisão. Atualize o assistente.','erro');}
        finally{if(chave()===s){bloqueado=false;render();}}
    }
    async function historico(){
        if(perfilAtual?.is_admin!==true||!navigator.onLine||!sessao||chave()!==sessao)return;
        const s=sessao,seq=++consultaHistorico;
        const h=el('intel-historico');h.replaceChildren(criar('p','','Carregando histórico…'));h.hidden=false;
        try{
            const r=await cliente.rpc('suiri_inteligente_historico_v1');
            if(chave()!==s||consultaHistorico!==seq)return;if(r.error||!Array.isArray(r.data))throw Error();
            h.replaceChildren(criar('h5','','Histórico de decisões'));
            for(const x of r.data){const line=criar('p','intel-evidencia',fmt(x.criado_em)+' · '+x.ator+' · '+({revisar:'Revisão aberta',adiar:'Adiada',dispensar:'Dispensada',reativar:'Reativada'}[x.acao]||'Decisão')+' · '+x.titulo);h.append(line);}
            if(!r.data.length)h.append(criar('p','','Nenhuma decisão registrada.'));
        }catch{if(chave()===s&&consultaHistorico===seq)h.replaceChildren(criar('p','','Histórico indisponível.'));}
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
    // A prioridade prevalece sobre o prazo. Sem prazo, conserva-se a ordem do servidor.
    const nivelOrdem={critico:0,atencao:1,melhoria:2};
    const prazo=a=>Number.isFinite(Date.parse(a.evidencia?.prazo))?Date.parse(a.evidencia.prazo):Infinity;
    const ordenar=(a,b)=>nivelOrdem[a.nivel]-nivelOrdem[b.nivel] || prazo(a)-prazo(b);
    const suspenso=()=>bloqueado||!navigator.onLine||!dados?.habilitado||dados.desatualizado;
    const marcas={
        critico:'M10.3 4.1a2 2 0 0 1 3.4 0L22 18.3a1.8 1.8 0 0 1-1.6 2.7H3.6A1.8 1.8 0 0 1 2 18.3Z M12 9v5 M12 17v.1',
        atencao:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2',
        melhoria:'M3 17l6-6 4 4 8-9 M15 6h6v6'
    };
    function icone(nivel){
        const ns='http://www.w3.org/2000/svg';
        const svg=document.createElementNS(ns,'svg');
        svg.setAttribute('viewBox','0 0 24 24');
        svg.setAttribute('aria-hidden','true');
        const linha=document.createElementNS(ns,'path');
        linha.setAttribute('d',marcas[nivel]);
        svg.append(linha);
        return svg;
    }
    function pintarAlerta(a){
        const card=criar('article','intel-item intel-'+a.nivel);
        card.dataset.alerta=a.id;
        const area=areas[a.area]||'Suíri';
        const marcador=adiado(a)?'Adiado até '+fmt(a.adiado_ate):oculto(a)?'Dispensado':nomes[a.nivel];
        const identificacao=criar('div','intel-linha');
        identificacao.append(criar('span','intel-categoria',marcador+' · '+area));
        identificacao.firstElementChild.prepend(icone(a.nivel));
        const vencimento=prazo(a);
        const missao=a.rota==='missoes'?window.filtroTurno?.missaoVisivel?.(a.evidencia?.tarefa):null;
        const tarefa=missao?.titulo;
        const qtd=a.evidencia?.quantidade;
        if(Number.isFinite(vencimento)){
            const dataPrazo=fmt(a.evidencia.prazo);
            const hoje=fmt(new Date()).split(',')[0];
            const curto=dataPrazo.startsWith(hoje)?dataPrazo.slice(-5):dataPrazo;
            identificacao.append(criar('span','intel-prazo','Prazo '+curto));
        }else if(Number.isFinite(qtd)&&!tarefa){
            identificacao.append(criar('span','intel-prazo',qtd+(qtd===1?' registro':' registros')));
        }
        card.append(identificacao,criar('h5','',tarefa||a.titulo));
        if(tarefa){
            let descricao=a.titulo;
            if(Number.isFinite(vencimento)&&vencimento<Date.now()&&navigator.onLine&&!dados.desatualizado){
                const min=Math.floor((Date.now()-vencimento)/60000);
                const tempo=min>=60?Math.floor(min/60)+' h '+min%60+' min':min?min+' min':'menos de 1 min';
                descricao='Atraso de '+tempo;
                if(missao.estado)descricao+=' · '+missao.estado;
            }
            card.append(criar('p','intel-motivo',descricao));
        }
        else if(a.motivo)card.append(criar('p','intel-motivo',a.motivo));
        const info=evidencia(a.evidencia);
        if(info||a.sugestao||(tarefa&&a.motivo)){
            const mais=criar('details','intel-contexto');
            mais.append(criar('summary','','Ver detalhes'));
            if(tarefa&&a.motivo)mais.append(criar('p','',a.motivo));
            if(info)mais.append(criar('p','intel-evidencia',info));
            if(a.sugestao)mais.append(criar('p','intel-sugestao',a.sugestao));
            card.append(mais);
        }
        const acoes=criar('div','intel-opcoes');
        if(oculto(a))acoes.append(btn('Reativar',()=>decidir(a,'reativar')));
        else acoes.append(btn('Revisar',()=>decidir(a,'revisar')),btn('Adiar 2h',()=>decidir(a,'adiar')),btn('Dispensar',()=>decidir(a,'dispensar')));
        for(const b of acoes.children){
            b.disabled=!!suspenso();
            b.setAttribute('aria-label',b.textContent+' · '+(tarefa||a.titulo));
        }
        card.append(acoes);
        return card;
    }
    function escolher(nivel='todos',ocultos=false){
        ultimaDecisao=null;
        filtro=nivel;
        mostrarOcultos=ocultos;
        limite=1;
        render();
        const destino=ocultos?lista.querySelector('button'):dadosEl.querySelector('[aria-pressed=true]')||dadosEl.querySelector('button');
        destino?.focus({preventScroll:true});
        if(ocultos)dadosEl.scrollIntoView?.({block:'nearest'});
    }
    function render(){
        limparVisor();
        host.hidden=false;
        estado.toggleAttribute('data-aviso',!navigator.onLine||!!dados?.desatualizado);
        if(!dados){
            estado.textContent=navigator.onLine?'Aguardando análise do servidor.':'Sem conexão e sem recomendações desta sessão.';
            detalhe.hidden=true;
            return;
        }
        const data=fmt(dados.analisado_em);
        const diaAtual=fmt(new Date()).split(',')[0];
        estado.textContent=!navigator.onLine?'Offline · última consulta '+data:
            dados.desatualizado?'Análise pendente · '+(data||'aguardando atualização'):
            data.startsWith(diaAtual)?'Análise às '+data.slice(-5):data?'Análise de '+data:'Análise sem horário';
        if(!dados.habilitado){
            estado.textContent='Assistente desativado nesta empresa.';
            detalhe.hidden=true;
            if(dados.pode_configurar){
                const b=btn('Ativar assistente',configurar);
                b.disabled=bloqueado||!navigator.onLine;
                lista.append(b);
            }
            return;
        }
        const todas=Array.isArray(dados.alertas)?dados.alertas.filter(a=>a&&Object.hasOwn(nomes,a.nivel)):[];
        const ativos=todas.filter(a=>!oculto(a)), guardados=todas.filter(oculto);
        const urgentes=ativos.filter(a=>a.nivel==='critico').length;
        if(urgentes&&navigator.onLine&&!dados.desatualizado){
            criticos.hidden=false;
            criticos.textContent=urgentes+(urgentes===1?' crítico':' críticos');
        }
        if(mostrarOcultos&&!guardados.length)mostrarOcultos=false;
        for(const [nivel,nome] of Object.entries(nomes)){
            const b=btn('',()=>escolher(filtro===nivel?'todos':nivel));
            const n=ativos.filter(a=>a.nivel===nivel).length;
            b.className='intel-kpi intel-'+nivel;
            if(nivel==='critico'&&n>0&&!criticos.hidden)b.classList.add('intel-urgente');
            b.append(criar('strong','',n),criar('span','',nome));
            b.setAttribute('aria-pressed',String(nivel===filtro));
            b.setAttribute('aria-controls','intel-lista');
            dadosEl.append(b);
        }
        const recente=guardados.find(a=>a.id===ultimaDecisao);
        if(recente&&!mostrarOcultos){
            const aviso=criar('div','intel-retorno');
            const mensagem=adiado(recente)?'Adiado até '+fmt(recente.adiado_ate).slice(-5):'Alerta dispensado';
            const desfazer=btn('Desfazer',()=>decidir(recente,'reativar'));
            desfazer.disabled=!!suspenso();
            aviso.append(criar('span','',mensagem),desfazer);
            aviso.setAttribute('role','status');
            lista.append(aviso);
        }
        if(mostrarOcultos||filtro!=='todos'){
            const faixa=criar('div','intel-filtro');
            faixa.append(criar('strong','',mostrarOcultos?'Adiados e dispensados':nomes[filtro]),btn('Ver todos os ativos',()=>escolher()));
            lista.append(faixa);
        }
        const itens=(mostrarOcultos?guardados:ativos).filter(a=>filtro==='todos'||a.nivel===filtro).sort(ordenar);
        if(!itens.length)lista.append(criar('p','intel-vazio',
            dados.desatualizado?'Aguardando uma análise atualizada.':filtro!=='todos'?'Nenhum alerta neste nível.':
            !navigator.onLine?'Nenhum alerta ativo na última consulta.':'Nenhum alerta ativo.'));
        for(const a of itens.slice(0,limite))lista.append(pintarAlerta(a));
        if(itens.length>1){
            const linha=criar('div','intel-paginas');
            if(limite<itens.length){
                const n=Math.min(5,itens.length-limite);
                const proximo=btn('Ver mais '+n,()=>{
                    const pos=limite;
                    limite+=n;
                    render();
                    lista.querySelectorAll('article')[pos]?.querySelector('summary,button')?.focus({preventScroll:true});
                });
                linha.append(proximo);
            }
            if(limite>1)linha.append(btn('Recolher',()=>{limite=1;render();dadosEl.scrollIntoView?.({block:'nearest'});}));
            lista.append(linha);
        }
        detalhe.hidden=false;
        if(dados.resumo)opcoes.append(criar('p','intel-evidencia','Melhorias identificadas · hoje '+(dados.resumo.melhorias_hoje??0)+' · nesta semana '+(dados.resumo.melhorias_semana??0)+(dados.aprendido_em?' · aprendizado '+fmt(dados.aprendido_em):'')));
        if(todas.length===200)opcoes.append(criar('p','intel-evidencia','Até 200 recomendações por visão.'));
        if(guardados.length)opcoes.append(btn(mostrarOcultos?'Voltar aos ativos':'Adiados e dispensados ('+guardados.length+')',()=>escolher('todos',!mostrarOcultos)));
        const h=btn('Histórico de decisões',historico);
        h.disabled=!navigator.onLine;
        if(perfilAtual?.is_admin===true)opcoes.append(h);
        if(dados.pode_configurar){
            const b=btn('Desativar assistente',configurar);
            b.disabled=bloqueado||!navigator.onLine;
            opcoes.append(b);
        }
    }
    // Mantém os alertas da Central visível em dia sem repetir as consultas dos gráficos.
    function reagendar(){
        clearTimeout(proximaConsulta);
        if(!sessao||!navigator.onLine)return;
        proximaConsulta=setTimeout(()=>{
            proximaConsulta=null;
            const central=el('conteudo-central');
            if(!sessao||!navigator.onLine||document.hidden||!central||central.closest('.oculto,[hidden]'))return;
            if(sessao!==chave()){limpar();window.suiriCentral?.carregar(true);return;}
            if(bloqueado){reagendar();return;}
            void consultar(true,true);
        },60000);
    }
    async function consultar(forcar=false,automatica=false){
        const ctx=chave();if(!ctx){limpar();return;}
        if(sessao!==ctx){limpar();sessao=ctx;visao=visaoPermitida(visao);}
        if(!navigator.onLine){++geracao;dados=cache.get(cacheKey())||null;render();return;}
        if(!forcar&&Date.now()-ultima<60000){if(!proximaConsulta)reagendar();return;}
        clearTimeout(proximaConsulta);proximaConsulta=null;
        const serial=++geracao,v=visao;ultima=Date.now();host.hidden=false;
        try{
            const r=await cliente.rpc('suiri_inteligente_listar_v1',{p_visao:v});
            if(serial!==geracao||ctx!==chave()||visao!==v)return;
            if(r.error||!r.data)throw r.error||Error();
            if(v==='empresa'&&(r.data.pode_configurar!==true||perfilAtual?.is_admin!==true)){limpar();return;}
            const primeira=!cache.has(cacheKey());
            const abertos=new Set([...lista.querySelectorAll('.intel-contexto[open]')].map(e=>e.closest('article').dataset.alerta));
            const manterHistorico=automatica&&detalhe.open&&!el('intel-historico').hidden;
            dados=r.data;cache.set(cacheKey(),dados);render();
            for(const card of lista.querySelectorAll('article[data-alerta]')){
                if(abertos.has(card.dataset.alerta)&&card.querySelector('details'))card.querySelector('details').open=true;
            }
            if(manterHistorico&&dados.habilitado)void historico();
            if(destinoAviso?.visao===v&&destinoAviso.sessao===ctx){
                const {id}=destinoAviso;
                destinoAviso=null;
                const pos=(dados.alertas||[]).filter(a=>a.nivel==='critico'&&!oculto(a)).sort(ordenar).findIndex(a=>a.id===id);
                if(pos>=0&&dados.habilitado&&!dados.desatualizado){
                    filtro='critico';mostrarOcultos=false;limite=pos+1;ultimaDecisao=null;render();
                    const item=[...lista.querySelectorAll('article')].find(c=>c.dataset.alerta===id);
                    const contexto=item?.querySelector('details');
                    if(contexto)contexto.open=true;
                    item?.scrollIntoView?.({block:'center'});
                }else window.mostrarToast?.('Esse alerta não está mais ativo. Confira a análise atual.');
            }
            if (window.registrarAlertasInteligentesSuiri) {
                window.registrarAlertasInteligentesSuiri(v, dados);
                return;
            }
            // Compatibilidade com versões anteriores da central.
            const novas=dados.habilitado&&!dados.desatualizado&&Array.isArray(dados.alertas)?dados.alertas.filter(a=>a?.nivel==='critico'&&!oculto(a)&&!notificados.has(a.id)):[];
            for(const a of novas)notificados.add(a.id);
            if(!primeira&&novas.length&&!dados.desatualizado&&!window.suiriPushAtivo?.('inteligente')&&window.suiriAlertaAtivo?.('inteligente')!==false)window.mostrarToast?.('Suíri Inteligente: '+novas.length+' nova(s) recomendação(ões) crítica(s).','erro');
        }catch(e){if(serial!==geracao||ctx!==chave()||visao!==v)return;dados=null;limparVisor();detalhe.hidden=true;estado.textContent='Assistente indisponível ou banco ainda não atualizado.';ultima=0;}
        finally{if(serial===geracao&&ctx===chave())reagendar();}
    }
    function carregar(modo,forcar=false){
        const ctx=chave();if(!ctx){limpar();return;}
        if(window.suiriConfig?.ambiente==='demo'){
            // A base local não contém recomendações nem histórico do servidor.
            limpar();
            detalhe.hidden=true;
            estado.removeAttribute('data-aviso');
            estado.textContent='Na conta online, o assistente analisa a jornada e as missões. Na demonstração, acompanhe os dados de exemplo no painel abaixo.';
            host.hidden=false;
            return;
        }
        const v=visaoPermitida(modo);
        if(ctx!==sessao){limpar();sessao=ctx;visao=v;}else if(v!==visao){++geracao;visao=v;ultima=0;dados=cache.get(cacheKey())||null;filtro='todos';mostrarOcultos=false;limite=1;ultimaDecisao=null;detalhe.open=false;render();forcar=true;}
        clearTimeout(timer);timer=setTimeout(()=>void consultar(forcar),150);
    }
    window.addEventListener('offline',()=>{if(sessao)void consultar(true);});
    window.addEventListener('online',()=>{if(sessao)void consultar(true);});
    // Ao retornar das aprovações, um filtro anterior não encobre uma urgência.
    function priorizar(){
        if(!dados || chave()!==sessao || criticos.hidden)return;
        filtro='todos';mostrarOcultos=false;limite=1;ultimaDecisao=null;
        detalhe.open=false;
        render();
    }
    function verAviso(modo,id){
        carregar(modo,true);
        destinoAviso={visao:visaoPermitida(modo),sessao:chave(),id};
    }
    window.suiriInteligente={carregar,limpar,priorizar,verAviso};
})();
