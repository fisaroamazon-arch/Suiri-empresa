(() => {
    const el = id => document.getElementById(id);
    const pagina = el('conteudo-configuracoes');
    const cartao = pagina.querySelector('.cartao-geral');
    const titulo = cartao.querySelector('h2');
    const menu = el('suiri-menu-configuracoes');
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
        grupo.hidden = true;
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
    const controlePonto = document.createElement('label');
    controlePonto.className = 'suiri-ajuste';
    controlePonto.setAttribute('data-suiri-admin', '');
    controlePonto.innerHTML = `<div><strong>Livre ponto</strong><p>Ao desativar, este perfil fica dispensado de registrar entrada e saída.</p></div>
        <input type="checkbox" id="suiri-config-livre-ponto">`;
    const pontoConfig = controlePonto.querySelector('input');
    const pontoRelatorio = el('inspecao-controle-livre-ponto');
    dadosColab.append(controlePonto, el('suiri-cargos-editor'), editorNome, editorContrato);

    const padraoCargos = {administrador: 'Administrador', socio: 'Sócio', gerente: 'Gerente', funcionario: 'Funcionário'};
    let cargosEmpresa;
    let cargos = new Map();
    const editorCatalogo = document.createElement('details');
    editorCatalogo.className = 'funcionario-secao';
    editorCatalogo.setAttribute('data-suiri-admin', '');
    editorCatalogo.innerHTML = `<summary>Gerenciar nomes dos cargos</summary>
        <form class="suiri-form">
            <label>Cargo<select aria-label="Cargo para editar"></select></label>
            <label>Nome do cargo<input type="text" maxlength="60" required></label>
            <button type="submit" class="btn-secundario">Salvar cargo</button>
            <p role="status"></p>
        </form>`;
    const formCargo = editorCatalogo.querySelector('form');
    const campoCargo = formCargo.querySelector('select');
    const nomeCargo = formCargo.querySelector('input');
    const salvarCargo = formCargo.querySelector('button');
    const statusCargo = formCargo.querySelector('[role="status"]');
    const cargoPerfil = dadosColab.querySelector('#suiri-cargo-personalizado');
    agrupar('equipe', 'Equipe, cargos e permissões', [editorCatalogo, editorEquipe]);

    const rotuloCargo = codigo => cargos.get(codigo) || padraoCargos[codigo];
    const cargoDe = pessoa => rotuloCargo(pessoa.suiri_cargo_personalizado) || rotuloCargo(
        pessoa.is_admin ? 'administrador' : pessoa.is_socio ? 'socio' : pessoa.is_gerente ? 'gerente' : 'funcionario');

    function atualizarCamposCargos() {
        const selecao = campoCargo.value;
        const codigos = [...new Set([...Object.keys(padraoCargos), ...cargos.keys()])];
        campoCargo.replaceChildren(new Option('Criar novo cargo…', ''), ...codigos.map(codigo => new Option(rotuloCargo(codigo), codigo)));
        campoCargo.value = codigos.includes(selecao) ? selecao : '';
        nomeCargo.value = rotuloCargo(campoCargo.value) || '';
        salvarCargo.disabled = cargosEmpresa !== empresaAtualId || !perfilAtual?.is_admin;
        cargoPerfil.replaceChildren(new Option('Usar o nome do cargo padrão', ''),
            ...codigos.filter(codigo => !Object.hasOwn(padraoCargos, codigo)).map(codigo => new Option(rotuloCargo(codigo), codigo)));
        cargoPerfil.value = mapaPerfis[el('suiri-config-colaborador').value]?.suiri_cargo_personalizado || '';
        cargoPerfil.disabled = salvarCargo.disabled;
        document.querySelectorAll('[data-nome-cargo]').forEach(rotulo => {
            rotulo.textContent = rotuloCargo(rotulo.dataset.nomeCargo);
        });
    }

    async function carregarCargos() {
        const empresa = empresaAtualId;
        const uid = usuarioAtual?.id;
        if (!empresa || !uid) return;
        if (cargosEmpresa !== empresa) {
            cargosEmpresa = undefined;
            cargos = new Map();
            atualizarCamposCargos();
        }
        const {data, error} = await cliente.from('suiri_cargos').select('codigo,nome').eq('empresa_id', empresa).order('nome');
        if (empresaAtualId !== empresa || usuarioAtual?.id !== uid) return;
        if (error) {
            statusCargo.textContent = 'Não foi possível consultar os cargos da empresa.';
            return;
        }
        cargosEmpresa = empresa;
        cargos = new Map(data.map(({codigo, nome}) => [codigo, nome]));
        statusCargo.textContent = '';
        atualizarCamposCargos();
    }

    campoCargo.addEventListener('change', () => { nomeCargo.value = rotuloCargo(campoCargo.value) || ''; });
    formCargo.addEventListener('submit', async evento => {
        evento.preventDefault();
        const empresa = empresaAtualId;
        const uid = usuarioAtual?.id;
        const nome = nomeCargo.value.trim();
        if (!nome || salvarCargo.disabled || !perfilAtual?.is_admin || cargosEmpresa !== empresa) return;
        const codigo = campoCargo.value || 'personalizado_' + crypto.randomUUID();
        salvarCargo.disabled = true;
        const tabela = cliente.from('suiri_cargos');
        try {
            const alteracao = cargos.has(codigo) ? tabela.update({nome}).eq('empresa_id', empresa).eq('codigo', codigo)
                : tabela.insert({empresa_id: empresa, codigo, nome});
            const {data, error} = await alteracao.select('codigo,nome').single();
            if (empresaAtualId !== empresa || usuarioAtual?.id !== uid) return;
            if (error || !data) throw error;
            cargos.set(data.codigo, data.nome);
            atualizarCamposCargos();
            campoCargo.value = data.codigo;
            nomeCargo.value = data.nome;
            window.prepararTelaAdministracao();
            statusCargo.textContent = 'Cargo salvo.';
        } catch {
            if (empresaAtualId === empresa && usuarioAtual?.id === uid) statusCargo.textContent = 'Não foi possível salvar. Confira se o nome já está em uso.';
        } finally {
            if (empresaAtualId === empresa && usuarioAtual?.id === uid) salvarCargo.disabled = false;
        }
    });

    function atualizarPontoRelatorio(id) {
        const pessoa = mapaPerfis[id];
        pontoRelatorio.checked = pessoa?.suiri_livre_ponto !== false;
        pontoRelatorio.disabled = !perfilAtual?.is_admin || typeof pessoa?.suiri_livre_ponto !== 'boolean';
        el('inspecao-livre-ponto').textContent = pessoa?.suiri_livre_ponto === false
            ? 'Livre ponto desativado · dispensado de registrar ponto' : 'Livre ponto ativo';
    }

    function vincularPonto(campo, seletor) {
        campo.addEventListener('change', async () => {
            const id = el(seletor).value;
            const uid = usuarioAtual?.id;
            const empresa = empresaAtualId;
            if (!id || !perfilAtual?.is_admin || !mapaPerfis[id]) return;
            campo.disabled = true;
            try {
                const {data, error} = await cliente.from('perfis').update({suiri_livre_ponto: campo.checked})
                    .eq('empresa_id', empresa).eq('id', id).select('suiri_livre_ponto').single();
                if (empresaAtualId !== empresa || usuarioAtual?.id !== uid) return;
                if (error || !data) throw error;
                mapaPerfis[id].suiri_livre_ponto = data.suiri_livre_ponto;
                if (id === uid) {
                    perfilAtual.suiri_livre_ponto = data.suiri_livre_ponto;
                    void window.carregarStatusPonto();
                }
                window.mostrarToast('Livre ponto atualizado.');
            } catch {
                if (empresaAtualId === empresa && usuarioAtual?.id === uid) window.mostrarToast('Não foi possível atualizar o Livre ponto.', 'erro');
            } finally {
                if (empresaAtualId === empresa && usuarioAtual?.id === uid) {
                    atualizarPontoRelatorio(el('select-inspecionar-colab').value);
                    const selecionado = mapaPerfis[el('suiri-config-colaborador').value];
                    pontoConfig.checked = selecionado?.suiri_livre_ponto !== false;
                    pontoConfig.disabled = !perfilAtual?.is_admin || typeof selecionado?.suiri_livre_ponto !== 'boolean';
                }
            }
        });
    }
    vincularPonto(pontoConfig, 'suiri-config-colaborador');
    vincularPonto(pontoRelatorio, 'select-inspecionar-colab');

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
    const aparencia = agrupar('aparencia', 'Aparência', [el('suiri-tema').closest('.suiri-ajuste'),
        el('suiri-visual').closest('.suiri-visual-ajustes'), el('suiri-gestos').closest('.suiri-ajuste')]);
    const notificacoes = pagina.querySelector('.suiri-alertas-ajustes');
    notificacoes.querySelector('h2')?.remove();
    notificacoes.classList.remove('cartao-geral');
    const avisos = agrupar('notificacoes', 'Notificações', [notificacoes]);
    const conta = agrupar('conta', 'Conta e aplicativo', [cartao.querySelector('.suiri-baixar-apk'),
        cartao.querySelector('[onclick="fazerLogoff()"]'), cartao.querySelector('.suiri-zona-exclusao'),
        el('fila-antiga-aviso')]);
    agrupar('navegacao', 'Atalhos do menu', [el('suiri-ajustes-navegacao')]);
    agrupar('convites', 'Convidar usuário', []);
    const principais = ['aparencia', 'notificacoes', 'conta'];
    const empresaEquipe = ['empresa', 'funcionamento', 'equipe', 'convites', 'categorias', 'ferramentas', 'gamificacao', 'navegacao'];
    const podeAbrirSecao = chave => principais.includes(chave)
        || (chave === 'equipe' && podeEditarEquipe())
        || (chave === 'empresa' && (podeEditarEquipe() || window.podeSuiri('setores')))
        || (chave === 'categorias' && ['compras', 'gestao'].some(window.podeSuiri))
        || (empresaEquipe.includes(chave) && !!perfilAtual?.is_admin);

    const subMenu = document.createElement('details');
    const resumoEmpresa = document.createElement('summary');
    resumoEmpresa.textContent = 'Empresa e equipe';
    subMenu.append(resumoEmpresa);
    const botoes = new Map();
    let secaoAtual = 'aparencia';
    for (const chave of [...principais, ...empresaEquipe]) {
        const grupo = grupos.get(chave);
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.dataset.secaoConfig = chave;
        botao.setAttribute('aria-controls', grupo.id);
        botao.textContent = grupo.querySelector('summary').textContent;
        (principais.includes(chave) ? menu : subMenu).append(botao);
        botoes.set(chave, botao);
    }
    menu.append(subMenu);
    cartao.append(aparencia, avisos, conta);

    function prepararMenu() {
        for (const [chave, botao] of botoes) {
            botao.hidden = !podeAbrirSecao(chave);
            if (chave === secaoAtual && !pagina.classList.contains('oculto')) {
                botao.setAttribute('aria-current', 'page');
            } else botao.removeAttribute('aria-current');
        }
        subMenu.hidden = !empresaEquipe.some(podeAbrirSecao);
        if (empresaEquipe.includes(secaoAtual) && !pagina.classList.contains('oculto')) subMenu.open = true;
    }

    function mostrarSecao(chave = secaoAtual) {
        secaoAtual = grupos.has(chave) && podeAbrirSecao(chave) ? chave : 'aparencia';
        for (const [id, grupo] of grupos) {
            const aberto = id === secaoAtual;
            grupo.hidden = !aberto;
            grupo.open = aberto;
        }
        titulo.textContent = botoes.get(secaoAtual).textContent;
        prepararMenu();
    }

    function selecionarColaborador(id) {
        const pessoa = podeEditarEquipe() && mapaPerfis[id];
        dadosColab.hidden = !pessoa;
        if (!pessoa) return;
        pontoConfig.checked = pessoa.suiri_livre_ponto !== false;
        pontoConfig.disabled = !perfilAtual.is_admin || typeof pessoa.suiri_livre_ponto !== 'boolean';
        if (perfilAtual.is_admin) {
            window.carregarDetalhesCargos(id);
            cargoPerfil.value = pessoa.suiri_cargo_personalizado || '';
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
        if (!podeAbrirSecao(secaoAtual) && !pagina.classList.contains('oculto')) mostrarSecao('aparencia');
        prepararMenu();
        window.suiriConvites?.atualizarAdmin();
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
        if (!grupos.has(chave) || !podeAbrirSecao(chave)) return;
        const veioDoMenu = menu.contains(atalho);
        if (veioDoMenu) el('suiri-menu-lateral').close();
        window.alternarTelas('configuracoes', chave);
        if (chave === 'equipe' && !veioDoMenu) {
            const id = el('select-inspecionar-colab').value;
            el('suiri-config-colaborador').value = id;
            selecionarColaborador(id);
        }
        titulo.tabIndex = -1;
        titulo.focus({preventScroll: true});
    });
    window.suiriConfiguracoes = {horarios, atualizar, selecionarColaborador, podeEditarEquipe,
        atualizarPontoRelatorio, carregarCargos, cargoDe, mostrarSecao, prepararMenu};
})();
