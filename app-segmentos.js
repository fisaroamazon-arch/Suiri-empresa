(() => {
    const el = id => document.getElementById(id);
    const seletores = ['admin-select-novo-setor', 'select-setor-tarefa', 'select-setor-aviso', 'filtro-setor-relatorio'];
    let modelos;
    let configuracao = null;
    let contexto = null;
    let consulta = 0;
    let gravando = false;

    const sessao = () => usuarioAtual?.id && empresaAtualId != null ? usuarioAtual.id + ':' + empresaAtualId : null;
    const dadosAtuais = () => contexto && contexto === sessao() ? configuracao : null;

    async function carregarModelos() {
        if (!modelos) {
            modelos = Promise.resolve(cliente.from('suiri_modelos_segmento')
                .select('codigo,nome,cnaes').order('nome'))
                .then(({data, error}) => {
                    if (error) throw error;
                    return Array.isArray(data) ? data : [];
                }).catch(() => {
                    modelos = null;
                    return [];
                });
        }
        return modelos;
    }

    function preencherModelos(select, lista, inicial) {
        select.replaceChildren(new Option(inicial, ''), ...lista.map(m => new Option(m.nome, m.codigo)));
    }

    async function prepararCadastro(cnae, cnpj) {
        const grupo = el('onboarding-grupo-modelo');
        if (!grupo || !cliente) return;
        const select = el('onboarding-modelo-empresa');
        grupo.hidden = true;
        select.value = '';
        const lista = await carregarModelos();
        if (!lista.length || window.cnpjConfirmado !== cnpj || el('modal-onboarding-cnpj').classList.contains('oculto')) return;
        preencherModelos(select, lista, 'Escolher depois');
        const codigo = String(cnae ?? '').replace(/\D/g, '');
        const sugerido = lista.find(m => m.cnaes.includes(codigo));
        select.value = sugerido?.codigo || '';
        el('onboarding-modelo-sugestao').textContent = sugerido
            ? 'Modelo inicial sugerido pela atividade principal do CNPJ.'
            : 'Para uma nova empresa, escolha um modelo inicial.';
        grupo.hidden = false;
    }

    function rotulo(codigo, padrao = 'Sem setor') {
        if (codigo === 'todos') return 'Geral';
        return dadosAtuais()?.setores.find(s => s.codigo === codigo)?.nome || codigo || padrao;
    }

    function aplicarSetores(dados) {
        configuracao = dados;
        for (const id of seletores) {
            const select = el(id);
            if (!select) continue;
            const anterior = select.value;
            const geral = select.querySelector('option[value="todos"]');
            const opcoes = dados.setores.map(s => new Option(s.nome, s.codigo));
            if (geral) {
                if (id === 'select-setor-tarefa') opcoes.push(geral);
                else opcoes.unshift(geral);
            }
            select.replaceChildren(...opcoes);
            if (opcoes.some(o => o.value === anterior)) select.value = anterior;
            else if (id === 'select-setor-tarefa' && opcoes.some(o => o.value === 'frente')) select.value = 'frente';
        }
        const tagSetor = el('tag-meu-setor');
        if (tagSetor) tagSetor.textContent = rotulo(perfilAtual?.setor, '');
    }

    async function carregarSetores() {
        const chave = sessao();
        if (contexto !== chave) configuracao = null;
        contexto = chave;
        const chamada = ++consulta;
        if (!chave) return;
        try {
            const {data, error} = await cliente.rpc('suiri_setores_empresa_v1');
            if (!error && Array.isArray(data?.setores) && consulta === chamada && chave === sessao()) {
                aplicarSetores(data);
                window.suiriDesenharNav?.();
            }
        } catch {
            // O cadastro segue disponível quando a lista não pode ser carregada.
        }
    }

    function renderizarAjustes(lista) {
        const dados = dadosAtuais();
        const secao = el('suiri-ajustes-setores');
        if (!secao) return;
        secao.hidden = !dados || !perfilAtual?.is_admin;
        if (secao.hidden) return;

        const select = el('suiri-modelo-empresa');
        preencherModelos(select, lista, 'Escolher modelo');
        select.value = dados.modelo || '';
        select.disabled = !lista.length;
        el('suiri-aplicar-modelo').disabled = !select.value;
        const painel = el('suiri-lista-setores');
        painel.replaceChildren();
        for (const setor of dados.setores) {
            const form = document.createElement('form');
            form.className = 'suiri-ajuste';
            const input = document.createElement('input');
            input.type = 'text';
            input.required = true;
            input.maxLength = 80;
            input.value = setor.nome;
            input.setAttribute('aria-label', 'Nome de ' + setor.nome);
            const btn = document.createElement('button');
            btn.type = 'submit';
            btn.className = 'btn-secundario';
            btn.textContent = 'Renomear';
            form.append(input, btn);
            form.addEventListener('submit', ev => {
                ev.preventDefault();
                editar('suiri_salvar_setor_empresa_v1', {p_codigo: setor.codigo, p_nome: input.value}, btn, 'Setor renomeado.');
            });
            painel.append(form);
        }
    }

    async function abrirAjustes() {
        const chave = sessao();
        if (!dadosAtuais() || !perfilAtual?.is_admin) {
            const secao = el('suiri-ajustes-setores');
            if (secao) secao.hidden = true;
            return;
        }
        const lista = await carregarModelos();
        if (chave === sessao() && !gravando) renderizarAjustes(lista);
    }

    async function editar(rpc, params, botao, mensagem) {
        const chave = sessao();
        if (!dadosAtuais() || !perfilAtual?.is_admin || gravando) return false;
        gravando = true;
        botao.disabled = true;
        const status = el('suiri-setores-status');
        status.textContent = 'Salvando…';
        try {
            const {data, error} = await cliente.rpc(rpc, params);
            if (chave !== sessao()) return false;
            if (error || !Array.isArray(data?.setores)) throw error || new Error('Alteração indisponível.');
            aplicarSetores(data);
            suiriDesenharNav();
            window.suiriNavegacao?.atualizarPadrao();
            const lista = await carregarModelos();
            if (chave !== sessao()) return false;
            renderizarAjustes(lista);
            status.textContent = mensagem;
            return true;
        } catch (erro) {
            if (chave === sessao()) status.textContent = erro.message || 'Não foi possível salvar.';
            return false;
        } finally {
            gravando = false;
            if (chave === sessao() && botao.isConnected) {
                botao.disabled = botao.id === 'suiri-aplicar-modelo' && !el('suiri-modelo-empresa').value;
            }
        }
    }

    const cartao = el('conteudo-configuracoes')?.querySelector('.cartao-geral');
    if (cartao) {
        cartao.querySelector('.suiri-zona-exclusao').insertAdjacentHTML('beforebegin', `
            <section id="suiri-ajustes-setores" data-suiri-admin hidden>
                <h3>Modelo e setores da empresa</h3>
                <form id="suiri-form-modelo" class="suiri-form">
                    <label for="suiri-modelo-empresa">Segmento</label>
                    <select id="suiri-modelo-empresa"></select>
                    <button id="suiri-aplicar-modelo" class="btn-secundario" type="submit" disabled>Aplicar modelo</button>
                    <small>Adiciona setores sugeridos, preserva os nomes atuais e define a ordem padrão dos atalhos.</small>
                </form>
                <form id="suiri-form-novo-setor" class="suiri-form">
                    <label for="suiri-novo-setor">Novo setor</label>
                    <input id="suiri-novo-setor" maxlength="80" required>
                    <button id="suiri-adicionar-setor" class="btn-secundario" type="submit">Adicionar setor</button>
                </form>
                <div id="suiri-lista-setores"></div>
                <p id="suiri-setores-status" class="status-texto" role="status"></p>
            </section>`);
        el('suiri-modelo-empresa').addEventListener('change', () => {
            el('suiri-aplicar-modelo').disabled = !el('suiri-modelo-empresa').value || gravando;
        });
        el('suiri-form-modelo').addEventListener('submit', ev => {
            ev.preventDefault();
            editar('suiri_aplicar_modelo_empresa_v1', {p_modelo: el('suiri-modelo-empresa').value},
                el('suiri-aplicar-modelo'), 'Modelo aplicado. Confira os setores.');
        });
        el('suiri-form-novo-setor').addEventListener('submit', async ev => {
            ev.preventDefault();
            const input = el('suiri-novo-setor');
            if (await editar('suiri_salvar_setor_empresa_v1', {p_codigo: null, p_nome: input.value},
                el('suiri-adicionar-setor'), 'Setor adicionado.')) input.value = '';
        });
    }

    window.suiriSegmentos = {prepararCadastro, carregarSetores, abrirAjustes, rotulo,
        ordemTelas: () => dadosAtuais()?.ordem_telas || []};
})();
