(() => {
    'use strict';

    const dialogo = document.getElementById('suiri-missao-foco');
    const atalho = document.getElementById('suiri-missao-rapida');
    const voltar = dialogo.querySelector('[data-missao-voltar]');
    const escolha = dialogo.querySelector('.suiri-missao-escolha');
    const seletor = escolha.querySelector('select');
    const titulo = document.getElementById('suiri-missao-foco-titulo');
    const status = dialogo.querySelector('.suiri-missao-foco-status');
    const painelProgresso = dialogo.querySelector('.suiri-missao-foco-progresso');
    const checklist = dialogo.querySelector('.suiri-missao-foco-checklist');
    const corpo = dialogo.querySelector('.suiri-missao-foco-pagina');
    const pausa = dialogo.querySelector('[data-missao-pausa]');
    const finalizar = dialogo.querySelector('[data-missao-finalizar]');
    const historico = dialogo.querySelector('[data-missao-historico]');
    const toast = document.getElementById('toast-container');

    let tarefas = [];
    let sessao;
    let idSelecionado;
    let origem;
    let checklistAnterior;
    let tarefaDoChecklist;
    let listaAnterior;
    let finalizando;
    const barrasRenderizadas = new WeakMap();

    function sessaoAtual() {
        return usuarioAtual?.id && empresaAtualId != null ? [usuarioAtual.id, empresaAtualId].join(':') : null;
    }

    function pertenceAoUsuario(tarefa) {
        return tarefa.status === 'em_andamento' && participaDaMissao(tarefa);
    }

    function contarItens(tarefa) {
        const obrigatorias = {nome: 'Obrigatórias', feitos: 0, total: 0, classe: 'obrigatorias'};
        const extras = {nome: 'Extras opcionais', feitos: 0, total: 0, classe: 'extras'};
        for (const item of Array.isArray(tarefa.subitens) ? tarefa.subitens : []) {
            const grupo = itemObrigatorio(tarefa, item) ? obrigatorias : extras;
            grupo.total++;
            if (item.concluido) grupo.feitos++;
        }
        return {obrigatorias, extras};
    }

    function progresso(tarefa) {
        const grupos = Object.values(contarItens(tarefa)).filter(grupo => grupo.total);
        if (!grupos.length) return '<span class="suiri-missao-sem-itens">Sem subtarefas</span>';
        const faixas = grupos.map(({nome, feitos, total, classe}) =>
            `<span class="suiri-missao-faixa ${classe}" role="progressbar" aria-label="${nome}"
                aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${feitos}">
                <span ${feitos && feitos < total && !tarefa.suiri_pausa_inicio ? 'data-em-curso' : ''} style="--fracao:${feitos / total}"></span>
            </span>`).join('');
        const legenda = grupos.map(({nome, feitos, total, classe}) =>
            `<span class="${classe}"><span class="suiri-missao-legenda-nome">${nome} </span>${classe === 'extras' ? '+' : ''}${feitos}/${total}</span>`).join('');
        return `<span class="suiri-missao-progresso">
            <span class="suiri-missao-faixas">${faixas}</span>
            <span class="suiri-missao-legenda" aria-hidden="true">${legenda}</span>
        </span>`;
    }

    function permiteAnimar() {
        return document.documentElement.dataset.movimento !== 'reduzido'
            && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    function chaveDaFaixa(faixa) {
        return faixa.closest('[data-progresso-tarefa]')?.dataset.progressoTarefa + '/' + faixa.className;
    }

    function capturarProgresso(container) {
        const estado = new Map();
        if (!permiteAnimar()) return estado;
        for (const faixa of container.querySelectorAll('.suiri-missao-faixa')) {
            estado.set(chaveDaFaixa(faixa), faixa.firstElementChild.style.getPropertyValue('--fracao'));
        }
        return estado;
    }

    function animarProgresso(container, anteriores) {
        if (!anteriores?.size || !permiteAnimar()) return;
        const duracao = {leve: 460, 'elegante-1': 580, 'elegante-2': 680}[document.documentElement.dataset.visual];
        for (const faixa of container.querySelectorAll('.suiri-missao-faixa')) {
            const preenchimento = faixa.firstElementChild;
            const anterior = anteriores.get(chaveDaFaixa(faixa));
            const atual = preenchimento.style.getPropertyValue('--fracao');
            if (anterior !== undefined && anterior !== atual) {
                const avancou = Number(atual) > Number(anterior);
                preenchimento.toggleAttribute('data-avancou', avancou);
                preenchimento.animate?.([{transform: `scaleX(${anterior})`}, {transform: `scaleX(${atual})`}],
                    {duration: avancou ? duracao : 260, easing: 'cubic-bezier(.23,.8,.24,1)'});
            }
        }
    }

    function atualizarBarra(elemento, tarefa) {
        const html = progresso(tarefa);
        const id = String(tarefa.id);
        const idAnterior = elemento.dataset.progressoTarefa;
        if (idAnterior === id && barrasRenderizadas.get(elemento) === html) return;
        const anteriores = idAnterior === id ? capturarProgresso(elemento) : null;
        elemento.dataset.progressoTarefa = id;
        elemento.innerHTML = html;
        barrasRenderizadas.set(elemento, html);
        animarProgresso(elemento, anteriores);
    }

    function atualizarAvatar(container) {
        const id = usuarioAtual.id;
        const letra = window.obterNomeColaborador(id, 'Usuário').trim().charAt(0).toUpperCase();
        const url = window.obterAvatarColaborador(id);
        if (container.dataset.url === (url || '') && container.dataset.letra === letra) return;
        container.dataset.url = url || '';
        container.dataset.letra = letra;
        container.textContent = letra;
        if (!url) return;
        const foto = document.createElement('img');
        foto.alt = '';
        foto.decoding = 'async';
        foto.addEventListener('error', () => foto.remove(), {once: true});
        foto.src = url;
        container.append(foto);
    }

    function selecionada() {
        return tarefas.find(tarefa => String(tarefa.id) === idSelecionado);
    }

    function renderizarFoco(tarefa) {
        const pausada = !!tarefa.suiri_pausa_inicio;
        const controla = tarefa.assumido_por === usuarioAtual.id;
        const {obrigatorias} = contarItens(tarefa);
        const podeFinalizar = !pausada && obrigatorias.feitos === obrigatorias.total;
        const faltam = obrigatorias.total - obrigatorias.feitos;
        const pendencia = faltam === 1 ? 'Falta 1 etapa obrigatória' : 'Faltam ' + faltam + ' etapas obrigatórias';
        const mensagem = pausada ? 'Pausada' : !controla
            ? 'Ajudante · ' + window.obterNomeColaborador(tarefa.assumido_por, 'Quem iniciou') + ' finaliza'
            : podeFinalizar ? 'Pronta para finalizar' : pendencia;
        titulo.textContent = tarefa.titulo;
        titulo.title = tarefa.titulo;
        aplicarPrioridadeMissao(dialogo, tarefa);
        if (status.textContent !== mensagem) status.textContent = mensagem;
        atualizarAvatar(dialogo.querySelector('.suiri-missao-avatar'));
        atualizarBarra(painelProgresso, tarefa);
        pausa.hidden = finalizar.hidden = !controla;
        pausa.textContent = pausada ? 'Retomar tarefa' : 'Pausar tarefa';
        finalizar.disabled = !controla || !podeFinalizar || !!finalizando;
        finalizar.title = !pausada && !podeFinalizar ? 'Conclua as subtarefas obrigatórias primeiro.' : '';

        const opcoes = tarefas.map(item => `<option value="${esc(item.id)}">${esc(item.titulo)}</option>`).join('');
        if (opcoes !== listaAnterior) {
            seletor.innerHTML = listaAnterior = opcoes;
        }
        escolha.hidden = tarefas.length <= 1;
        seletor.value = idSelecionado;

        const {itens} = renderizarChecklistMissao(tarefa, !pausada);
        const instrucao = instrucaoDaMissao(tarefa);
        const horarios = [
            tarefa.suiri_inicio_previsto && 'Início previsto às ' + tarefa.suiri_inicio_previsto.slice(0, 5),
            tarefa.horario_limite_alerta && 'Limite às ' + tarefa.horario_limite_alerta.slice(0, 5)
        ].filter(Boolean).join(' · ');
        const informacoes = window.filtroTurno?.ficha(tarefa.id)?.querySelector('.missao-informacoes');
        const html = (horarios ? `<p class="suiri-missao-foco-meta">${esc(horarios)}</p>` : '') +
            (instrucao ? '<h3>Instruções e observações</h3>' + instrucao : '') +
            '<h3>Subtarefas</h3>' + (itens ? `<ul class="missao-itens">${itens}</ul>` : '<p>Esta missão não tem subtarefas.</p>') +
            (informacoes?.outerHTML || '');
        if (tarefaDoChecklist === tarefa.id && html === checklistAnterior) return;
        const estados = new Map();
        if (tarefaDoChecklist === tarefa.id && permiteAnimar()) {
            for (const botao of checklist.querySelectorAll('[data-subitem]')) {
                estados.set(botao.dataset.subitem, botao.dataset.acao);
            }
        }
        const subitem = checklist.contains(document.activeElement) ? document.activeElement.dataset.subitem : null;
        checklist.innerHTML = checklistAnterior = html;
        tarefaDoChecklist = tarefa.id;
        for (const botao of checklist.querySelectorAll('[data-subitem]')) {
            if (estados.get(botao.dataset.subitem) === 'concluir_item' && botao.dataset.acao === 'reabrir_item') {
                botao.closest('li').classList.add('suiri-item-concluido');
            }
        }
        if (subitem) {
            const novoBotao = [...checklist.querySelectorAll('[data-subitem]')].find(item => item.dataset.subitem === subitem);
            (novoBotao || (pausa.hidden ? voltar : pausa)).focus({preventScroll: true});
        }
    }

    function atualizar(dados) {
        const identidade = sessaoAtual();
        if (!identidade || (sessao && sessao !== identidade)) limpar();
        if (!identidade) return;

        sessao = identidade;
        tarefas = dados.filter(tarefa => pertenceAoUsuario(tarefa)
            && (tarefa.empresa_id == null || String(tarefa.empresa_id) === String(empresaAtualId)))
            .sort((a, b) => Number(!!a.suiri_pausa_inicio) - Number(!!b.suiri_pausa_inicio));
        let tarefa = selecionada();
        if (!tarefa && dialogo.open) dialogo.close();
        tarefa ||= tarefas[0];
        idSelecionado = tarefa ? String(tarefa.id) : undefined;
        atalho.hidden = !tarefa;
        if (!tarefa) return;

        const {obrigatorias, extras} = contarItens(tarefa);
        const prioridade = aplicarPrioridadeMissao(atalho, tarefa);
        const descricao = [
            'prioridade ' + prioridade.toLowerCase(),
            obrigatorias.total && `${obrigatorias.feitos} de ${obrigatorias.total} obrigatórias`,
            extras.total && `${extras.feitos} de ${extras.total} opcionais`,
            tarefa.suiri_pausa_inicio && 'Pausada'
        ].filter(Boolean).join(', ');
        atalho.setAttribute('aria-label', `Abrir missão ${tarefa.titulo}${descricao ? ', ' + descricao : ''}`);
        atalho.querySelector('strong').textContent = tarefa.titulo;
        atualizarAvatar(atalho.querySelector('.suiri-missao-avatar'));
        atualizarBarra(atalho.querySelector('.suiri-missao-rapida-progresso'), tarefa);
        if (dialogo.open) renderizarFoco(tarefa);
    }

    function abrir(id) {
        if (!sessao || sessao !== sessaoAtual() || typeof dialogo.showModal !== 'function') return false;
        const tarefa = tarefas.find(item => String(item.id) === String(id));
        if (!tarefa || !pertenceAoUsuario(tarefa)) return false;
        const jaAberto = dialogo.open;
        if (!jaAberto) origem = document.activeElement;
        idSelecionado = String(tarefa.id);
        atualizar(tarefas);
        if (!jaAberto) {
            renderizarFoco(tarefa);
            dialogo.showModal();
            dialogo.append(toast);
        }
        corpo.scrollTop = 0;
        return true;
    }

    function limpar() {
        if (!sessaoAtual()) window.filtroTurno?.limparSessao();
        if (dialogo.open) {
            for (const id of ['confirmar-operacao-suiri', 'missao-historico']) {
                const sobreposto = document.getElementById(id);
                if (sobreposto?.open) sobreposto.close();
            }
            dialogo.close();
        }
        tarefas = [];
        sessao = idSelecionado = undefined;
        atalho.hidden = true;
        atalho.removeAttribute('aria-label');
        for (const alvo of [atalho, dialogo]) {
            delete alvo.dataset.prioridade;
            alvo.querySelector('.missao-prioridade').textContent = '';
        }
        atalho.querySelector('strong').textContent = titulo.textContent = titulo.title = '';
        for (const avatar of [atalho.querySelector('.suiri-missao-avatar'), dialogo.querySelector('.suiri-missao-avatar')]) {
            avatar.replaceChildren();
            delete avatar.dataset.url;
            delete avatar.dataset.letra;
        }
        checklist.replaceChildren();
        painelProgresso.replaceChildren();
        barrasRenderizadas.delete(painelProgresso);
        const barraAtalho = atalho.querySelector('.suiri-missao-rapida-progresso');
        barraAtalho.replaceChildren();
        barrasRenderizadas.delete(barraAtalho);
        checklistAnterior = tarefaDoChecklist = undefined;
        seletor.replaceChildren();
        listaAnterior = undefined;
    }

    // Reabrir a mesma missão não deve repetir a confirmação do último item.
    function limparDestaque(evento) {
        if (evento.animationName === 'suiri-reflexo') evento.target.removeAttribute('data-avancou');
        if (evento.animationName === 'suiri-marca-feita') evento.target.closest('li')?.classList.remove('suiri-item-concluido');
    }
    document.addEventListener('animationend', limparDestaque);
    document.addEventListener('animationcancel', limparDestaque);

    voltar.addEventListener('click', () => dialogo.close());
    atalho.addEventListener('click', () => abrir(idSelecionado));
    seletor.addEventListener('change', () => abrir(seletor.value));
    dialogo.addEventListener('close', () => {
        if (dialogo.open) return;
        document.body.append(toast);
        const destino = origem?.isConnected && origem.getClientRects().length ? origem
            : document.getElementById('card-tarefa-' + idSelecionado)?.querySelector('.suiri-missao-titulo-abrir');
        const retorno = destino?.getClientRects().length ? destino
            : atalho.getClientRects().length ? atalho : document.querySelector('#estado-tarefas [aria-pressed=true]') || document.getElementById('suiri-menu-abrir');
        retorno?.focus({preventScroll: true});
        origem = undefined;
    });
    pausa.addEventListener('click', () => {
        const tarefa = selecionada();
        if (tarefa && sessao === sessaoAtual()) {
            window.acaoTarefaSuiri(tarefa.id, tarefa.suiri_pausa_inicio ? 'retomar' : 'pausar', null, pausa);
        }
    });
    finalizar.addEventListener('click', async () => {
        const tarefa = selecionada();
        if (!tarefa || sessao !== sessaoAtual() || finalizando) return;
        finalizando = tarefa;
        finalizar.disabled = true;
        try {
            await window.concluirTarefa(tarefa.id);
        } finally {
            finalizando = undefined;
            const atual = selecionada();
            if (dialogo.open && atual && sessao === sessaoAtual()) renderizarFoco(atual);
        }
    });
    historico.addEventListener('click', () => {
        const tarefa = selecionada();
        if (tarefa && sessao === sessaoAtual()) window.abrirHistoricoMissao(String(tarefa.id));
    });

    window.suiriMissaoFoco = {abrir, atualizar, limpar, progresso, capturarProgresso, animarProgresso};
})();
