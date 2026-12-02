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
    const corpo = dialogo.querySelector('.suiri-missao-foco-corpo');
    const pausa = dialogo.querySelector('[data-missao-pausa]');
    const finalizar = dialogo.querySelector('[data-missao-finalizar]');
    const historico = dialogo.querySelector('[data-missao-historico]');
    const toast = document.getElementById('toast-container');

    let tarefas = [];
    let sessao;
    let idSelecionado;
    let origem;
    let checklistAnterior;
    let listaAnterior;
    let finalizando;
    const barrasRenderizadas = new WeakMap();

    function sessaoAtual() {
        return usuarioAtual?.id && empresaAtualId != null ? [usuarioAtual.id, empresaAtualId].join(':') : null;
    }

    function pertenceAoUsuario(tarefa) {
        const id = usuarioAtual?.id;
        return tarefa.status === 'em_andamento' && (tarefa.assumido_por === id
            || (Array.isArray(tarefa.ajudantes) && tarefa.ajudantes.includes(id)));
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
                <span style="--fracao:${feitos / total}"></span>
            </span>`).join('');
        const legenda = grupos.map(({nome, feitos, total, classe}) =>
            `<span class="${classe}"><span class="suiri-missao-legenda-nome">${nome} </span>${classe === 'extras' ? '+' : ''}${feitos}/${total}</span>`).join('');
        return `<span class="suiri-missao-progresso">
            <span class="suiri-missao-faixas">${faixas}</span>
            <span class="suiri-missao-legenda" aria-hidden="true">${legenda}</span>
        </span>`;
    }

    function atualizarBarra(elemento, tarefa) {
        const html = progresso(tarefa);
        if (barrasRenderizadas.get(elemento) === html) return;
        const anteriores = [...elemento.querySelectorAll('.suiri-missao-faixa > span')].map(faixa => ({
            classe: faixa.parentElement.className, fracao: faixa.style.getPropertyValue('--fracao')
        }));
        elemento.innerHTML = html;
        barrasRenderizadas.set(elemento, html);
        if (!document.documentElement.dataset.visual?.startsWith('elegante-')
            || !matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
        elemento.querySelectorAll('.suiri-missao-faixa > span').forEach(faixa => {
            const anterior = anteriores.find(item => item.classe === faixa.parentElement.className);
            const atual = faixa.style.getPropertyValue('--fracao');
            if (anterior && anterior.fracao !== atual) {
                faixa.animate?.([{transform: `scaleX(${anterior.fracao})`}, {transform: `scaleX(${atual})`}],
                    {duration: 240, easing: 'ease-out'});
            }
        });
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
        const gerencia = window.podeSuiri('tarefas');
        const controla = tarefa.assumido_por === usuarioAtual.id || gerencia;
        const {obrigatorias} = contarItens(tarefa);
        const podeFinalizar = !pausada && obrigatorias.feitos === obrigatorias.total;
        const mensagem = pausada ? 'Pausada'
            : controla && podeFinalizar ? 'Pronta para finalizar' : 'Em andamento';
        titulo.textContent = tarefa.titulo;
        titulo.title = tarefa.titulo;
        if (status.textContent !== mensagem) status.textContent = mensagem;
        atualizarAvatar(dialogo.querySelector('.suiri-missao-avatar'));
        atualizarBarra(painelProgresso, tarefa);
        pausa.hidden = finalizar.hidden = !controla;
        pausa.textContent = pausada ? 'Retomar' : 'Pausar';
        finalizar.disabled = !podeFinalizar || !!finalizando;
        finalizar.title = !pausada && !podeFinalizar ? 'Conclua as subtarefas obrigatórias primeiro.' : '';

        const opcoes = tarefas.map(item => `<option value="${esc(item.id)}">${esc(item.titulo)}</option>`).join('');
        if (opcoes !== listaAnterior) {
            seletor.innerHTML = listaAnterior = opcoes;
        }
        escolha.hidden = tarefas.length <= 1;
        seletor.value = idSelecionado;

        const {itens} = renderizarChecklistMissao(tarefa, !pausada, gerencia);
        const html = instrucaoDaMissao(tarefa) + (itens ? `<ul class="missao-itens">${itens}</ul>` : '');
        if (html === checklistAnterior) return;
        const subitem = checklist.contains(document.activeElement) ? document.activeElement.dataset.subitem : null;
        checklist.innerHTML = checklistAnterior = html;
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
        const descricao = [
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
        checklistAnterior = undefined;
        seletor.replaceChildren();
        listaAnterior = undefined;
    }

    voltar.addEventListener('click', () => dialogo.close());
    atalho.addEventListener('click', () => abrir(idSelecionado));
    seletor.addEventListener('change', () => abrir(seletor.value));
    dialogo.addEventListener('close', () => {
        if (dialogo.open) return;
        document.body.append(toast);
        const destino = origem?.isConnected && !origem.closest('[hidden]') ? origem
            : !atalho.hidden ? atalho : document.querySelector('#suiri-nav [aria-current]');
        destino?.focus({preventScroll: true});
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

    window.suiriMissaoFoco = {abrir, atualizar, limpar, progresso};
})();
