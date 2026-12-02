(() => {
    const el = id => document.getElementById(id);
    const pagina = el('conteudo-configuracoes');
    const cartao = pagina.querySelector('.cartao-geral');
    const horarioPadrao = {
        suiri_historico_inicio: '06:00',
        suiri_historico_fim: '23:30',
        suiri_entrada_prevista: '09:30',
        suiri_falta_a_partir: '14:30'
    };
    const podeEditarEquipe = () => !!(perfilAtual?.is_admin || perfilAtual?.is_socio || perfilAtual?.is_gerente);
    const empresaDaSessao = () => empresaAtualId != null && String(dadosEmpresaAtual?.id) === String(empresaAtualId)
        ? dadosEmpresaAtual : null;

    function horarios() {
        const empresa = empresaDaSessao();
        return Object.fromEntries(Object.entries(horarioPadrao).map(([chave, padrao]) =>
            [chave, empresa?.[chave]?.slice(0, 5) || padrao]));
    }

    const grupos = new Map();
    function agrupar(id, titulo, nodes) {
        const grupo = document.createElement('details');
        grupo.id = 'suiri-config-' + id;
        grupo.className = 'suiri-config-grupo';
        const resumo = document.createElement('summary');
        resumo.textContent = titulo;
        const corpo = document.createElement('div');
        corpo.className = 'suiri-config-corpo';
        corpo.append(...nodes.filter(Boolean));
        grupo.append(resumo, corpo);
        cartao.append(grupo);
        grupos.set(id, grupo);
        return grupo;
    }

    const empresa = el('ajustes-empresa-nome').closest('.suiri-ajuste');
    agrupar('empresa', 'Empresa, ponto e setores', [empresa, el('suiri-ajustes-setores')]);
    const formulario = document.createElement('form');
    formulario.id = 'suiri-form-horarios';
    formulario.className = 'suiri-form';
    formulario.innerHTML = `
        <p>Horários do painel Ao vivo. O histórico e os avisos de presença usam a janela do mesmo dia.</p>
        <div class="suiri-grid">
            <label>Início do histórico<input type="time" name="suiri_historico_inicio" required></label>
            <label>Fim do histórico<input type="time" name="suiri_historico_fim" required></label>
            <label>Entrada prevista<input type="time" name="suiri_entrada_prevista" required></label>
            <label>Indicar falta a partir de<input type="time" name="suiri_falta_a_partir" required></label>
        </div>
        <button type="submit" class="btn-secundario">Salvar horários</button>
        <p role="status"></p>`;
    const funcionamento = agrupar('funcionamento', 'Funcionamento', [formulario]);
    funcionamento.setAttribute('data-suiri-admin', '');

    const editorEquipe = document.createElement('div');
    editorEquipe.innerHTML = `
        <label for="suiri-config-colaborador">Funcionário</label>
        <select id="suiri-config-colaborador"><option value="">Selecione um funcionário…</option></select>
        <div id="suiri-config-dados-colaborador" hidden></div>`;
    const dadosColab = editorEquipe.querySelector('#suiri-config-dados-colaborador');
    const editorNome = el('bloco-modificar-nome-inspecao');
    const editorContrato = el('bloco-contrato-salario-inspecao');
    dadosColab.append(el('suiri-cargos-editor'), editorNome, editorContrato);
    const equipe = agrupar('equipe', 'Equipe, cargos e permissões', [editorEquipe]);

    const catalogo = document.createElement('button');
    catalogo.type = 'button';
    catalogo.className = 'btn-secundario';
    catalogo.textContent = 'Editar cardápio de consumo';
    catalogo.setAttribute('data-suiri-catalogo', '');
    catalogo.addEventListener('click', () => window.abrirModalGerenciarCardapio());
    agrupar('categorias', 'Categorias e catálogo', [el('suiri-categorias-ajustes'), catalogo]);
    const ferramentas = agrupar('ferramentas', 'Ferramentas da empresa', [el('suiri-ranking-ajustes')]);
    ferramentas.setAttribute('data-suiri-admin', '');
    const recompensas = window.suiriCriarEditorRecompensas();
    const gamificacao = agrupar('gamificacao', 'Gamificação e recompensas', [recompensas.editor]);
    gamificacao.setAttribute('data-suiri-admin', '');
    gamificacao.addEventListener('toggle', () => { if (gamificacao.open) recompensas.abrir(); });
    agrupar('aparencia', 'Aparência e navegação', [el('suiri-tema').closest('.suiri-ajuste'),
        el('suiri-visual').closest('.suiri-visual-ajustes'), el('suiri-gestos').closest('.suiri-ajuste'),
        el('suiri-ajustes-navegacao')]);
    const notificacoes = pagina.querySelector('.suiri-alertas-ajustes');
    notificacoes.querySelector('h2')?.remove();
    notificacoes.classList.remove('cartao-geral');
    agrupar('notificacoes', 'Notificações', [notificacoes]);
    agrupar('conta', 'Conta e aplicativo', [cartao.querySelector('.suiri-baixar-apk'),
        cartao.querySelector('[onclick="fazerLogoff()"]'), cartao.querySelector('.suiri-zona-exclusao'),
        el('fila-antiga-aviso')]);

    function selecionarColaborador(id) {
        const pessoa = podeEditarEquipe() && mapaPerfis[id];
        dadosColab.hidden = !pessoa;
        if (!pessoa) return;
        if (perfilAtual.is_admin) {
            window.carregarDetalhesCargos(id);
            el('admin-select-novo-setor').value = pessoa.setor || '';
        }
        editorNome.classList.toggle('oculto', !(perfilAtual.is_admin || perfilAtual.is_socio));
        el('input-novo-nome-inspecao').value = pessoa.nome || '';
        el('input-novo-whatsapp-inspecao').value = pessoa.telefone_whatsapp || '';
        const tipo = pessoa.tipo_contrato || 'fixo';
        el('select-inspecao-tipo-contrato').value = tipo;
        el('input-inspecao-data-admissao').value = pessoa.data_admissao || '';
        el('input-inspecao-salario-base').value = pessoa.salario_base || '';
        el('input-inspecao-valor-diaria').value = pessoa.valor_diaria || '';
        dadosColab.querySelectorAll('.chk-folga-semana').forEach(campo => {
            campo.checked = (pessoa.dias_folga_semana || []).includes(campo.value);
        });
        window.alternarCamposContratoInspecao(tipo);
    }
    el('suiri-config-colaborador').addEventListener('change', e => selecionarColaborador(e.target.value));

    const botaoSalvar = formulario.querySelector('button');
    const status = formulario.querySelector('[role="status"]');
    let salvando = false;
    function atualizar() {
        equipe.hidden = !podeEditarEquipe();
        recompensas.atualizarSessao();
        if (gamificacao.open) recompensas.abrir();
        const empresa = empresaDaSessao();
        if (!empresa || formulario.dataset.empresa !== String(empresa.id) || formulario.dataset.usuario !== usuarioAtual?.id ||
            (!formulario.dataset.disponivel && Object.hasOwn(empresa, 'suiri_historico_inicio'))) {
            formulario.dataset.empresa = empresa?.id ?? '';
            formulario.dataset.usuario = usuarioAtual?.id ?? '';
            for (const [nome, valor] of Object.entries(horarios())) formulario.elements[nome].value = valor;
            status.textContent = '';
        }
        const disponivel = Object.hasOwn(empresa || {}, 'suiri_historico_inicio');
        formulario.dataset.disponivel = disponivel ? 'sim' : '';
        botaoSalvar.disabled = salvando || !perfilAtual?.is_admin || !disponivel;
        if (perfilAtual?.is_admin && empresa && !disponivel) status.textContent = 'A edição dos horários depende da atualização do banco.';
    }
    formulario.addEventListener('submit', async evento => {
        evento.preventDefault();
        if (!perfilAtual?.is_admin || botaoSalvar.disabled) return;
        const payload = Object.fromEntries(new FormData(formulario));
        if (!Object.values(payload).every(valor => /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(valor))) {
            status.textContent = 'Preencha os quatro horários.';
            return;
        }
        if (payload.suiri_historico_inicio >= payload.suiri_historico_fim || payload.suiri_entrada_prevista >= payload.suiri_falta_a_partir) {
            status.textContent = 'O horário de início deve vir antes do horário final.';
            return;
        }
        const id = empresaAtualId;
        const uid = usuarioAtual?.id;
        salvando = true;
        atualizar();
        status.textContent = 'Salvando…';
        try {
            const { data, error } = await cliente.from('empresas').update(payload).eq('id', id).select('*').single();
            if (uid !== usuarioAtual?.id || id !== empresaAtualId) return;
            if (error || String(data?.id) !== String(id)) throw error || new Error('Empresa indisponível.');
            dadosEmpresaAtual = data;
            status.textContent = 'Horários salvos.';
        } catch {
            if (uid === usuarioAtual?.id && id === empresaAtualId) status.textContent = 'Não foi possível salvar os horários.';
        } finally {
            salvando = false;
            if (uid === usuarioAtual?.id && id === empresaAtualId) atualizar();
        }
    });

    document.addEventListener('click', evento => {
        const atalho = evento.target.closest('[data-secao-config]');
        if (!atalho) return;
        const chave = atalho.dataset.secaoConfig;
        window.alternarTelas('configuracoes');
        const grupo = grupos.get(chave);
        if (!grupo || grupo.hidden) return;
        if (chave === 'equipe') {
            const id = el('select-inspecionar-colab').value;
            el('suiri-config-colaborador').value = id;
            selecionarColaborador(id);
        }
        grupo.open = true;
        grupo.scrollIntoView({block: 'start'});
        grupo.querySelector('summary').focus({preventScroll: true});
    });
    window.suiriConfiguracoes = {horarios, atualizar, selecionarColaborador, podeEditarEquipe};
})();
