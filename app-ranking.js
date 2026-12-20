(() => {
    const painel = document.getElementById('suiri-ranking');
    if (!painel) return;

    const el = id => document.getElementById(id);
    const dialogo = el('suiri-desempenho');
    const atalho = el('suiri-menu-ranking');
    const mesDesempenho = el('suiri-desempenho-mes');
    const dadosDesempenho = el('suiri-desempenho-dados');
    const statusDesempenho = el('suiri-desempenho-status');
    const filtroTarefas = el('suiri-desempenho-filtro');
    const proximoMes = el('suiri-desempenho-proximo');
    const formatoMes = new Intl.DateTimeFormat('pt-BR', {year:'numeric', month:'2-digit', timeZone:'America/Sao_Paulo'});
    const formatoDia = new Intl.DateTimeFormat('pt-BR', {dateStyle:'short', timeZone:'America/Sao_Paulo'});
    const formatoDataHora = new Intl.DateTimeFormat('pt-BR', {dateStyle:'short', timeStyle:'short', timeZone:'America/Sao_Paulo'});
    let consultaDesempenho = 0;
    let dadosDoMes = null;
    let periodoTarefas = 'hoje';

    const posicao = document.getElementById('suiri-ranking-posicao');
    const resultados = document.getElementById('suiri-ranking-resultados');
    const atualizar = document.getElementById('suiri-ranking-atualizar');
    const tituloPainel = document.getElementById('suiri-ranking-titulo');
    const formatarPontos = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
    const progresso = document.getElementById('suiri-progresso-xp');
    const nivelXp = document.getElementById('suiri-nivel-xp');
    const totalXp = document.getElementById('suiri-total-xp');
    const metaXp = document.getElementById('suiri-meta-xp');
    const barraXp = document.getElementById('suiri-barra-xp');
    const conquistasXp = document.getElementById('suiri-conquistas-xp');
    const marcosXp = [2, 3, 4, 5, 10, 25, 50, 100, 150, 200];
    const ajustes = document.getElementById('suiri-ranking-ajustes');
    const controle = document.getElementById('suiri-ranking-habilitado');
    const estado = document.getElementById('suiri-ranking-config-status');
    let consulta = 0;
    let alteracao = 0;
    let sessao = null;
    let habilitado = null;
    let salvando = false;
    let dependencias = [];

    function sessaoAtual() {
        return usuarioAtual?.id && empresaAtualId != null ? usuarioAtual.id + ':' + empresaAtualId : null;
    }

    function mostrarRanking(visivel) {
        const mudou = habilitado !== visivel;
        habilitado = visivel;
        painel.hidden = !visivel;
        atalho.lastElementChild.textContent = visivel ? 'Ranking' : 'Meu desempenho';
        el('suiri-desempenho-titulo').textContent = visivel ? 'Ranking e meu desempenho' : 'Meu desempenho';
        if (!visivel) {
            consulta++;
            resultados.replaceChildren();
            posicao.textContent = '';
            tituloPainel.textContent = 'Mural dos Campeões';
            progresso.hidden = true;
            atualizar.hidden = true;
            atualizar.disabled = false;
        }
        controle.checked = visivel;
        if (mudou && visivel && dialogo.open) void carregarRanking();
    }

    function limparSessao() {
        sessao = null;
        alteracao++;
        consultaDesempenho++;
        dadosDoMes = null;
        dadosDesempenho.hidden = true;
        el('suiri-desempenho-tarefas').replaceChildren();
        el('suiri-desempenho-turnos').replaceChildren();
        statusDesempenho.textContent = '';
        if (dialogo.open) dialogo.close();
        dependencias = [];
        salvando = false;
        mostrarRanking(false);
        habilitado = null;
        ajustes.hidden = true;
        controle.disabled = true;
        estado.textContent = '';
    }

    function textoConfiguracao() {
        const indisponiveis = dependencias.filter(item => !item.habilitado).map(item => item.nome);
        if (indisponiveis.length) return 'Para exibir o ranking, ative: ' + indisponiveis.join(', ') + '.';
        const texto = habilitado ? 'Visível para a equipe.' : 'Oculto para a equipe. A pontuação continua sendo registrada.';
        return dependencias.length ? texto + ' Depende de ' + dependencias.map(item => item.nome).join(', ') + '.' : texto;
    }

    function configuracaoAusente(error, nomeRpc) {
        return error?.code === 'PGRST202' || (error?.code === '42883' && error.message?.includes(nomeRpc));
    }

    window.suiriAtualizarRanking = async function() {
        const chave = sessaoAtual();
        if (chave !== sessao) {
            limparSessao();
            sessao = chave;
        }
        if (!chave || salvando) return;
        const chamada = ++alteracao;
        const admin = !!perfilAtual?.is_admin;
        ajustes.hidden = !admin;
        controle.disabled = true;
        estado.textContent = 'Consultando configuração…';

        try {
            let resposta = await cliente.rpc('suiri_modulos_v2');
            if (chamada !== alteracao || chave !== sessaoAtual()) return;
            if (configuracaoAusente(resposta.error, 'suiri_modulos_v2')) {
                resposta = await cliente.rpc('suiri_modulos_v1');
                if (chamada !== alteracao || chave !== sessaoAtual()) return;
            }
            const { data, error } = resposta;
            if (configuracaoAusente(error, 'suiri_modulos_v1')) {
                mostrarRanking(true);
                ajustes.hidden = true;
                return;
            }
            const ranking = Array.isArray(data) ? data.find(item => item.modulo === 'ranking') : null;
            if (error || typeof ranking?.habilitado !== 'boolean') throw error || new Error('Configuração indisponível');
            dependencias = Array.isArray(ranking.dependencias) ? ranking.dependencias : [];
            mostrarRanking(ranking.habilitado);
            controle.disabled = !perfilAtual?.is_admin || dependencias.some(item => !item.habilitado);
            estado.textContent = textoConfiguracao();
        } catch {
            if (chamada === alteracao && chave === sessaoAtual()) {
                estado.textContent = 'Não foi possível conferir a configuração. Reabra Ajustes para tentar novamente.';
            }
        }
    };

    controle.addEventListener('change', async () => {
        const chave = sessaoAtual();
        if (!chave || chave !== sessao || controle.disabled || !perfilAtual?.is_admin || salvando) return;
        const chamada = ++alteracao;
        const escolha = controle.checked;
        salvando = true;
        controle.disabled = true;
        estado.textContent = 'Salvando configuração…';
        try {
            const { data, error } = await cliente.rpc('suiri_configurar_modulo_v1', {
                p_modulo: 'ranking', p_habilitado: escolha
            });
            if (chamada !== alteracao || chave !== sessaoAtual()) return;
            if (error || data !== escolha) throw error || new Error('Configuração não confirmada');
            mostrarRanking(data);
            estado.textContent = textoConfiguracao();
        } catch {
            if (chamada === alteracao && chave === sessaoAtual()) {
                controle.checked = habilitado === true;
                estado.textContent = 'Não foi possível salvar. Reabra Ajustes para conferir e tentar novamente.';
            }
        } finally {
            if (chamada === alteracao) {
                salvando = false;
                if (chave === sessaoAtual()) controle.disabled = !perfilAtual?.is_admin || dependencias.some(item => !item.habilitado);
            }
        }
    });

    window.addEventListener('online', window.suiriAtualizarRanking);

    function limiteXp(nivel) {
        return 25 * (nivel - 1) * nivel / 2;
    }

    function mostrarProgresso(xpDeCarreira) {
        if (!Number.isFinite(xpDeCarreira) || xpDeCarreira < 0) return;

        const nivel = Math.floor((1 + Math.sqrt(1 + 8 * xpDeCarreira / 25)) / 2);
        const inicio = limiteXp(nivel);
        const proximo = limiteXp(nivel + 1);
        const faltam = Math.round((proximo - xpDeCarreira) * 100) / 100;
        const conquistas = marcosXp.filter(marco => marco <= nivel).slice(-3)
            .map(marco => marco <= 4 ? `${limiteXp(marco)} XP` : `Nível ${marco}`);
        if (xpDeCarreira > 0 && nivel <= 4) conquistas.unshift('Primeiro XP');

        nivelXp.textContent = `Nível ${nivel}`;
        totalXp.textContent = `${formatarPontos.format(xpDeCarreira)} XP de carreira`;
        metaXp.textContent = `Nível ${nivel + 1} com mais ${formatarPontos.format(faltam)} XP.`;
        barraXp.max = proximo - inicio;
        barraXp.value = xpDeCarreira - inicio;
        conquistasXp.hidden = conquistas.length === 0;
        conquistasXp.textContent = conquistas.length ? `Marcos: ${conquistas.join(' · ')}` : '';
        progresso.hidden = false;
    }

    function mostrarLista(titulo, participantes, mostrarPontos) {
        if (participantes.length === 0) return;
        const cabecalho = document.createElement('h4');
        cabecalho.textContent = titulo;
        const lista = document.createElement('ol');
        lista.className = 'suiri-ranking-lista';
        for (const dados of participantes) {
            const item = document.createElement('li');
            const nome = document.createElement('span');
            nome.textContent = `${dados.posicao ? dados.posicao + 'º · ' : ''}${dados.nome}${dados.voce ? ' (você)' : ''}`;
            item.append(nome);
            if (mostrarPontos) {
                const pontos = document.createElement('strong');
                pontos.textContent = `${formatarPontos.format(dados.pontos)} pts`;
                item.append(pontos);
            }
            lista.append(item);
        }
        resultados.append(cabecalho, lista);
    }

    async function carregarRanking() {
        const uid = usuarioAtual?.id;
        const empresa = empresaAtualId;
        if (!uid || empresa == null || painel.hidden || !dialogo.open) return;
        const chamada = ++consulta;
        atualizar.disabled = true;
        posicao.textContent = 'Consultando pontuação do mês…';
        progresso.hidden = true;
        resultados.replaceChildren();

        try {
            const { data, error } = await cliente.rpc('suiri_campeoes_mes');
            if (chamada !== consulta || usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
            if (error || !Array.isArray(data?.participantes)) throw error || new Error('Resposta incompleta');
            if (data.habilitado === false) {
                mostrarRanking(false);
                estado.textContent = textoConfiguracao();
                return;
            }
            mostrarProgresso(data.xp_acumulado);
            const somenteRanking = data.somente_ranking === true;
            tituloPainel.textContent = somenteRanking ? 'Mural dos Campeões' : 'Ranking do mês atual';
            const participantes = data.participantes;
            const eu = participantes.find(pessoa => pessoa.voce);
            const comPontos = participantes.filter(pessoa => pessoa.posicao);
            const mes = new Date(`${data.mes}-01T12:00:00Z`).toLocaleDateString('pt-BR', {month:'long', year:'numeric', timeZone:'UTC'});
            if (eu?.posicao) {
                posicao.textContent = `${mes} · Sua posição: ${eu.posicao}º`;
                if (!somenteRanking) posicao.textContent += ` · ${formatarPontos.format(eu.pontos)} pontos.`;
            } else {
                posicao.textContent = somenteRanking
                    ? `${mes} · Você ainda não tem posição no ranking.`
                    : `${mes} · Você ainda não marcou pontos.`;
            }
            mostrarLista('Pódio do mês', comPontos.slice(0, 3), !somenteRanking);
            const podio = new Set(comPontos.slice(0, 3));
            mostrarLista('Demais participantes', participantes.filter(pessoa => !podio.has(pessoa)), !somenteRanking);
        } catch {
            if (chamada === consulta && usuarioAtual?.id === uid && empresaAtualId === empresa) {
                posicao.textContent = 'Ranking indisponível. Verifique a conexão ou tente novamente mais tarde.';
            }
        } finally {
            if (chamada === consulta) {
                atualizar.hidden = false;
                atualizar.disabled = false;
            }
        }
    }

    function mesAtual() {
        const partes = Object.fromEntries(formatoMes.formatToParts().map(({type, value}) => [type, value]));
        return partes.year + '-' + partes.month;
    }

    function duracao(segundos) {
        if (segundos == null) return 'Sem registro';
        if (segundos > 0 && segundos < 60) return 'Menos de 1 min';
        const minutos = Math.floor(segundos / 60);
        const horas = Math.floor(minutos / 60);
        return horas > 0 ? `${horas} h ${minutos % 60} min` : `${minutos} min`;
    }

    function preencherLista(lista, linhas, vazio) {
        lista.replaceChildren(...(linhas.length ? linhas : [[vazio, '']]).map(([titulo, detalhe]) => {
            const item = document.createElement('li');
            const nome = document.createElement('strong');
            nome.textContent = titulo;
            item.append(nome);
            if (detalhe) {
                const resumo = document.createElement('span');
                resumo.textContent = detalhe;
                item.append(resumo);
            }
            return item;
        }));
    }

    function renderizarTarefasRealizadas() {
        if (!dadosDoMes) return;
        const hoje = formatoDia.format(new Date());
        const somenteHoje = periodoTarefas === 'hoje';
        const tarefas = somenteHoje
            ? dadosDoMes.tarefas.filter(tarefa => formatoDia.format(new Date(tarefa.concluida_em)) === hoje)
            : dadosDoMes.tarefas;
        filtroTarefas.hidden = dadosDoMes.mes !== mesAtual();
        for (const botao of filtroTarefas.querySelectorAll('[data-periodo-tarefas]')) {
            botao.setAttribute('aria-pressed', String(botao.dataset.periodoTarefas === periodoTarefas));
        }
        const resumo = [
            ['responsavel', 'Como responsável'], ['ajudante', 'Como ajudante'], ['finalizou', 'Que você finalizou']
        ].map(([papel, rotulo]) => [tarefas.filter(tarefa => tarefa.participacao === papel).length, rotulo])
            .filter(([quantidade]) => quantidade > 0)
            .map(([quantidade, rotulo]) => rotulo + ' ' + quantidade);
        const medidas = tarefas.filter(tarefa => tarefa.segundos != null);
        if (medidas.length) {
            const media = medidas.reduce((total, tarefa) => total + tarefa.segundos, 0) / medidas.length;
            resumo.push('Média com tempo registrado ' + duracao(media));
        }
        el('suiri-desempenho-participacao').textContent = resumo.join(' · ');
        const papeis = {responsavel:'Responsável', ajudante:'Ajudante', finalizou:'Finalizou'};
        preencherLista(el('suiri-desempenho-tarefas'), tarefas.map(tarefa => {
            const anterior = tarefa.tempo_anterior;
            const tempoHistorico = anterior && (anterior.suiri_pontos_fim || anterior.hora_fim)
                ? window.tempoAtivoTarefa?.(anterior) : null;
            const tempo = tarefa.segundos != null ? duracao(tarefa.segundos)
                : tempoHistorico != null ? duracao(tempoHistorico / 1000) + ' na execução histórica'
                : 'Sem tempo individual registrado';
            return [tarefa.titulo || 'Tarefa', [
                formatoDia.format(new Date(tarefa.concluida_em)), papeis[tarefa.participacao], tempo
            ].join(' · ')];
        }), somenteHoje ? 'Nenhuma tarefa concluída hoje.' : 'Nenhuma tarefa registrada neste mês.');
    }

    function renderizarDesempenho(data) {
        const atual = data.mes === mesAtual();
        const inicio = new Date(data.mes + '-01T12:00:00Z');
        const fim = atual ? new Date() : new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth() + 1, 0, 12));
        el('suiri-desempenho-periodo').textContent = 'De ' + formatoDia.format(inicio) + ' a ' + formatoDia.format(fim);
        el('suiri-desempenho-jornada').textContent = duracao(data.segundos_trabalhados);
        el('suiri-desempenho-descanso').textContent = duracao(data.segundos_descanso);
        el('suiri-desempenho-atividade').textContent = duracao(data.segundos_em_tarefas);
        el('suiri-desempenho-conclusoes').textContent = data.tarefas.length;
        el('suiri-desempenho-quantidade-turnos').textContent = data.turnos.length;
        const nota = ['Horas trabalhadas calculadas pelo ponto, descontando os descansos registrados.'];
        if (data.turno_em_andamento) {
            nota.push(atual ? 'Inclui o turno em andamento até a última consulta.'
                : 'Inclui a parte do turno em andamento que pertence a este mês.');
        }
        const turnosSemSaida = data.turnos_abertos - Number(!!data.turno_em_andamento);
        if (turnosSemSaida > 0) nota.push(`Turnos anteriores sem saída registrada: ${turnosSemSaida}.`);
        if (data.atividade_desde && data.mes <= String(data.atividade_desde).slice(0, 7)) {
            nota.push('O acompanhamento individual de tempo começou em ' + formatoDia.format(new Date(data.atividade_desde)) + '.');
        }
        el('suiri-desempenho-nota').textContent = nota.join(' ');
        if (dadosDoMes?.mes !== data.mes) periodoTarefas = atual ? (window.suiriVisao?.ler('desempenho')?.tarefas==='mes'?'mes':'hoje') : 'mes';
        dadosDoMes = data;
        renderizarTarefasRealizadas();
        preencherLista(el('suiri-desempenho-turnos'), data.turnos.map(turno => [
            formatoDataHora.format(new Date(turno.entrada)) + ' → ' + formatoDataHora.format(new Date(turno.saida)),
            duracao(turno.segundos) + ' no mês · ' + duracao(turno.descanso) + ' de descanso'
                + (turno.status === 'aguardando_aprovacao_diaria' ? ' · Aprovação pendente' : '')
        ]), 'Nenhum turno encerrado neste mês.');
    }

    async function carregarDesempenho() {
        const chave = sessaoAtual();
        if (!dialogo.open || !chave) return;
        const mes = mesDesempenho.value;
        const chamada = ++consultaDesempenho;
        proximoMes.disabled = !mes || mes >= mesDesempenho.max;
        dadosDesempenho.hidden = true;
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes) || mes > mesDesempenho.max || !mesDesempenho.checkValidity()) {
            statusDesempenho.textContent = 'Selecione um mês válido.';
            return;
        }
        window.suiriVisao?.salvar('desempenho',{mes,tarefas:periodoTarefas});
        statusDesempenho.textContent = 'Carregando seu desempenho…';
        try {
            const {data, error} = await cliente.rpc('suiri_meu_desempenho_v1', {p_mes: mes + '-01'});
            if (!dialogo.open || chave !== sessaoAtual() || chamada !== consultaDesempenho) return;
            if (error || !Array.isArray(data?.tarefas) || !Array.isArray(data?.turnos)) throw error || new Error('Dados indisponíveis');
            renderizarDesempenho(data);
            statusDesempenho.textContent = '';
            dadosDesempenho.hidden = false;
        } catch (erro) {
            if (dialogo.open && chave === sessaoAtual() && chamada === consultaDesempenho) {
                statusDesempenho.textContent = configuracaoAusente(erro, 'suiri_meu_desempenho_v1')
                    ? 'O resumo do mês precisa de uma atualização do banco.'
                    : 'Não foi possível carregar seu desempenho. Confira a conexão e reabra esta janela.';
            }
        }
    }

    function mudarMes(direcao) {
        const data = new Date((mesDesempenho.value || mesAtual()) + '-01T12:00:00Z');
        if (!Number.isFinite(data.getTime())) return;
        data.setUTCMonth(data.getUTCMonth() + direcao);
        const novo = data.toISOString().slice(0, 7);
        if (novo > mesDesempenho.max) return;
        mesDesempenho.value = novo;
        void carregarDesempenho();
    }

    window.suiriAbrirRanking = () => {
        if (dialogo.open || !sessaoAtual() || !perfilAtual) return;
        mesDesempenho.max = mesAtual();
        const salvo=window.suiriVisao?.ler('desempenho');
        mesDesempenho.value = /^\d{4}-(0[1-9]|1[0-2])$/.test(salvo?.mes||'')&&salvo.mes<=mesDesempenho.max?salvo.mes:mesDesempenho.max;
        periodoTarefas=salvo?.tarefas==='mes'?'mes':'hoje';
        dialogo.showModal();
        void carregarDesempenho();
        if (!painel.hidden) void carregarRanking();
    };
    filtroTarefas.addEventListener('click', evento => {
        const botao = evento.target.closest('[data-periodo-tarefas]');
        if (!botao || dadosDesempenho.hidden) return;
        periodoTarefas = botao.dataset.periodoTarefas;
        window.suiriVisao?.salvar('desempenho',{mes:mesDesempenho.value,tarefas:periodoTarefas});
        renderizarTarefasRealizadas();
    });
    el('suiri-desempenho-anterior').addEventListener('click', () => mudarMes(-1));
    proximoMes.addEventListener('click', () => mudarMes(1));
    mesDesempenho.addEventListener('change', carregarDesempenho);
    el('suiri-desempenho-fechar').addEventListener('click', () => dialogo.close());
    dialogo.addEventListener('close', () => {
        if (dialogo.open) return;
        consultaDesempenho++;
        dadosDoMes = null;
        consulta++;
        if (sessaoAtual() && !el('tela-app').classList.contains('oculto') && !document.querySelector('dialog[open]')) {
            el('suiri-menu-abrir').focus({preventScroll:true});
        }
    });
    window.addEventListener('online', () => { if (dialogo.open) void carregarDesempenho(); });
    atualizar.addEventListener('click', carregarRanking);
    let uidAtual;
    cliente?.auth?.onAuthStateChange?.((_evento, sessao) => {
        const uid = sessao?.user?.id;
        if (uid === uidAtual) return;
        uidAtual = uid;
        limparSessao();
    });
})();
