(() => {
    const painel = document.getElementById('suiri-ranking');
    if (!painel) return;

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
    const niveisXp = [0, 25, 75, 150];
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
        habilitado = visivel;
        painel.hidden = !visivel;
        if (!visivel) {
            consulta++;
            painel.open = false;
            resultados.replaceChildren();
            posicao.textContent = '';
            tituloPainel.textContent = 'Mural dos Campeões';
            progresso.hidden = true;
            atualizar.hidden = true;
            atualizar.disabled = false;
        }
        controle.checked = visivel;
    }

    function limparSessao() {
        sessao = null;
        alteracao++;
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

    function mostrarProgresso(xp) {
        if (!Number.isFinite(xp) || xp < 0) return;

        const alcancados = niveisXp.filter(limite => xp >= limite);
        const nivel = alcancados.length;
        const proximo = niveisXp[nivel];
        const conquistas = alcancados.slice(1).map(limite => `${limite} XP`);
        if (xp > 0) conquistas.unshift('Primeiro XP');

        nivelXp.textContent = `Nível ${nivel}`;
        totalXp.textContent = `${formatarPontos.format(xp)} XP no total`;
        barraXp.hidden = proximo === undefined;
        if (proximo !== undefined) {
            metaXp.textContent = `Nível ${nivel + 1} com mais ${formatarPontos.format(proximo - xp)} XP.`;
            barraXp.max = proximo - niveisXp[nivel - 1];
            barraXp.value = xp - niveisXp[nivel - 1];
        } else {
            metaXp.textContent = 'Você chegou ao nível máximo.';
        }
        conquistasXp.hidden = conquistas.length === 0;
        conquistasXp.textContent = conquistas.length ? `Conquistas: ${conquistas.join(' · ')}` : '';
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
        if (!uid || empresa == null || painel.hidden) return;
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
            tituloPainel.textContent = somenteRanking ? 'Mural dos Campeões' : 'Meu progresso e ranking';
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

    painel.addEventListener('toggle', () => { if (painel.open) carregarRanking(); });
    atualizar.addEventListener('click', carregarRanking);
    let uidAtual;
    cliente?.auth?.onAuthStateChange?.((_evento, sessao) => {
        const uid = sessao?.user?.id;
        if (uid === uidAtual) return;
        uidAtual = uid;
        limparSessao();
    });
})();
