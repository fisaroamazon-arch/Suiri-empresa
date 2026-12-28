(() => {
    const el = id => document.getElementById(id);
    const pagina = el('conteudo-configuracoes');
    const cartao = pagina.querySelector('.cartao-geral');
    const cartaoEmpresa = el('conteudo-minha-empresa').querySelector('.cartao-geral');
    const cartaoEquipe = el('suiri-equipe-cartao');
    const titulo = cartao.querySelector('h2');
    const menu = el('suiri-menu-configuracoes');
    const horarioPadrao = {
        suiri_historico_inicio: '06:00',
        suiri_historico_fim: '20:00',
        suiri_entrada_prevista: '09:30',
        suiri_falta_a_partir: '14:30'
    };
    const podeEditarEquipe = () => !!perfilAtual?.is_admin || ['setores', 'financeiro'].some(window.podeSuiri);
    const empresaDaSessao = () => empresaAtualId != null && String(dadosEmpresaAtual?.id) === String(empresaAtualId)
        ? dadosEmpresaAtual : null;

    function horarios() {
        const empresa = empresaDaSessao();
        return Object.fromEntries(Object.entries(horarioPadrao).map(([chave, padrao]) =>
            [chave, empresa?.[chave]?.slice(0, 5) || padrao]));
    }

    const grupos = new Map();
    const areas = new Map();
    function agrupar(id, titulo, nodes, area = 'empresa') {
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
        const destino = {configuracoes:cartao,empresa:cartaoEmpresa,admin:cartaoEquipe}[area];
        destino.append(grupo);
        grupos.set(id, grupo);
        areas.set(id, area);
        return grupo;
    }

    const empresa = el('ajustes-empresa-nome').closest('.suiri-ajuste');
    agrupar('empresa', 'Cadastro, ponto e setores', [empresa, el('suiri-ajustes-setores')]);
    const formulario = document.createElement('form');
    formulario.id = 'suiri-form-horarios';
    formulario.className = 'suiri-form';
    formulario.innerHTML = `
        <p>Defina os horários de presença e o período padrão do histórico da empresa. Cada pessoa com acesso ao painel pode salvar seu próprio período em Ao vivo.</p>
        <div class="suiri-grid">
            <label>Início padrão do histórico<input type="time" name="suiri_historico_inicio" required></label>
            <label>Fim padrão do histórico<input type="time" name="suiri_historico_fim" required></label>
            <label>Entrada prevista<input type="time" name="suiri_entrada_prevista" required></label>
            <label>Indicar falta a partir de<input type="time" name="suiri_falta_a_partir" required></label>
        </div>
        <button type="submit" class="btn-secundario">Salvar horários</button>
        <p role="status"></p>`;
    const funcionamento = agrupar('funcionamento', 'Funcionamento', [formulario]);
    funcionamento.setAttribute('data-suiri-admin', '');

    const editorEquipe = document.createElement('div');
    editorEquipe.innerHTML = `
        <select id="suiri-config-colaborador" aria-label="Funcionário" hidden data-suiri-nativo><option value="">Selecione um funcionário…</option></select>
        <div id="equipe-diretorio">
            <label class="equipe-busca">
                <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg>
                <input type="search" id="equipe-busca" aria-label="Buscar por nome, cargo ou setor" placeholder="Nome, cargo ou setor" autocomplete="off">
            </label>
            <div id="equipe-lista"></div>
        </div>
        <div id="suiri-config-dados-colaborador" hidden></div>`;
    const dadosColab = editorEquipe.querySelector('#suiri-config-dados-colaborador');
    const editorNome = el('bloco-modificar-nome-inspecao');
    const editorContrato = el('bloco-contrato-salario-inspecao');
    const editorSetor = el('funcionario-setor');
    editorSetor.setAttribute('data-suiri-permissao', 'setores');
    editorContrato.setAttribute('data-suiri-permissao', 'financeiro');
    const controlePonto = document.createElement('label');
    controlePonto.className = 'suiri-ajuste';
    controlePonto.setAttribute('data-suiri-admin', '');
    controlePonto.innerHTML = `<div><strong>Livro ponto</strong><p>Ao desativar, este perfil fica dispensado de registrar entrada e saída.</p></div>
        <input type="checkbox" id="suiri-config-livre-ponto">`;
    const pontoConfig = controlePonto.querySelector('input');
    const controleMissao = document.createElement('label');
    controleMissao.className = 'suiri-ajuste';
    controleMissao.setAttribute('data-suiri-admin', '');
    controleMissao.innerHTML = '<div><strong>Participa de missões</strong><p>Independente do livro ponto. Desativar preserva o histórico e impede novas execuções.</p></div><input type="checkbox" id="suiri-config-participa-missoes">';
    const missaoConfig = controleMissao.querySelector('input');
    const cabFicha=document.createElement('div');cabFicha.className='suiri-ficha-cabecalho';
    const nomeFicha=document.createElement('strong'),cargoFicha=document.createElement('small');cabFicha.append(nomeFicha,cargoFicha);
    const acoesFicha=document.createElement('div');
    acoesFicha.className='equipe-acoes-ficha';
    const voltarEquipe=document.createElement('button');
    voltarEquipe.type='button';
    voltarEquipe.textContent='Voltar à lista';
    voltarEquipe.id='equipe-voltar';
    acoesFicha.append(voltarEquipe);
    dadosColab.append(acoesFicha,cabFicha);
    const criarSecao=(nome,nodes,perm)=>{const d=document.createElement('details');d.className='suiri-ficha-secao';const summary=document.createElement('summary');summary.textContent=nome;d.append(summary,...nodes.filter(Boolean));if(perm==='admin')d.dataset.suiriAdmin='';else if(perm)d.dataset.suiriPermissao=perm;return d;};
    const cadastro=criarSecao('Cadastro e dados pessoais',[editorNome],'admin');
    const cargosPerfil=criarSecao('Cargos, permissões e setor',[el('suiri-cargos-editor'),editorSetor]);
    const pontoFicha=criarSecao('Livro ponto e jornada',[controlePonto,el('inspecao-livre-ponto'),el('select-status-presenca-inspecao').closest('[data-suiri-permissao]'),el('bloco-ajuste-ponto-inspecao')],'ponto');
    const missoesFicha=criarSecao('Missões e desempenho',[controleMissao,el('inspecao-ultimas-acoes').parentElement]);
    const abrirRelatorio=document.createElement('button');
    abrirRelatorio.type='button';
    abrirRelatorio.textContent='Desempenho';
    abrirRelatorio.dataset.suiriPermissao='relatorios';
    abrirRelatorio.addEventListener('click',()=>{
        const id=el('suiri-config-colaborador').value;
        if(id && mapaPerfis[id] && window.podeSuiri('relatorios')) window.irParaRelatorioFuncionario(id,'produtividade');
    });
    acoesFicha.append(abrirRelatorio);
    const financeiroFicha=criarSecao('Salário, vales e consumo',[editorContrato,el('inspecao-dados-financeiros'),el('inspecao-lista-consumo-fechamento').parentElement,el('atalho-vale-inspecao'),el('inspecao-botoes-quitar')],'financeiro');
    const acessoFicha=criarSecao('Gerenciamento de acesso',[el('resultado-inspecao-colab').querySelector('[onclick*="resetarSenhaColaboradorModal"]').parentElement,el('resultado-inspecao-colab').querySelector('[onclick*="excluirColaboradorModal"]')],'admin');
    // A ficha conserva todos os elementos e IDs usados pelas operações existentes.
    dadosColab.append(cadastro,cargosPerfil,pontoFicha,missoesFicha,financeiroFicha,acessoFicha);
    const registroOriginal=el('resultado-inspecao-colab');
    registroOriginal.setAttribute('aria-hidden','true');
    registroOriginal.hidden=true;
    const campoLegado=el('select-inspecionar-colab');campoLegado.dataset.suiriNativo='';campoLegado.hidden=true;
    document.querySelector('label[for="select-inspecionar-colab"]').hidden=true;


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
    const inspecao = el('bloco-funcionarios-admin');
    inspecao.firstElementChild.remove();
    inspecao.classList.remove('cartao-geral', 'cartao-admin');
    agrupar('registros', 'Registros, Livro ponto e pagamentos', [], 'admin');
    editorEquipe.append(inspecao);
    const vales = el('cartao-financeiro-gerencial');
    vales.hidden = false;
    vales.classList.remove('cartao-geral');
    agrupar('equipe', 'Ficha individual da equipe', [editorEquipe, editorCatalogo], 'admin');
    agrupar('vales', 'Vales da equipe', [vales], 'admin');
    const consumoEquipe=el('form-consumo-equipe');
    agrupar('consumo-equipe','Registrar consumo da equipe',[consumoEquipe],'admin');
    consumoEquipe.addEventListener('submit',evento=>{
        evento.preventDefault();
        window.lancarItemComprado();
    });
    agrupar('convites', 'Convidar funcionário', [], 'admin');

    const rotuloCargo = codigo => cargos.get(codigo) || padraoCargos[codigo];
    const cargoDe = pessoa => rotuloCargo(pessoa.suiri_cargo_personalizado) || rotuloCargo(
        pessoa.is_admin ? 'administrador' : pessoa.is_socio ? 'socio' : pessoa.is_gerente ? 'gerente' : 'funcionario');

    // A lista e a ficha compartilham a seleção, as permissões e os campos originais.
    const buscaEquipe = el('equipe-busca');
    const listaEquipe = el('equipe-lista');
    const diretorio = el('equipe-diretorio');
    const contagem = el('equipe-contagem');
    const secoesEquipe = el('equipe-secoes');
    const normalizar = texto => texto.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const rotuloSetor = p => window.suiriSegmentos?.rotulo(p.setor) || p.setor || 'Sem setor';
    let sessaoLista = '';
    for (const [chave,nome] of [['equipe','Pessoas'],['vales','Vales'],['consumo-equipe','Consumo'],['convites','Convidar']]) {
        const botao = document.createElement('button');
        botao.type='button';
        botao.textContent=nome;
        botao.hidden=true;
        botao.dataset.areaEquipe=chave;
        botao.setAttribute('aria-controls',grupos.get(chave).id);
        botao.addEventListener('click',()=>{
            if (!podeAbrirSecao(chave)) return;
            if (chave==='equipe' && grupos.get(chave).open && !dadosColab.hidden) voltarEquipe.click();
            mostrarArea('admin',chave);
        });
        secoesEquipe.append(botao);
    }
    function marcarSecaoEquipe() {
        for (const b of secoesEquipe.children) {
            const grupo=grupos.get(b.dataset.areaEquipe);
            b.hidden=grupo.hidden;
            b.setAttribute('aria-pressed',String(grupo.open));
        }
        contagem.hidden=!grupos.get('equipe').open || !dadosColab.hidden;
    }
    function listarEquipe() {
        const sessao=JSON.stringify([usuarioAtual?.id,empresaAtualId]);
        if (sessao!==sessaoLista || !podeAbrirSecao('equipe')) {
            sessaoLista=sessao;
            buscaEquipe.value='';
            listaEquipe.replaceChildren();
            contagem.textContent='';
        }
        if (!podeAbrirSecao('equipe') || !dadosColab.hidden) return;
        const termos=normalizar(buscaEquipe.value).split(/\s+/).filter(Boolean);
        const pessoas=Object.values(mapaPerfis).filter(p=>p.id && (!p.empresa_id || p.empresa_id===empresaAtualId));
        pessoas.sort((a,b)=>(a.nome||'').localeCompare(b.nome||'','pt-BR',{sensitivity:'base'}));
        const linhas=document.createDocumentFragment();
        let total=0;
        for (const p of pessoas) {
            const nome=p.nome||'Funcionário';
            const detalhes=cargoDe(p)+' · '+rotuloSetor(p)+(p.pode_fechar_caixa?' · Caixa':'');
            const texto=normalizar(nome+' '+detalhes);
            if (!termos.every(t=>texto.includes(t))) continue;
            const linha=document.createElement('button');
            linha.type='button';
            linha.dataset.pessoa=p.id;
            linha.innerHTML='<span class="equipe-sigla" aria-hidden="true"></span><span><strong></strong><small></small></span>';
            const partes=nome.trim().split(/\s+/);
            linha.firstChild.textContent=(partes[0].charAt(0)+(partes.length>1?partes.at(-1).charAt(0):'')).toUpperCase();
            linha.querySelector('strong').textContent=nome;
            linha.querySelector('small').textContent=detalhes;
            linhas.append(linha);
            total++;
        }
        contagem.textContent=termos.length ? total+' de '+pessoas.length : total+(total===1?' pessoa':' pessoas');
        if (!total) {
            const vazio=document.createElement('p');
            vazio.textContent=termos.length?'Ninguém encontrado. Tente outro nome, cargo ou setor.':'Nenhum funcionário cadastrado.';
            linhas.append(vazio);
        }
        listaEquipe.replaceChildren(linhas);
    }
    buscaEquipe.addEventListener('input',listarEquipe);
    listaEquipe.addEventListener('click',e=>{
        const id=e.target.closest('button')?.dataset.pessoa;
        if (!id || !podeAbrirSecao('equipe') || !mapaPerfis[id]) return;
        window.selecionarFuncionarioAdmin(id);
        voltarEquipe.focus();
        if(cartaoEquipe.getBoundingClientRect().top<48) cartaoEquipe.scrollIntoView?.({block:'start'});
    });
    voltarEquipe.addEventListener('click',()=>{
        const id=dadosColab.dataset.pessoa;
        window.selecionarFuncionarioAdmin('');
        const origem=Array.from(listaEquipe.children).find(b=>b.dataset.pessoa===id);
        (origem || buscaEquipe).focus();
    });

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
        if (grupos.get('equipe').open) listarEquipe();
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
        el('inspecao-livre-ponto').textContent = pessoa?.suiri_livre_ponto === false
            ? 'Livro ponto desativado · dispensado de registrar ponto' : 'Livro ponto ativo';
    }

    pontoConfig.addEventListener('change', async () => {
        const id = el('suiri-config-colaborador').value;
        const uid = usuarioAtual?.id;
        const empresa = empresaAtualId;
        if (!id || !perfilAtual?.is_admin || !mapaPerfis[id]) return;
        pontoConfig.disabled = true;
        try {
            const {data, error} = await cliente.from('perfis').update({suiri_livre_ponto: pontoConfig.checked})
                .eq('empresa_id', empresa).eq('id', id).select('suiri_livre_ponto').single();
            if (empresaAtualId !== empresa || usuarioAtual?.id !== uid) return;
            if (error || !data) throw error;
            mapaPerfis[id].suiri_livre_ponto = data.suiri_livre_ponto;
            if (id === uid) {
                perfilAtual.suiri_livre_ponto = data.suiri_livre_ponto;
                void window.carregarStatusPonto();
            }
            window.mostrarToast('Livro ponto atualizado.');
        } catch {
            if (empresaAtualId === empresa && usuarioAtual?.id === uid) window.mostrarToast('Não foi possível atualizar o Livro ponto.', 'erro');
        } finally {
            if (empresaAtualId === empresa && usuarioAtual?.id === uid) {
                atualizarPontoRelatorio(el('select-inspecionar-colab').value);
                const selecionado = mapaPerfis[el('suiri-config-colaborador').value];
                pontoConfig.checked = selecionado?.suiri_livre_ponto !== false;
                pontoConfig.disabled = !perfilAtual?.is_admin || typeof selecionado?.suiri_livre_ponto !== 'boolean';
            }
        }
    });

    missaoConfig.addEventListener('change', async () => {
        const id = el('suiri-config-colaborador').value, uid = usuarioAtual?.id, empresa = empresaAtualId;
        if (!id || !perfilAtual?.is_admin || typeof mapaPerfis[id]?.suiri_participa_missoes !== 'boolean') return;
        missaoConfig.disabled = true;
        try {
            const {data,error} = await cliente.from('perfis').update({suiri_participa_missoes:missaoConfig.checked})
                .eq('empresa_id',empresa).eq('id',id).select('suiri_participa_missoes').single();
            if (uid!==usuarioAtual?.id || empresa!==empresaAtualId) return;
            if (error || !data) throw error || new Error('Alteração não confirmada');
            mapaPerfis[id].suiri_participa_missoes=data.suiri_participa_missoes;
            const opcao = [...(el('select-funcionario')?.options || [])].find(o=>o.value===id);
            if(opcao){opcao.disabled=!data.suiri_participa_missoes;opcao.textContent=mapaPerfis[id].nome+(opcao.disabled?' (não participa de missões)':'');}
            if (id===uid) {
                perfilAtual.suiri_participa_missoes=data.suiri_participa_missoes;
                if(!data.suiri_participa_missoes) el('btn-tarefa-autonoma')?.classList.add('oculto');
                await window.carregarTarefas();
                window.suiriCentral?.carregar(true);
            }
            window.mostrarToast('Participação nas missões atualizada.');
        } catch(error) {
            if (uid===usuarioAtual?.id && empresa===empresaAtualId) window.mostrarToast(error?.message || 'Não foi possível alterar a participação.', 'erro');
        } finally {
            if (uid===usuarioAtual?.id && empresa===empresaAtualId) {
                const p=mapaPerfis[el('suiri-config-colaborador').value];
                missaoConfig.checked=p?.suiri_participa_missoes!==false;
                missaoConfig.disabled=!perfilAtual?.is_admin || typeof p?.suiri_participa_missoes!=='boolean';
            }
        }
    });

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
        el('suiri-visual'), el('suiri-gestos').closest('.suiri-ajuste')], 'configuracoes');
    const notificacoes = pagina.querySelector('.suiri-alertas-ajustes');
    notificacoes.querySelector('h2')?.remove();
    notificacoes.classList.remove('cartao-geral');
    const avisos = agrupar('notificacoes', 'Notificações', [notificacoes], 'configuracoes');
    const exclusaoEmpresa = cartao.querySelector('.suiri-zona-exclusao [data-suiri-admin]');
    const conta = agrupar('conta', 'Conta e aplicativo', [cartao.querySelector('.suiri-baixar-apk'),
        cartao.querySelector('[onclick="confirmarSaidaContaSuiri()"]'), cartao.querySelector('.suiri-zona-exclusao'),
        el('fila-antiga-aviso')], 'configuracoes');
    window.suiriOfflineLocal?.montarAjustes(conta);
    agrupar('navegacao', 'Atalhos do menu', [el('suiri-ajustes-navegacao')]);
    const familia = agrupar('familia', 'Vincular Suíri Família', [], 'configuracoes');
    const regrasFamilia = agrupar('integracao-familia', 'Suíri Família e dia do pagamento', []);
    regrasFamilia.setAttribute('data-suiri-admin', '');
    agrupar('exclusao-empresa', 'Excluir empresa', [exclusaoEmpresa]);
    const limparFamilia = window.suiriFamilia.montar(familia, false);
    const limparRegrasFamilia = window.suiriFamilia.montar(regrasFamilia, true);
    let sessaoFamilia;
    const principais = ['aparencia', 'notificacoes', 'familia', 'conta'];
    function podeAbrirSecao(chave) {
        if (principais.includes(chave)) return true;
        if (chave === 'registros') return false;
        if (chave === 'vales' || chave === 'consumo-equipe') return window.podeSuiri('financeiro');
        if (chave === 'equipe') return podeEditarEquipe() || suiriPodeConsultarEquipe();
        if (chave === 'categorias' && ['compras','gestao','contas'].some(window.podeSuiri)) return true;
        return !!perfilAtual?.is_admin;
    }
    const botoes = new Map();
    let secaoAtual = 'aparencia';
    for (const chave of principais) {
        const grupo = grupos.get(chave);
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.dataset.secaoConfig = chave;
        botao.setAttribute('aria-controls', grupo.id);
        botao.textContent = grupo.querySelector('summary').textContent;
        menu.append(botao);
        botoes.set(chave, botao);
    }
    cartao.append(aparencia, avisos, familia, conta);

    function destinos() {
        return [...grupos].filter(([id]) => podeAbrirSecao(id) && id !== 'exclusao-empresa')
            .map(([id, grupo]) => [areas.get(id), id, grupo.querySelector('summary').textContent]);
    }

    function prepararMenu() {
        for (const [chave, botao] of botoes) {
            if (chave === secaoAtual && !pagina.classList.contains('oculto')) {
                botao.setAttribute('aria-current', 'page');
            } else botao.removeAttribute('aria-current');
        }
    }

    function atualizarVisibilidade() {
        const chaveSessao = [usuarioAtual?.id,empresaAtualId].join('/');
        if (chaveSessao !== sessaoFamilia) {
            sessaoFamilia = chaveSessao;
            limparFamilia();
            limparRegrasFamilia();
        }
        for (const [id, grupo] of grupos) {
            grupo.hidden = areas.get(id) === 'configuracoes' ? id !== secaoAtual : !podeAbrirSecao(id);
            if (grupo.hidden) grupo.open = false;
        }
        marcarSecaoEquipe();
        if (grupos.get('equipe').hidden) listarEquipe();
    }

    function mostrarArea(area, chave) {
        if(area==='admin'&&(!chave||chave==='registros'))chave='equipe';
        if (area === 'configuracoes') {
            if (principais.includes(chave)) secaoAtual = chave;
            titulo.textContent = botoes.get(secaoAtual).textContent;
        }
        atualizarVisibilidade();
        for (const [id, grupo] of grupos) {
            if (areas.get(id) === area && !grupo.hidden) {
                grupo.open = id === (area === 'configuracoes' ? secaoAtual : chave);
            }
        }
        if (area==='admin') {
            if (!grupos.get(chave)?.open && podeAbrirSecao('equipe')) grupos.get('equipe').open=true;
            marcarSecaoEquipe();
        }
        prepararMenu();
    }

    function selecionarColaborador(id) {
        const pessoa = (podeEditarEquipe()||suiriPodeConsultarEquipe()) && mapaPerfis[id];
        dadosColab.hidden = !pessoa;
        diretorio.hidden=editorCatalogo.hidden=!!pessoa;
        marcarSecaoEquipe();
        listarEquipe();
        const anterior=dadosColab.dataset.pessoa;dadosColab.dataset.pessoa=pessoa?id:'';
        if(!pessoa||anterior!==id)dadosColab.querySelectorAll('details[open]').forEach(d=>d.open=false);
        if (!pessoa) {nomeFicha.textContent='';cargoFicha.textContent='';return;}
        if(anterior!==id){for(const k of ['inspecao-dados-financeiros','inspecao-lista-consumo-fechamento','inspecao-botoes-quitar','inspecao-ultimas-acoes'])el(k).replaceChildren();el('input-ajuste-ponto-entrada').value='';el('input-ajuste-ponto-saida').value='';el('input-ajuste-ponto-data').value=window.dataLocal();el('select-ajuste-ponto-status').value='presente';el('bloco-ajuste-ponto-inspecao').querySelector('[onclick*="salvarAjustePontoInspecao"]').disabled=true;}
        nomeFicha.textContent=pessoa.nome||'Funcionário';cargoFicha.textContent=cargoDe(pessoa)+' · '+rotuloSetor(pessoa);
        cargosPerfil.hidden=!perfilAtual?.is_admin&&!window.podeSuiri('setores');
        missoesFicha.hidden=!perfilAtual?.is_admin&&!window.podeSuiri('relatorios')&&!window.podeSuiri('financeiro');
        missaoConfig.checked = pessoa.suiri_participa_missoes !== false;
        missaoConfig.disabled = !perfilAtual.is_admin || typeof pessoa.suiri_participa_missoes !== "boolean";
        pontoConfig.checked = pessoa.suiri_livre_ponto !== false;
        pontoConfig.disabled = !perfilAtual.is_admin || typeof pessoa.suiri_livre_ponto !== 'boolean';
        if (perfilAtual.is_admin) {
            window.carregarDetalhesCargos(id);
            cargoPerfil.value = pessoa.suiri_cargo_personalizado || '';
        }
        el('admin-select-novo-setor').value = pessoa.setor || '';
        editorNome.classList.toggle('oculto', !perfilAtual.is_admin);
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
    el('suiri-config-colaborador').addEventListener('change', e => window.selecionarFuncionarioAdmin(e.target.value));

    const botaoSalvar = formulario.querySelector('button');
    const status = formulario.querySelector('[role="status"]');
    let salvando = false;
    function atualizar() {
        atualizarVisibilidade();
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

    menu.addEventListener('click', evento => {
        const chave = evento.target.closest('[data-secao-config]')?.dataset.secaoConfig;
        if (!principais.includes(chave)) return;
        el('suiri-menu-lateral').close();
        window.alternarTelas('configuracoes', chave);
        titulo.tabIndex = -1;
        titulo.focus({preventScroll: true});
    });
    window.suiriConfiguracoes = {horarios, atualizar, selecionarColaborador, podeEditarEquipe,
        atualizarPontoRelatorio, carregarCargos, cargoDe, mostrarArea, prepararMenu, destinos, areaDaSecao: chave => areas.get(chave)};
})();

