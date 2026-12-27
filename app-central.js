/* Central de comando: dados reais, escopo por sessão e permissões. */
(() => {
    'use strict';
    const el = id => document.getElementById(id);
    const painel = el('suiri-central'), pagina=el('conteudo-central');
    if (!painel) return;
    const fmt = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
    const dia = (date = new Date()) => fmt.format(date);
    const somarDia = (iso,n) => new Date(Date.parse(iso+'T12:00:00Z')+86400000*n).toISOString().slice(0,10);
    const limite = iso => new Date(iso+'T00:00:00-03:00').toISOString();
    const tem = chave => window.podeSuiri?.(chave) === true;
    const any = chaves => chaves.some(tem);
    const gestao = () => any(['inspecao','relatorios','tarefas','ponto','contas','compras','financeiro']);
    const ids = t => [...new Set([t.assumido_por,...(Array.isArray(t.ajudantes) ? t.ajudantes : [])].filter(Boolean))];
    const concluidas = (atuais, arquivo, f, uid) => {
        const unicas = new Map();
        for (const t of [...atuais,...arquivo.map(h=>({...h.registro,hora_fim:h.registro?.hora_fim || h.concluida_em}))]) {
            if (!t.id || !Number.isFinite(Date.parse(t.hora_fim)) || (uid && !ids(t).includes(uid))) continue;
            const d = dia(new Date(t.hora_fim));
            if (d >= f.inicio && d <= f.fim) unicas.set(t.id+'|'+Date.parse(t.hora_fim),t);
        }
        return [...unicas.values()].sort((a,b)=>Date.parse(b.hora_fim)-Date.parse(a.hora_fim));
    };
    const intervalo = (modo, hoje, inicio, fim) => {
        if (modo === 'semana') return {inicio:somarDia(hoje,-((new Date(hoje+'T12:00:00Z').getUTCDay()+6)%7)),fim:hoje};
        if (modo === 'mes') return {inicio:hoje.slice(0,7)+'-01',fim:hoje};
        if (modo === 'ano') return {inicio:hoje.slice(0,4)+'-01-01',fim:hoje};
        if (modo === 'personalizado') return {inicio,fim};
        return {inicio:hoje,fim:hoje};
    };
    function tempoFechado(p, f) {
        const a=Date.parse(p.horario_entrada), b=Date.parse(p.horario_saida);
        if (!Number.isFinite(a) || !Number.isFinite(b) || b<=a) return 0;
        const i=Math.max(a, Date.parse(limite(f.inicio))), j=Math.min(b,Date.parse(limite(somarDia(f.fim,1))));
        if (j<=i) return 0;
        let descanso=0, ate=i;
        for (const [x,y] of (Array.isArray(p.suiri_descansos)?p.suiri_descansos:[]).map(s=>[Math.max(i,Date.parse(s.inicio)),Math.min(j,s.fim?Date.parse(s.fim):j)]).filter(([x,y])=>y>x).sort((a,b)=>a[0]-b[0])) {
            descanso+=Math.max(0,y-Math.max(x,ate)); ate=Math.max(ate,y);
        }
        return Math.max(0,j-i-descanso);
    }
    const duracao = ms => { const min=Math.floor(ms/60000); return Math.floor(min/60)+'h '+String(min%60).padStart(2,'0')+'min'; };
    const dataCurta = iso => iso.slice(8,10)+'/'+iso.slice(5,7);
    // A contagem usa as mesmas decisões do mural e da revisão de consumo.
    // Um retorno indisponível fica sem número em vez de parecer uma fila vazia.
    const fila = el('pendencias-equipe'), mural = el('secao-quadro-avisos');
    const botoesFila = [...fila.querySelectorAll('[data-pendencia]')];
    const todas = el('pendencias-todas');
    const escopoFila = () => JSON.stringify([usuarioAtual?.id, empresaAtualId,
        !!window.podeSuiri('tarefas'), !!window.podeSuiri('ponto'), !!window.podeRevisarConsumoSuiri?.(),
        !!(perfilAtual?.is_admin || perfilAtual?.is_gerente || perfilAtual?.is_socio)]);
    const podeVerFila = tipo => {
        if (!usuarioAtual?.id || !empresaAtualId || !perfilAtual) return false;
        if (tipo === 'missoes') return window.podeSuiri('tarefas');
        if (tipo === 'diarias') return window.podeSuiri('ponto') &&
            !!(perfilAtual.is_admin || perfilAtual.is_gerente || perfilAtual.is_socio);
        return !!window.podeRevisarConsumoSuiri?.();
    };
    const categoriasFila = ['missoes','diarias','consumos'];
    let chaveFila, filtroFila = '', quantidades = {};
    function prepararFila() {
        const atual = escopoFila();
        if (atual === chaveFila) return;
        chaveFila = atual;
        filtroFila = '';
        quantidades = {};
        mural.hidden = true;
        el('lista-avisos').replaceChildren();
    }
    function exibirFila() {
        const permitidas = categoriasFila.filter(podeVerFila);
        fila.hidden = !permitidas.length;
        el('pendencias-titulo').textContent = fila.hidden ? 'Avisos' : 'Pendências';
        for (const b of botoesFila) {
            const tipo = b.dataset.pendencia;
            b.hidden = !permitidas.includes(tipo);
            b.setAttribute('aria-pressed',String(filtroFila === tipo));
            b.querySelector('span').textContent = quantidades[tipo] ?? '—';
        }
        const consumo = el('central-aprovacoes-consumo');
        consumo.classList.toggle('oculto', !permitidas.includes('consumos'));
        el('central-aprovacoes-contador').textContent = quantidades.consumos ?? '—';
        const cards = [...el('lista-avisos').children];
        for (const card of cards) card.hidden = !!filtroFila && card.dataset.revisao !== filtroFila;
        const visiveis = cards.filter(c=>!c.hidden).length;
        mural.hidden = !visiveis;
        el('mural-contador').textContent = visiveis || '';
        todas.hidden = !filtroFila;
        const indisponivel = permitidas.some(t=>quantidades[t] == null);
        const total = permitidas.reduce((n,t)=>n+(quantidades[t] || 0),0);
        el('pendencias-estado').textContent = !navigator.onLine ? 'Sem conexão. Confira os dados ao reconectar.'
            : filtroFila ? (filtroFila === 'missoes' ? 'Missões para revisar' : 'Diárias para revisar')
            : indisponivel ? 'Contagem incompleta. Atualize para conferir.'
            : total === 0 ? 'Tudo revisado.' : total === 1 ? '1 decisão pendente' : total + ' decisões pendentes';
        el('central-mural-vazio').textContent = filtroFila ? 'Nenhuma pendência deste tipo.'
            : quantidades.missoes == null ? 'Mural indisponível. Tente atualizar.' : 'Nenhum aviso disponível.';
    }
    function filtrarFila(tipo) {
        prepararFila();
        filtroFila = tipo && podeVerFila(tipo) && tipo !== filtroFila ? tipo : '';
        if (filtroFila) mural.open = true;
        exibirFila();
    }
    botoesFila.forEach(b=>b.addEventListener('click',()=>filtrarFila(b.dataset.pendencia)));
    todas.onclick = ()=>filtrarFila('');
    window.pendenciasSuiri = {
        permitido:()=>categoriasFila.some(podeVerFila),
        mural:ok=>{
            prepararFila();
            for (const tipo of ['missoes','diarias']) {
                quantidades[tipo] = ok ? [...el('lista-avisos').children].filter(c=>c.dataset.revisao === tipo).length : null;
            }
            exibirFila();
        },
        preparar:prepararFila,
        consumos:n=>{
            prepararFila();
            quantidades.consumos = n;
            exibirFila();
        },
        limpar:()=>{
            chaveFila = null;
            filtroFila = '';
            quantidades = {};
            el('lista-avisos').replaceChildren();
            mural.hidden = fila.hidden = true;
        }
    };

    const status = el('suiri-central-status'), corpo=el('suiri-central-dados'), period=el('suiri-central-periodo');
    // Os seletores ficam montados durante as consultas para manter o foco e a seleção.
    const controles=el('central-periodo-controles');
    const aoVivo=document.createElement('div'), resumo=document.createElement('div');
    aoVivo.className='central-grid central-vivo';
    resumo.className='central-historico';
    function zerarIndicadores(){
        aoVivo.replaceChildren();
        resumo.replaceChildren();
    }
    function desmontarIndicadores(){
        zerarIndicadores();
        corpo.after(controles);
        corpo.replaceChildren();
    }
    function abrirPonto(){
        window.alternarTelas('operacao');
        const cartao=el('cartao-registro-ponto');
        if(!cartao || cartao.closest('main.oculto') || cartao.classList.contains('oculto'))return;
        cartao.open=true;
        cartao.querySelector('summary')?.focus({preventScroll:true});
        cartao.scrollIntoView?.({block:'center'});
    }
    function abrirContas(){
        if(!tem('contas'))return;
        window.alternarTelas('gestao','pagar');
        window.filtrarContasHojeGestao?.();
    }
    function abrirAprovacoes(tipo){
        window.alternarTelas('central','avisos');
        if (tipo && podeVerFila(tipo)) filtrarFila(tipo);
        else mural.open=true;
    }
    // Mesmo critério do assistente: execução sem pausa, prazo ajustado ou limite da jornada.
    function atrasada(t,agora){
        if(t.status!=='em_andamento'||t.suiri_pausa_inicio)return false;
        const prazo=Date.parse(t.suiri_prazo_execucao)+Math.max(0,Number(t.suiri_pausa_total_ms)||0);
        if(prazo<agora)return true;
        const inicio=Date.parse(t.suiri_pontos_inicio||t.hora_inicio);
        if(!t.horario_limite_alerta||!Number.isFinite(inicio))return false;
        const horaInicio=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(inicio);
        const hora=String(t.horario_limite_alerta).slice(0,8);
        const previsto=String(t.suiri_inicio_previsto||'').slice(0,8);
        const proximoDia=previsto&&hora<previsto&&horaInicio>=previsto;
        const data=somarDia(dia(new Date(inicio)),proximoDia?1:0);
        return Date.parse(data+'T'+hora+'-03:00')<agora;
    }
    function abrirMissoes(tipo,pessoal){
        const titulos={pendente:'Pendentes',em_andamento:'Em execução',atrasadas:'Atrasadas',aguardando_aprovacao:'Em aprovação'};
        const uid=usuarioAtual.id;
        window.alternarTelas('operacao');
        window.filtroTurno?.porSituacao(titulos[tipo],t=>{
            if(pessoal && !ids(t).includes(uid) && t.destinado_a!==uid)return false;
            if(tipo==='atrasadas')return atrasada(t,Date.now());
            return t.status===tipo;
        });
        el('secao-tarefas')?.scrollIntoView?.({block:'start'});
    }
    pagina.querySelectorAll('[data-central-secao]').forEach(b=>b.addEventListener('click',()=>abrirSecao(b.dataset.centralSecao)));
    el('central-abrir-notificacoes').addEventListener('click',()=>el('abrir-alertas')?.click());
    let sessao='', modo='pessoal', sequencia=0, timer, ultima=0, ultimaVisao='', ultimoModo='', ultimaEmpresa='', secao='resumo';
    const emFoco=()=>pagina&&!pagina.classList.contains('oculto')&&secao==='resumo';
    function abrirSecao(alvo='resumo'){
        if(alvo==='resumo'&&secao!=='resumo')window.suiriInteligente?.priorizar?.();
        secao=['resumo','avisos','solicitacoes'].includes(alvo)?alvo:'resumo';
        for(const b of pagina.querySelectorAll('[data-central-secao]')){
            const ativa=b.dataset.centralSecao===secao;
            b.setAttribute('aria-pressed',String(ativa));el(b.getAttribute('aria-controls')).hidden=!ativa;
        }
        if(secao!=='resumo')agendar();
        if(secao==='resumo') agendar(true);
        else if(secao==='avisos'){filtrarFila('');window.carregarAvisos?.();window.atualizarConsumoSuiri?.();}
        else {window.atualizarConsumoSuiri?.(true);window.carregarPedidosCompra?.();}
    }
    const contexto = () => typeof usuarioAtual !== 'undefined' && usuarioAtual?.id && empresaAtualId && perfilAtual ? JSON.stringify([usuarioAtual.id,empresaAtualId,!!perfilAtual.is_admin,[...(window.permissoesSuiri?.()||[])].sort(), perfilAtual.suiri_participa_missoes!==false]) : '';
    async function linhas(q) {
        const {data,error}=await window.todosRegistrosSuiri(q);
        if (error) throw error; return data || [];
    }
    const criar = (tag,classe,txt) => {const n=document.createElement(tag); if(classe)n.className=classe;if(txt!=null)n.textContent=txt;return n;};
    // Evidências offline: consulta explícita e revisão, sem alterar os registros oficiais.
    const demonstracaoLocal=window.suiriConfig?.ambiente==='demo';
    const offlineBtn=criar('button','btn-secundario',demonstracaoLocal?'Como funciona o modo offline':'Registros offline');
    offlineBtn.type='button';offlineBtn.id='suiri-central-offline';el('central-agora').append(offlineBtn);
    const offlineDialog=criar('dialog','');offlineDialog.id='suiri-eventos-offline';
    offlineDialog.setAttribute('aria-labelledby','suiri-eventos-offline-titulo');
    offlineDialog.style.cssText='width:min(92vw,640px);max-height:85vh;overflow:auto;border:1px solid var(--borda,#9bb9ba);border-radius:18px;padding:20px;color:inherit;background:var(--card,#f4fafa)';
    const offlineTitle=criar('h2','','Registros offline');offlineTitle.id='suiri-eventos-offline-titulo';
    const offlineInfo=criar('p','','Os horários são declarados no aparelho. A conferência individual não altera registros oficiais. Em Conciliação diária, o administrador pode confirmar uma jornada elegível.');
    const offlineControls=criar('div','');offlineControls.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin:12px 0';
    const offlineStatus=criar('p','','');offlineStatus.setAttribute('role','status');
    const offlineBody=criar('div','');
    const action=(label,fn)=>{const b=criar('button','btn-secundario',label);b.type='button';b.addEventListener('click',fn);return b;};
    let offlineSeq=0, offlineEquipe=false, offlinePendentes=true, offlineModo='evidencias', offlinePerfil=null;
    const offlineClose=action('Fechar',()=>offlineDialog.close());
    const offlineTeam=action('Ver equipe',()=>{offlineEquipe=!offlineEquipe;offlinePerfil=null;void offlineLoad();});
    const offlineFilter=action('Ver todas',()=>{offlinePendentes=!offlinePendentes;void offlineLoad();});
    const offlineModoBtn=action('Conciliação diária',()=>{
        offlineModo=offlineModo==='evidencias'?'jornadas':'evidencias';offlinePerfil=null;void offlineLoad();
    });
    const offlineDia=criar('input','');offlineDia.type='date';offlineDia.setAttribute('aria-label','Dia da conciliação');
    offlineDia.addEventListener('change',()=>{offlinePerfil=null;void offlineLoad();});
    offlineDia.hidden=true;
    offlineControls.append(offlineModoBtn,offlineTeam,offlineFilter,offlineDia,action('Atualizar',()=>void offlineLoad()),offlineClose);
    if(demonstracaoLocal){
        offlineTitle.textContent='Modo offline na demonstração';
        offlineInfo.textContent='O ponto e as missões de exemplo ficam neste aparelho. A demonstração não envia registros para a empresa. Em uma conta real, os registros offline podem ser conferidos após a sincronização.';
        offlineDialog.append(offlineTitle,offlineInfo,offlineClose);
    }else{
        offlineDialog.append(offlineTitle,offlineInfo,offlineControls,offlineStatus,offlineBody);
    }
    document.body.append(offlineDialog);
    const offlineDate=v=>Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'medium',timeZone:'America/Sao_Paulo'}).format(new Date(v)):'Indisponível';
    const offlineLabels={ponto_entrada:'Entrada',ponto_saida:'Saída',ponto_pausa:'Pausa da jornada',ponto_retorno:'Retorno da jornada',missao_inicio:'Início da missão',missao_apoio_inicio:'Início do apoio',missao_apoio_fim:'Confirmação do apoio',missao_fim:'Conclusão da missão',missao_pausa:'Pausa da missão',missao_retorno:'Retorno da missão',subtarefa_concluir:'Subtarefa concluída'};
    const offlineStates={pendente:'Aguardando conferência',conferido:'Evidência conferida',recusado:'Evidência recusada'};
    function offlineClear(){++offlineSeq;offlineBody.replaceChildren();offlineStatus.textContent='';offlineEquipe=false;offlinePendentes=true;offlineModo='evidencias';offlinePerfil=null;if(offlineDialog.open)offlineDialog.close();}
    offlineDialog.addEventListener('close',()=>{++offlineSeq;offlineBody.replaceChildren();offlineStatus.textContent='';});
    offlineBtn.addEventListener('click',()=>{
        if(!contexto())return;
        if(demonstracaoLocal){offlineDialog.showModal();return;}
        offlineEquipe=false;offlinePendentes=true;offlineModo='evidencias';offlinePerfil=null;offlineDia.max=dia();offlineDia.value=dia();offlineDialog.showModal();void offlineLoad();});
    async function offlineLoad(){
        const ctx=contexto(), chamada=++offlineSeq;
        if(demonstracaoLocal||!ctx||!offlineDialog.open)return;
        const admin=!!perfilAtual.is_admin;offlineEquipe=admin&&offlineEquipe;
        offlineTeam.hidden=!admin;offlineTeam.textContent=offlineEquipe?'Meus registros':'Ver equipe';
        offlineModoBtn.textContent=offlineModo==='evidencias'?'Conciliação diária':'Ver evidências';
        offlineFilter.hidden=offlineModo!=='evidencias';
        offlineDia.hidden=offlineModo!=='jornadas';offlineDia.max=dia();
        offlineFilter.textContent=offlinePendentes?'Ver todos':'Só pendentes';
        offlineBody.replaceChildren();offlineStatus.textContent='Consultando registros…';
        const atual=()=>offlineDialog.open&&chamada===offlineSeq&&contexto()===ctx;
        if(offlineModo==='jornadas'){
            await carregarConciliacao(atual,admin);return;
        }
        try{
            const r=await cliente.rpc('suiri_listar_eventos_offline_v1',{p_equipe:offlineEquipe,p_pendentes:offlinePendentes});
            if(!atual())return;
            if(r.error||!Array.isArray(r.data))throw Error();
            offlineStatus.textContent=r.data.length?(r.data.length===200?'Primeiros 200 registros · ':'')+(offlineEquipe?'Equipe':'Meus registros')+' · ordem de horário declarado':'Nenhum registro neste filtro.';
            for(const reg of r.data){
                const info=reg.evento||{},card=criar('article','central-grupo');
                card.append(criar('h3','',offlineLabels[info.tipo]||'Ação offline'),criar('strong','',info.descricao||'Registro'),criar('p','',reg.nome||'Funcionário'),
                    criar('p','','Ocorrido (declarado): '+offlineDate(reg.ocorrido_em)),criar('p','','Recebido: '+offlineDate(reg.recebido_em)),criar('p','',offlineStates[reg.estado]||'Estado desconhecido'));
                const avisos=[reg.relogio_suspeito?'Relógio não confirmado':null,!reg.referencia_atual?'Referência não confirmada':null,reg.possivel_conflito?'Possível conflito entre funcionários':null].filter(Boolean);
                if(avisos.length)card.append(criar('strong','',avisos.join(' · ')));
                if(reg.gps_selo)card.append(criar('p','',gpsTexto(reg.gps_selo)));
                if(reg.motivo)card.append(criar('p','','Justificativa: '+reg.motivo));
                if(admin&&offlineEquipe&&reg.estado==='pendente'){
                    const review=criar('div','');
                    const escolher=estado=>{
                        const motivo=criar('textarea','');motivo.placeholder='Justificativa obrigatória';motivo.setAttribute('aria-label','Justificativa');motivo.maxLength=400;
                        const feedback=criar('p','','');feedback.setAttribute('role','status');
                        const confirmar=action(estado==='conferido'?'Confirmar conferência':'Confirmar recusa',async()=>{
                            if(!atual()||motivo.value.trim().length<5){feedback.textContent='Informe pelo menos 5 caracteres.';return;}
                            confirmar.disabled=true;
                            try{
                                const rr=await cliente.rpc('suiri_revisar_evento_offline_v1',{p_perfil:reg.perfil_id,p_id:reg.id,p_estado:estado,p_motivo:motivo.value.trim()});
                                if(!atual())return;
                                if(rr.error||rr.data!==true)throw Error();
                                void offlineLoad();
                            }catch{if(atual()){feedback.textContent='Não foi possível registrar a revisão. Atualize e tente novamente.';confirmar.disabled=false;}}
                        });
                        review.replaceChildren(motivo,confirmar,action('Cancelar',()=>review.replaceChildren()),feedback);
                    };
                    card.append(action('Conferir evidência',()=>escolher('conferido')),action('Recusar',()=>escolher('recusado')),review);
                }
                offlineBody.append(card);
            }
        }catch{if(atual())offlineStatus.textContent='Consulta indisponível. Confira a conexão e se o módulo foi habilitado no servidor.';}
    }
    const problemasOffline={
        ordem_ou_lotes:'Mais de uma cópia ou ordem inconsistente',evidencia_recusada:'Há evidência recusada',
        relogio:'Relógio ou horário não confirmado',referencia:'O registro de origem não é compatível',
        sequencia:'Sequência de ponto inválida',jornada_incompleta:'Entrada e saída completas necessárias',
        jornada_sem_tempo:'Jornada sem tempo válido',lote_incompleto_ou_multidia:'Faltam registros ou a jornada atravessa dias',
        perfil_ou_contrato:'Perfil dispensado ou contrato exige outro fluxo',gps_ausente:'Localização indisponível, imprecisa ou regra alterada',
        folha_fechada:'Já existe fechamento de pagamento no período',ponto_existente:'Já existe registro oficial ou sobreposição de turno',
        ja_conciliado:'Jornada já conciliada',missao_ausente:'Missão não encontrada',
        missao_alterada:'A missão já mudou ou não aceita este fluxo',evidencia_missao:'Evidência de missão inconsistente',
        sequencia_missao:'Sequência de missão inválida',missao_incompleta:'Execução incompleta',checklist:'Checklist não comprovado',
        conflito_equipe:'Possível conflito: mais de uma pessoa registrou esta missão',
        fora_jornada:'Atividade declarada fora da jornada',
        versao_missao:'Definição da missão mudou ou não foi confirmada',conflito_dispositivo:'Mais de uma cópia da missão',
        ponto_oficial_necessario:'Concilie primeiro a jornada oficial',periodo_xp:'Período anterior à regra vigente de XP',
        missao_ja_conciliada:'Já existe lançamento oficial desta missão',
        ciclo_rotina:'Ocorrência da rotina já utilizada ou reinício não confirmado',
        apoio_sem_confirmacao:'Falta confirmar o apoio após a conclusão do responsável',
        intervalos_online:'Intervalos anteriores da execução online precisam de revisão',
        pausa_coletiva:'Pausa de missão exige revisão individual, se disponível'
    };
    const gpsTexto=g=>g?.validado===true?'GPS declarado compatível com a área':({
        sem_leitura:'GPS indisponível',regra_alterada:'Área de ponto alterada',simulado:'GPS declarado simulado',
        leitura_antiga:'Leitura GPS antiga',impreciso:'GPS impreciso',fora_ou_impreciso:'GPS fora da área ou impreciso'
    }[g?.motivo]||'GPS não validado');
    const rotuloProblema=k=>problemasOffline[k]||'Revisão necessária';
    const offlineDuracao=v=>{if(v==null||!Number.isFinite(Number(v)))return 'Indisponível';
        const mins=Math.floor(Math.max(0,Number(v))/60);return Math.floor(mins/60)+'h '+String(mins%60).padStart(2,'0')+'min';};
    async function carregarConciliacao(atual,admin){
        const data=offlineDia.value,empresa=String(empresaAtualId);
        if(!data||data>dia()){offlineStatus.textContent='Escolha uma data válida.';return;}
        try{
            if(!offlinePerfil){
                const r=await cliente.rpc('suiri_jornadas_offline_v1',{p_empresa:empresa,p_dia:data,p_equipe:offlineEquipe});
                if(!atual())return;
                if(r.error||!Array.isArray(r.data))throw Error();
                offlineStatus.textContent=r.data.length?'Escolha uma jornada para analisar.':'Nenhuma evidência nesta data.';
                for(const pessoa of r.data){
                    const card=criar('article','central-grupo');
                    card.append(criar('strong','',pessoa.nome||'Funcionário'),
                        criar('p','',pessoa.total+' evidência(s) · '+pessoa.ponto+' de ponto · '+pessoa.pendentes+' pendente(s)'),
                        criar('p','',pessoa.conciliado?'Jornada já conciliada':'Aguardando análise'),
                        action('Analisar jornada',()=>{offlinePerfil=pessoa.perfil_id;void offlineLoad();}));
                    offlineBody.append(card);
                }
                return;
            }
            const perfil=offlinePerfil;
            const r=await cliente.rpc('suiri_previa_jornada_offline_v1',{p_empresa:empresa,p_perfil:perfil,p_dia:data});
            if(!atual())return;
            if(r.error||r.data?.perfil_id!==perfil||r.data?.dia!==data)throw Error();
            const plano=r.data,card=criar('article','central-grupo');
            offlineStatus.textContent='Prévia calculada no servidor · '+(plano.nome||'Funcionário');
            offlineBody.append(action('Voltar às jornadas',()=>{offlinePerfil=null;void offlineLoad();}));
            card.append(criar('h3','','Livro ponto'),criar('p','','Entrada declarada: '+offlineDate(plano.entrada)),
                criar('p','','Saída declarada: '+offlineDate(plano.saida)),criar('strong','','Tempo líquido: '+offlineDuracao(plano.segundos_trabalhados)));
            for(const pausa of plano.descansos||[])card.append(criar('p','','Pausa: '+offlineDate(pausa.inicio)+' — '+offlineDate(pausa.fim)));
            if(plano.conciliado){
                const c=plano.conciliacao||{};
                card.append(criar('h4','','Jornada conciliada'),criar('p','','Registrada em: '+offlineDate(c.criado_em)),criar('p','','Justificativa: '+(c.motivo||'')),
                    criar('p','',c.ponto_presente===false?'O lançamento foi removido posteriormente. A trilha histórica foi preservada; não será reaplicado.':'O lançamento oficial preserva o horário da jornada. Alterações posteriores devem usar os ajustes do Livro ponto.'));
            }
            if(plano.problemas?.length){
                const lista=criar('ul','');for(const p of plano.problemas)lista.append(criar('li','',rotuloProblema(p)));
                card.append(criar('h4','','Pontos de atenção'),lista);
            }
            if(admin&&offlineEquipe&&plano.elegivel===true&&!plano.conciliado){
                const confirmacao=criar('div','');const input=criar('textarea','');input.placeholder='Como os horários foram conferidos?';input.maxLength=400;input.setAttribute('aria-label','Justificativa da conciliação');
                const label=criar('label','');const check=criar('input','');check.type='checkbox';
                label.append(check,document.createTextNode(' Confirmo que verifiquei a jornada e os horários por uma fonte independente.'));
                const msg=criar('p','','');msg.setAttribute('role','status');
                const confirmar=action('Lançar jornada oficial',async()=>{
                    if(!atual())return;
                    if(!check.checked||input.value.trim().length<5){msg.textContent='Confirme a verificação e informe uma justificativa.';return;}
                    confirmar.disabled=true;
                    try{
                        const res=await cliente.rpc('suiri_conciliar_jornada_offline_v1',{p_empresa:empresa,p_perfil:perfil,p_dia:data,p_previa:plano.previa,p_motivo:input.value.trim()});
                        if(!atual())return;
                        if(res.error||res.data?.conciliado!==true)throw Error();
                        window.mostrarToast?.('Jornada registrada com os horários originais.');
                        window.suiriCentral?.carregar?.(true);void offlineLoad();
                    }catch{if(atual()){msg.textContent='Não foi possível conciliar. Atualize a prévia antes de tentar novamente.';confirmar.disabled=false;}}
                });
                confirmacao.append(criar('p','','Esta inclusão altera o Livro ponto e o cálculo regular de XP. Não confirma missões nem modifica uma folha fechada.'),
                    input,label,confirmar,msg);card.append(confirmacao);
            }
            offlineBody.append(card);
            const missoes=criar('article','central-grupo');
            missoes.append(criar('h3','','Missões · análise provisória'),criar('p','','Tempo declarado compatível com a jornada, sem duplicar intervalos: '+offlineDuracao(plano.segundos_missao_compativeis)),
                criar('p','','Analise cada missão individualmente. Somente o lançamento oficial atualiza o histórico e o XP.'));
            for(const m of plano.missoes||[]){
                missoes.append(criar('strong','',m.titulo||'Missão'),criar('p','',offlineDuracao(m.segundos)+' · '+(m.compativel?'Sequência compatível':'Precisa de revisão')));
                if(m.conflitos?.length)missoes.append(criar('p','',m.conflitos.map(rotuloProblema).join(' · ')));
                const detalhe=criar('div','');
                const analisar=action('Analisar conciliação da missão',async()=>{
                    if(!atual())return;
                    analisar.disabled=true;detalhe.replaceChildren(criar('p','','Consultando…'));
                    try{
                        const params={p_empresa:empresa,p_perfil:perfil,p_dia:data,p_tarefa:String(m.tarefa)};
                        const r=await cliente.rpc('suiri_previa_missao_offline_v1',params);
                        if(!atual())return;
                        const p=r.data;
                        if(r.error||p?.perfil_id!==perfil||p.dia!==data||p.tarefa!==String(m.tarefa))throw Error();
                        detalhe.replaceChildren(criar('p','','Início: '+offlineDate(p.inicio)),
                            criar('p','','Fim: '+offlineDate(p.fim)),criar('strong','','Tempo ativo: '+offlineDuracao(p.segundos_ativos)));
                        if(p.conciliada)detalhe.append(criar('p','','Missão já lançada oficialmente.'),criar('p','',p.recibo?.motivo||''));
                        for(const erro of p.problemas||[])detalhe.append(criar('p','',rotuloProblema(erro)));
                        if(admin&&offlineEquipe&&p.elegivel===true&&!p.conciliada){
                            const check=criar('input','');check.type='checkbox';
                            const label=criar('label','');label.append(check,document.createTextNode(' Conferi a execução e os outros aparelhos disponíveis; horários são declarados.'));
                            const motivo=criar('textarea','');motivo.placeholder='Justificativa da conferência';motivo.maxLength=400;motivo.setAttribute('aria-label','Justificativa da missão');
                            const msg=criar('p','');msg.setAttribute('role','status');
                            const aplicar=action('Lançar missão oficial',async()=>{
                                if(!atual())return;
                                if(!check.checked||motivo.value.trim().length<5){msg.textContent='Confirme a verificação e informe a justificativa.';return;}
                                aplicar.disabled=true;
                                try{
                                    const resp=await cliente.rpc('suiri_conciliar_missao_offline_v1',{...params,p_previa:p.previa,p_motivo:motivo.value.trim()});
                                    if(!atual())return;
                                    if(resp.error||resp.data?.conciliada!==true)throw Error();
                                    await offlineLoad();window.suiriCentral?.carregar?.(true);
                                }catch{if(atual()){msg.textContent='Não foi possível confirmar. Confira a prévia novamente.';aplicar.disabled=false;}}
                            });
                            detalhe.append(label,motivo,aplicar,msg);
                        }
                    }catch{if(atual())detalhe.replaceChildren(criar('p','','Conciliação indisponível.'));}
                    finally{if(atual())analisar.disabled=false;}
                });
                if(m.tarefa)missoes.append(analisar,detalhe);
                if(m.tarefa&&admin&&offlineEquipe){
                    const equipe=criar('div','');
                    const grupo=action('Analisar equipe, rotina ou continuação',async()=>{
                        if(!atual())return;
                        grupo.disabled=true;equipe.replaceChildren(criar('p','','Consultando a execução…'));
                        try{
                            const params={p_empresa:empresa,p_dia:data,p_tarefa:String(m.tarefa)};
                            const resposta=await cliente.rpc('suiri_previa_coletiva_offline_v1',params);
                            if(!atual())return;
                            const p=resposta.data;
                            if(resposta.error||p?.dia!==data||p.tarefa!==String(m.tarefa))throw Error();
                            equipe.replaceChildren(criar('h4','',p.recorrente?'Ocorrência da rotina':p.base==='em_andamento'?'Continuação de missão online':'Execução em equipe'),
                                criar('p','','Início: '+offlineDate(p.inicio)),criar('p','','Conclusão: '+offlineDate(p.fim)));
                            for(const pessoa of p.participantes||[]){
                                equipe.append(criar('strong','',pessoa.nome||'Participante'),criar('p','',
                                    (pessoa.id===p.responsavel?'Responsável':'Apoio')+' · '+offlineDuracao(pessoa.segundos)+' · '+(pessoa.confirmado?'Confirmado na evidência':'Falta confirmação')));
                            }
                            if(p.trilha?.length){
                                const lista=criar('div','');const b=action('Comparar evidências da equipe',()=>{
                                    if(lista.childElementCount){lista.replaceChildren();return;}
                                    for(const e of p.trilha){
                                        const nome=p.participantes?.find(x=>x.id===e.perfil)?.nome||'Integrante';
                                        lista.append(criar('p','',nome+' · '+(offlineLabels[e.tipo]||'Ação')+' · '+offlineDate(e.hora)+' · recebido '+offlineDate(e.recebido_em)));
                                    }
                                });equipe.append(b,lista);
                            }
                            for(const erro of p.problemas||[])equipe.append(criar('p','',rotuloProblema(erro)));
                            if(p.conciliada)equipe.append(criar('strong','','Execução já lançada oficialmente.'),criar('p','',p.recibo?.motivo||''));
                            if(p.elegivel===true&&!p.conciliada){
                                const check=criar('input','');check.type='checkbox';
                                const label=criar('label','');label.append(check,document.createTextNode(' Conferi os participantes, horários declarados, checklist e aparelhos disponíveis.'));
                                const motivo=criar('textarea','');motivo.placeholder='Justificativa da conciliação';motivo.maxLength=400;motivo.setAttribute('aria-label','Justificativa da equipe');
                                const msg=criar('p','');msg.setAttribute('role','status');
                                const enviar=action('Lançar execução oficial',async()=>{
                                    if(!atual())return;
                                    if(!check.checked||motivo.value.trim().length<5){msg.textContent='Confirme a conferência e justifique.';return;}
                                    enviar.disabled=true;
                                    try{
                                        const resp=await cliente.rpc('suiri_conciliar_coletiva_offline_v1',{...params,p_previa:p.previa,p_motivo:motivo.value.trim()});
                                        if(!atual())return;
                                        if(resp.error||resp.data?.conciliada!==true)throw Error();
                                        await offlineLoad();window.suiriCentral?.carregar?.(true);
                                    }catch{if(atual()){msg.textContent='Prévia alterada ou lançamento indisponível. Consulte novamente.';enviar.disabled=false;}}
                                });equipe.append(label,motivo,enviar,msg);
                            }
                        }catch{if(atual())equipe.replaceChildren(criar('p','','Conferência de equipe indisponível.'));}
                        finally{if(atual())grupo.disabled=false;}
                    });missoes.append(grupo,equipe);
                }
                if(admin&&m.concorrentes?.length){
                    const detalhes=criar('div','');
                    const mostrar=action('Comparar horários declarados',()=>{
                        if(detalhes.childElementCount){detalhes.replaceChildren();mostrar.textContent='Comparar horários declarados';return;}
                        mostrar.textContent='Ocultar comparação';
                        detalhes.append(criar('p','','Até 20 evidências, em ordem declarada; não define vencedor.'));
                        for(const e of m.concorrentes)detalhes.append(criar('p','',(e.nome||'Funcionário')+' · '+(offlineLabels[e.tipo]||'Ação')+' · '+offlineDate(e.ocorrido_em)+' · recebido '+offlineDate(e.recebido_em)+(e.relogio_suspeito?' · relógio não confirmado':'')));
                    });
                    missoes.append(mostrar,detalhes);
                }
            }
            offlineBody.append(missoes);
            const timeline=criar('article','central-grupo');timeline.append(criar('h3','','Evidências do dia'));
            for(const e of plano.evidencias||[])timeline.append(criar('p','',offlineDate(e.ocorrido_em)+' · '+(offlineLabels[e.tipo]||'Ação')+' · '+(e.descricao||'')+' · '+(offlineStates[e.estado]||'')+(e.gps?' · '+gpsTexto(e.gps):'')));
            offlineBody.append(timeline);
        }catch{if(atual())offlineStatus.textContent='Conciliação indisponível. Confira a conexão e a habilitação do módulo no servidor.';}
    }
    window.suiriEventosOffline={atualizar:()=>{if(offlineDialog.open)void offlineLoad();},limpar:offlineClear};
    const grupo = titulo => {const s=criar('section','central-grupo');s.append(criar('h4','',titulo));return s;};
    const kpi = (g,t,v,acao) => {
        const b=criar(acao?'button':'div','central-kpi');if(acao){b.type='button';b.addEventListener('click',acao);}
        b.append(criar('span','',t),criar('strong','',String(v)));g.append(b);
    };
    function barras(g, series) {
        const max=Math.max(1,...series.map(s=>s[1]));
        for (const [rotulo,v] of series) {const row=criar('div','central-barra');const linha=criar('div','central-legenda');linha.append(criar('span','',rotulo),criar('strong','',v));const trilho=criar('div','central-trilho');const barra=criar('div','central-fill');barra.style.width=(100*v/max)+'%';trilho.append(barra);row.append(linha,trilho);g.append(row);}
    }
    function graficoDias(tarefas,f) {
        const dias=Math.round((Date.parse(f.fim)-Date.parse(f.inicio))/86400000)+1;
        const passo=Math.max(1,Math.ceil(dias/12));
        const series=Array.from({length:Math.ceil(dias/passo)},(_,i)=>[dataCurta(somarDia(f.inicio,i*passo))+(passo>1?'–'+dataCurta(somarDia(f.inicio,Math.min(dias-1,(i+1)*passo-1))):''),0]);
        for(const t of tarefas){let ix=Math.floor((Date.parse(dia(new Date(t.hora_fim)))-Date.parse(f.inicio))/86400000/passo); if(series[ix])series[ix][1]++;}
        return series;
    }
    async function carregar(forcar=false) {
        const ctx=contexto();
        if (!ctx) {window.suiriInteligente?.limpar();++sequencia;sessao='';desmontarIndicadores();status.textContent='';painel.hidden=true;return;}
        if (sessao!==ctx) {
            sessao=ctx;modo=gestao()?'empresa':'pessoal';const preferencia=window.suiriVisao?.ler('central');
            period.value=['hoje','semana','mes','ano','personalizado'].includes(preferencia?.modo)?preferencia.modo:'hoje';ultima=0;
            zerarIndicadores();el('suiri-central-inicio').value=preferencia?.inicio||dia();el('suiri-central-fim').value=preferencia?.fim||dia();
        }
        if (!gestao()) modo='pessoal';
        painel.hidden=false;
        window.suiriInteligente?.carregar(modo,forcar);
        // A inteligência permanece disponível em segundo plano; os gráficos só consultam quando visíveis.
        if(!emFoco()) return;
        if(controles.parentNode!==corpo)corpo.append(aoVivo,controles,resumo);
        if(ultimaEmpresa!==ctx||ultimoModo!==modo)zerarIndicadores();
        el('suiri-central-visoes').hidden=!gestao();
        painel.querySelectorAll('[data-central-visao]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.centralVisao===modo)));
        el('suiri-central-datas').hidden=period.value!=='personalizado';
        const hoje=dia(), f=intervalo(period.value,hoje,el('suiri-central-inicio').value,el('suiri-central-fim').value);
        if (!f.inicio||!f.fim||f.inicio>f.fim||f.fim>hoje||Date.parse(f.fim)-Date.parse(f.inicio)>366*86400000) {++sequencia;resumo.replaceChildren();status.textContent='Escolha um período válido de até 367 dias, sem datas futuras.';return;}
        if (!forcar && Date.now()-ultima<30000) return;
        const diasPeriodo=Math.round((Date.parse(f.fim)-Date.parse(f.inicio))/86400000)+1;
        const anterior={inicio:somarDia(f.inicio,-diasPeriodo),fim:somarDia(f.inicio,-1)};
        const visao=JSON.stringify([ctx,modo,f.inicio,f.fim]);
        const manterAberto=ultimaVisao===visao&&!!corpo.querySelector('details[open]');
        ultimaVisao=visao;
        const chamada=++sequencia;ultima=Date.now();
        if(forcar)resumo.replaceChildren();
        ultimaEmpresa=ctx;ultimoModo=modo;
        if (!navigator.onLine){zerarIndicadores();status.textContent='Sem conexão. Os indicadores não estão atualizados.';return;}
        status.textContent='Atualizando resumo…';
        const empresa=empresaAtualId, uid=usuarioAtual.id, pessoal=modo==='pessoal';
        const verMissoes=pessoal || any(['tarefas','inspecao','relatorios']);
        const verPonto=pessoal||any(['ponto','inspecao','relatorios']);
        const pontoHistorico=pessoal||any(['ponto','relatorios','financeiro']);
        const verContas=!pessoal&&tem('contas');
        try {
            const q=(t,c)=>cliente.from(t).select(c).eq('empresa_id',empresa);
            const consultaPonto=(inicio,fim)=>{let p=q('livro_ponto','id,perfil_id,status_turno,data_registro,horario_entrada,horario_saida,suiri_descansos').gte('data_registro',inicio).lte('data_registro',fim);return linhas((pessoal?p.eq('perfil_id',uid):p).order('data_registro').order('id'));};
            const [atual,final,arquivo,ponto,vivo,contas]=await Promise.all([
                verMissoes?linhas(q('tarefas','id,titulo,status,assumido_por,ajudantes,destinado_a,setor_destinado,hora_inicio,suiri_pontos_inicio,suiri_inicio_previsto,suiri_prazo_execucao,horario_limite_alerta,suiri_pausa_inicio,suiri_pausa_total_ms').in('status',['pendente','em_andamento','aguardando_aprovacao']).order('id')):[],
                verMissoes?linhas(q('tarefas','id,titulo,assumido_por,ajudantes,hora_fim,setor_destinado').eq('status','concluida').gte('hora_fim',limite(anterior.inicio)).lt('hora_fim',limite(somarDia(f.fim,1))).order('hora_fim').order('id')):[],
                verMissoes?linhas(q('suiri_historico_tarefas','registro,concluida_em').gte('concluida_em',limite(anterior.inicio)).lt('concluida_em',limite(somarDia(f.fim,1))).order('concluida_em').order('id')):[],
                verPonto&&pontoHistorico?consultaPonto(somarDia(anterior.inicio,-1),f.fim):[],
                verPonto?consultaPonto(pontoHistorico?somarDia(hoje,-1):hoje,hoje):[],
                verContas?linhas(q('contas_pagar','id,data_vencimento').eq('status','pendente').lte('data_vencimento',hoje).order('id')):[]
            ]);
            if (chamada!==sequencia||contexto()!==ctx) return;
            zerarIndicadores();
            const minhas=atual.filter(t=>!pessoal||ids(t).includes(uid)||t.destinado_a===uid);
            const historico=concluidas(final,arquivo,f,pessoal?uid:null);
            const agora=Date.now(), hora=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format();
            const abertas=minhas.filter(t=>t.status==='em_andamento'||t.status==='pendente');
            const atrasadas=abertas.filter(t=>atrasada(t,agora));
            const grid=aoVivo;
            if(verMissoes && (!pessoal||perfilAtual.suiri_participa_missoes!==false)){
                kpi(grid,'Atrasadas',atrasadas.length,()=>abrirMissoes('atrasadas',pessoal));
                if(atrasadas.length)grid.lastElementChild.classList.add('central-atraso');
                kpi(grid,'Pendentes',abertas.filter(t=>t.status==='pendente').length,()=>abrirMissoes('pendente',pessoal));
                kpi(grid,'Em execução',abertas.filter(t=>t.status==='em_andamento').length,()=>abrirMissoes('em_andamento',pessoal));
                kpi(grid,'Em aprovação',minhas.filter(t=>t.status==='aguardando_aprovacao').length,
                    !pessoal&&tem('tarefas')?()=>abrirAprovacoes('missoes'):()=>abrirMissoes('aguardando_aprovacao',pessoal));
            }
            if(verPonto&&(!pessoal||perfilAtual.suiri_livre_ponto!==false)){
                const abertos=vivo.filter(p=>p.horario_entrada&&!p.horario_saida&&(typeof mapaPerfis==='undefined'||mapaPerfis[p.perfil_id]?.suiri_livre_ponto!==false)&&(!pessoal||perfilAtual.suiri_livre_ponto!==false));
                const pausa=new Set(abertos.filter(p=>Array.isArray(p.suiri_descansos)&&p.suiri_descansos.some(d=>!d.fim)).map(p=>p.perfil_id));
                kpi(grid,'Em expediente',new Set(abertos.map(p=>p.perfil_id)).size,pessoal?abrirPonto:tem('inspecao')?()=>window.alternarTelas('painel'):null);
                kpi(grid,'Em pausa',pausa.size, null);
            }
            if(verContas){
                kpi(grid,'Contas vencidas ou para hoje',contas.length,abrirContas);
                grid.lastElementChild.classList.add('central-contas');
            }
            const intervaloG=grupo('Resumo · '+dataCurta(f.inicio)+' a '+dataCurta(f.fim));const metricas=criar('div','central-grid');
            if(verMissoes)kpi(metricas,'Missões concluídas',historico.length,tem('relatorios')&&!pessoal?()=>window.alternarTelas('relatorios'):null);
            if(verPonto&&pontoHistorico)kpi(metricas,'Horas de turnos encerrados',duracao(ponto.reduce((s,p)=>s+tempoFechado(p,f),0)),pessoal?()=>window.alternarTelas('perfil'):tem('relatorios')?()=>window.alternarTelas('relatorios'):null);
            intervaloG.append(metricas);
            if (verMissoes){
                const anteriorTotal=concluidas(final,arquivo,anterior,pessoal?uid:null).length;
                intervaloG.append(criar('h5','','Comparação de períodos'));
                barras(intervaloG,[['Período selecionado',historico.length],['Período anterior ('+dataCurta(anterior.inicio)+'–'+dataCurta(anterior.fim)+')',anteriorTotal]]);
                intervaloG.append(criar('h5','','Conclusões por data'));
                barras(intervaloG,graficoDias(historico,f));
                if(!pessoal&&historico.length){
                    const setores=new Map();
                    for(const t of historico){const setor=t.setor_destinado||'todos';setores.set(setor,(setores.get(setor)||0)+1);}
                    intervaloG.append(criar('h5','','Conclusões por setor'));
                    barras(intervaloG,[...setores].sort((a,b)=>b[1]-a[1]).map(([s,v])=>[window.suiriSegmentos?.rotulo(s,'Geral')||s,v]));
                }
                const detalhes=criar('details','central-concluidas');detalhes.append(criar('summary','','Concluídas ('+historico.length+')'));
                if(window.suiriVisao){
                    let montado=false;detalhes.addEventListener('toggle',()=>{if(!detalhes.open||montado)return;montado=true;window.suiriVisao.listaHistorico(detalhes,historico,t=>dia(new Date(t.hora_fim)),t=>criar('p','central-registro',t.titulo||'Missão'),window.suiriVisao.granularidade(f.inicio,f.fim));});
                }else{const lista=criar('ul','');for(const t of historico.slice(0,50))lista.append(criar('li','',t.titulo||'Missão'));detalhes.append(lista);}
                detalhes.open=manterAberto;intervaloG.append(detalhes);
                if(!pessoal&&historico.length+anteriorTotal>=10&&historico.length!==anteriorTotal){
                    const pct=window.suiriVisao?.variacao(historico.length,anteriorTotal);
                    const alerta=criar('div','suiri-tendencia-card');alerta.append(criar('strong','','Análise do período'),criar('p','',historico.length>anteriorTotal?'Mais missões concluídas que no intervalo anterior.':'Menos missões concluídas que no intervalo anterior.'),criar('small','',(pct==null?'Sem base anterior suficiente para calcular percentual.':'Variação: '+pct.toLocaleString('pt-BR')+'%.')+' Compare a jornada, a quantidade de missões e os setores antes de avaliar pessoas.'));intervaloG.append(alerta);
                }
            }
            if(verPonto&&pontoHistorico){
                const atualHoras=ponto.reduce((s,p)=>s+tempoFechado(p,f),0),anteriorHoras=ponto.reduce((s,p)=>s+tempoFechado(p,anterior),0);
                intervaloG.append(criar('h5','','Jornada · comparação'));
                barras(intervaloG,[['Período selecionado (min)',Math.floor(atualHoras/60000)],['Anterior (min)',Math.floor(anteriorHoras/60000)]]);
                intervaloG.append(criar('small','','Turnos encerrados; pausas descontadas. Registros anteriores são preservados.'));
            }
            if(metricas.childElementCount)resumo.append(intervaloG);
            status.textContent='às '+hora;
        }catch(err){if(chamada===sequencia&&contexto()===ctx){zerarIndicadores();status.textContent='Não foi possível consultar os indicadores. Tente atualizar.';ultima=0;}}
    }
    function agendar(forcar=false){clearTimeout(timer);timer=setTimeout(()=>void carregar(forcar),150);}
    const salvarPeriodo=()=>{const f=intervalo(period.value,dia(),el('suiri-central-inicio').value,el('suiri-central-fim').value);if(f.inicio&&f.fim&&f.inicio<=f.fim&&f.fim<=dia())window.suiriVisao?.salvar('central',{modo:period.value,inicio:f.inicio,fim:f.fim});};
    period.addEventListener('change',()=>{salvarPeriodo();void carregar(true);});
    painel.querySelectorAll('[data-central-visao]').forEach(b=>b.addEventListener('click',()=>{modo=b.dataset.centralVisao;void carregar(true);}));
    el('suiri-central-datas').addEventListener('submit',e=>{e.preventDefault();salvarPeriodo();void carregar(true);});
    window.addEventListener('offline',()=>void carregar(true));window.addEventListener('online',()=>agendar(true));
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!pagina.classList.contains('oculto'))agendar(true);});
    window.suiriCentral={abrirPonto,abrirAprovacoes,abrirContas,atualizar:()=>abrirSecao(secao),carregar:agendar,abrirSecao,limpar:()=>{window.pendenciasSuiri.limpar();offlineClear();window.suiriInteligente?.limpar();clearTimeout(timer);++sequencia;sessao='';ultima=0;ultimaVisao='';secao='resumo';for(const b of pagina.querySelectorAll('[data-central-secao]')){const ativa=b.dataset.centralSecao==='resumo';b.setAttribute('aria-pressed',String(ativa));el(b.getAttribute('aria-controls')).hidden=!ativa;}desmontarIndicadores();status.textContent='';painel.hidden=true;},concluidas,intervalo,tempoFechado};
})();

