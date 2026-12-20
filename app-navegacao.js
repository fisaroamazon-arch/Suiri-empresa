(() => {
    const cartao = document.querySelector('#conteudo-configuracoes .cartao-geral');
    if (!cartao) return;

    cartao.querySelector('.suiri-zona-exclusao').insertAdjacentHTML('beforebegin', `
        <section id="suiri-ajustes-navegacao" class="suiri-ajustes-navegacao" data-suiri-admin hidden>
            <h3>Atalhos da empresa</h3>
            <p>Escolha a ordem dos atalhos no menu lateral. Missão, Central de Comando e Perfil ficam sempre visíveis.</p>
            <form id="suiri-form-navegacao">
                <fieldset hidden>
                    <legend class="sr-only">Visibilidade e ordem dos atalhos</legend>
                    <ol class="suiri-lista-atalhos"></ol>
                    <div class="suiri-acoes-atalhos">
                        <button type="submit" class="btn-principal">Salvar atalhos</button>
                        <button type="button" id="suiri-atalhos-padrao" class="btn-secundario">Restaurar padrão</button>
                    </div>
                </fieldset>
                <p class="status-texto" role="status"></p>
                <button type="button" id="suiri-atalhos-recarregar" class="btn-secundario" hidden>Tentar novamente</button>
            </form>
        </section>
    `);

    const secao = document.getElementById('suiri-ajustes-navegacao');
    const form = document.getElementById('suiri-form-navegacao');
    const campos = form.querySelector('fieldset');
    const lista = form.querySelector('ol');
    const status = form.querySelector('[role="status"]');
    const salvarBotao = form.querySelector('[type="submit"]');
    const restaurar = document.getElementById('suiri-atalhos-padrao');
    const recarregar = document.getElementById('suiri-atalhos-recarregar');
    const catalogo = new Map(suiriTelas.filter(([id]) => !suiriTelasNaoConfiguraveis.includes(id)).map(([id, , , nome]) => [id, nome]));
    const fixos = ['operacao', 'perfil'];
    let estado;

    function contexto() {
        const empresa = empresaAtualId == null ? null : String(empresaAtualId);
        const usuario = usuarioAtual?.id;
        if (!empresa || !usuario || String(perfilAtual?.empresa_id) !== empresa) {
            estado = null;
            return null;
        }
        if (estado?.empresa !== empresa || estado.usuario !== usuario) {
            estado = {empresa, usuario, atalhos: null, rascunho: null, revisao: 0, mensagem: ''};
        }
        return estado;
    }

    function validarResposta(dados, atual) {
        const atalhos = dados?.atalhos;
        if (dados?.empresa_id !== atual.empresa || (atalhos !== null && (
            !Array.isArray(atalhos) || !fixos.every(id => atalhos.includes(id))
            || atalhos.some(id => !catalogo.has(id)) || new Set(atalhos).size !== atalhos.length
        ))) throw new Error('A configuração de atalhos está indisponível.');
        return atalhos;
    }

    function renderizar(atual) {
        secao.hidden = !atual || !perfilAtual?.is_admin;
        if (secao.hidden) {
            lista.replaceChildren();
            return;
        }

        campos.hidden = !atual.pronto;
        campos.disabled = !!atual.salvando;
        recarregar.hidden = atual.pronto || !!atual.consulta;
        status.textContent = atual.mensagem || (atual.consulta && !atual.pronto ? 'Carregando atalhos…' : '');
        if (!atual.pronto) return;

        const modelo = suiriOrdemPadraoNav();
        const visiveis = atual.rascunho ?? atual.atalhos ?? modelo;
        const todos = [...visiveis, ...modelo.filter(id => !visiveis.includes(id))];
        salvarBotao.disabled = atual.rascunho === null;
        restaurar.disabled = atual.atalhos === null && atual.rascunho === null;

        lista.replaceChildren(...todos.map(id => {
            const nome = catalogo.get(id);
            const posicao = visiveis.indexOf(id);
            const item = document.createElement('li');
            item.dataset.atalho = id;
            const label = document.createElement('label');
            const check = document.createElement('input');
            check.type = 'checkbox';
            check.checked = posicao >= 0;
            check.disabled = fixos.includes(id);
            check.setAttribute('aria-label', `Mostrar ${nome} no menu`);
            check.addEventListener('change', () => {
                alterar(atual, check.checked ? [...visiveis, id] : visiveis.filter(visible => visible !== id), id);
            });
            label.append(check, document.createTextNode(nome));
            item.append(label);

            for (const [passo, seta, acao] of [[-1, '↑', 'Subir'], [1, '↓', 'Descer']]) {
                const botao = document.createElement('button');
                botao.type = 'button';
                botao.className = 'btn-secundario';
                botao.dataset.passo = passo;
                botao.textContent = seta;
                botao.setAttribute('aria-label', `${acao} ${nome}`);
                botao.disabled = posicao < 0 || posicao + passo < 0 || posicao + passo >= visiveis.length;
                botao.addEventListener('click', () => {
                    const destino = posicao + passo;
                    const ordenados = [...visiveis];
                    [ordenados[posicao], ordenados[destino]] = [ordenados[destino], ordenados[posicao]];
                    alterar(atual, ordenados, id, passo);
                });
                item.append(botao);
            }
            return item;
        }));
    }

    function alterar(atual, atalhos, id, passo) {
        if (contexto() !== atual || atual.salvando) return;
        const anterior = atual.atalhos ?? suiriOrdemPadraoNav();
        atual.rascunho = atalhos.join(',') === anterior.join(',') ? null : atalhos;
        atual.mensagem = '';
        renderizar(atual);
        const item = lista.querySelector(`[data-atalho="${id}"]`);
        const acao = passo == null ? item.querySelector('input') : item.querySelector(`[data-passo="${passo}"]`);
        (acao.disabled ? item.querySelector(':is(button,input):not(:disabled)') : acao)?.focus();
    }

    function carregar() {
        const atual = contexto();
        if (!atual || !navigator.onLine || atual.salvando) return;
        if (atual.consulta) return atual.consulta;

        const revisao = atual.revisao;
        atual.consulta = (async () => {
            try {
                const {data, error} = await cliente.rpc('suiri_navegacao_empresa_v1');
                if (contexto() !== atual || atual.revisao !== revisao) return;
                if (error) throw error;
                const atalhos = validarResposta(data, atual);
                const mudou = JSON.stringify(atalhos) !== JSON.stringify(atual.atalhos);
                atual.atalhos = atalhos;
                if (!atual.pronto) atual.mensagem = '';
                atual.pronto = true;
                if (mudou) suiriDesenharNav();
            } catch {
                if (!atual.pronto) atual.mensagem = 'Não foi possível carregar os atalhos.';
            } finally {
                atual.consulta = null;
                if (contexto() === atual && suiriTelaAtual === 'empresa' && !atual.salvando && !atual.rascunho) {
                    renderizar(atual);
                }
            }
        })();
        if (suiriTelaAtual === 'empresa' && !atual.pronto) renderizar(atual);
        return atual.consulta;
    }

    function abrirAjustes() {
        const atual = contexto();
        if (atual && !atual.salvando) atual.rascunho = null;
        if (atual && !atual.pronto && !navigator.onLine) atual.mensagem = 'Conecte-se para carregar os atalhos.';
        renderizar(atual);
        if (perfilAtual?.is_admin) void carregar();
    }

    async function gravar(atalhos) {
        const atual = contexto();
        if (!atual?.pronto || !perfilAtual?.is_admin || atual.salvando) return;
        if (!navigator.onLine) {
            atual.mensagem = 'Conecte-se para salvar os atalhos.';
            renderizar(atual);
            return;
        }
        atual.salvando = true;
        atual.revisao++;
        atual.mensagem = 'Salvando…';
        renderizar(atual);
        try {
            const {data, error} = await cliente.rpc('suiri_salvar_navegacao_empresa_v1', {p_atalhos: atalhos});
            if (contexto() !== atual) return;
            if (error) throw error;
            atual.atalhos = validarResposta(data, atual);
            atual.rascunho = null;
            atual.mensagem = atalhos === null ? 'Ordem padrão restaurada.' : 'Atalhos salvos.';
            suiriDesenharNav();
        } catch {
            atual.mensagem = 'Não foi possível salvar os atalhos. Tente novamente.';
        } finally {
            atual.salvando = false;
            if (contexto() === atual && suiriTelaAtual === 'empresa') renderizar(atual);
        }
    }

    form.addEventListener('submit', e => {
        e.preventDefault();
        const rascunho = contexto()?.rascunho;
        if (rascunho) void gravar(rascunho);
    });
    restaurar.addEventListener('click', () => void gravar(null));
    recarregar.addEventListener('click', () => abrirAjustes());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void carregar(); });
    window.addEventListener('online', () => void carregar());

    function atualizarPadrao() {
        const atual = contexto();
        if (suiriTelaAtual === 'empresa' && atual?.pronto && atual.atalhos === null && atual.rascunho === null) {
            renderizar(atual);
        }
    }

    window.suiriNavegacao = {carregar, abrirAjustes, atualizarPadrao, atalhos: () => contexto()?.atalhos ?? null};
})();
