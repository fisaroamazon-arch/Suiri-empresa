// ==========================================
// SUPAY / SUIRI - APP-GESTAO.JS (Suiri 2.0)
// Gestão Unificada: Compras (Janela 3 Dias), Contas a Pagar (7 Dias), Fechamento de Caixa Diário, Relatórios PDF e Cardápio Completo
// ==========================================

// =========================================================================
// 🛒 1. MÓDULO DE COMPRAS, REPOSIÇÃO & ESTOQUE (JANELA DE 3 DIAS PARA COMPRADOS)
// =========================================================================

let cachePedidosCompra = [];

const CATEGORIAS_COMPRA = [
    "Frutos do mar",
    "Proteínas, carboidratos e cereais",
    "Hortaliças",
    "Produtos de limpeza e similares",
    "Bebidas"
];

window.criarPedidoCompra = async function() {
    const input = document.getElementById('input-pedido');
    const selCat = document.getElementById('select-categoria-pedido');
    const itemNome = input?.value?.trim();
    const categoria = selCat?.value || 'Frutos do mar';

    if (!itemNome) return window.mostrarToast("Digite o item em falta.", "erro");

    const payload = {
        mensagem: itemNome,
        categoria: categoria,
        status: 'pendente',
        lido: false,
        criado_por: usuarioAtual.id
    };

    const { error } = await cliente.from('pedidos_compra').insert([payload]);
    if (error) {
        window.mostrarToast("Erro: " + error.message, "erro");
    } else {
        if (typeof window.somIniciarTarefa === 'function') window.somIniciarTarefa();
        window.mostrarToast("Solicitação de compra enviada à gerência!");
        input.value = '';
        window.carregarPedidosCompra();
        window.renderizarQuadroComprasUnificado();
    }
};

window.carregarItensComprasModal = async function() {
    const { data, error } = await cliente.from('pedidos_compra').select('*').order('criado_em', { ascending: false });
    if (error) {
        return window.mostrarToast("Erro ao carregar lista de compras: " + error.message, "erro");
    }

    cachePedidosCompra = data || [];
    await window.suiriCategorias?.carregar();
    window.suiriCategorias?.atualizarCampos();
    window.renderizarQuadroComprasModal();
    window.renderizarQuadroComprasUnificado();
};

// Filtro temporal: Pendentes nunca expiram; Comprados ficam visíveis por até 3 dias para reversão
window.obterItensComprasFiltradosPorTempo = function(itens) {
    const agora = new Date();
    const dataLimite3Dias = new Date(agora);
    dataLimite3Dias.setDate(dataLimite3Dias.getDate() - 3);
    const limiteStr3Dias = window.dataLocal(dataLimite3Dias);

    return (itens || []).filter(p => {
        const st = p.status || (p.lido ? 'comprado' : 'pendente');
        // Regra Inviolável: Pendentes NUNCA somem até serem comprados
        if (st === 'pendente') return true;

        // Comprados: Ficam visíveis por até 3 dias após a compra para permitir reversão
        const dataCompradoBase = p.data_comprado || (p.criado_em ? p.criado_em.split('T')[0] : '');
        return dataCompradoBase >= limiteStr3Dias;
    });
};

window.renderizarQuadroComprasModal = function() {
    const container = document.getElementById('container-itens-compras-modal');
    const filtroCat = document.getElementById('filtro-categoria-compras')?.value || 'todos';
    if (!container) return;

    const itensValidos = window.obterItensComprasFiltradosPorTempo(cachePedidosCompra);

    const itensFiltrados = filtroCat === 'todos' 
        ? itensValidos 
        : itensValidos.filter(p => (p.categoria || 'Frutos do mar') === filtroCat);

    container.innerHTML = '';

    if (itensFiltrados.length === 0) {
        container.innerHTML = '<p class="status-texto" style="text-align: center; padding: 24px 0;">Nenhum item encontrado nesta categoria.</p>';
        return;
    }

    const categoriasParaExibir = [...new Set(itensFiltrados.map(p => p.categoria || 'Frutos do mar'))];

    categoriasParaExibir.forEach(catNome => {
        const itensDaCat = itensFiltrados.filter(p => (p.categoria || 'Frutos do mar') === catNome);
        if (itensDaCat.length === 0) return;

        const secao = document.createElement('div');
        secao.className = 'secao-categoria-compras';

        const pendentesQtd = itensDaCat.filter(i => (i.status || (i.lido ? 'comprado' : 'pendente')) === 'pendente').length;
        const infoBadge = pendentesQtd > 0 
            ? `<span class="badge-cat-compras" style="color:var(--cor-erro);">${pendentesQtd} pendente(s)</span>` 
            : `<span class="badge-cat-compras" style="color:var(--cor-sucesso);">Tudo comprado</span>`;

        secao.innerHTML = `
            <div class="secao-categoria-compras-titulo">
                <span>${esc(window.suiriCategorias?.nome(catNome) || catNome)}</span>
                ${infoBadge}
            </div>
            <div class="secao-categoria-compras-lista"></div>
        `;

        const listaDiv = secao.querySelector('.secao-categoria-compras-lista');

        itensDaCat.forEach(item => {
            const st = item.status || (item.lido ? 'comprado' : 'pendente');
            const ehPendente = st === 'pendente';
            const solicitante = window.obterNomeColaborador ? window.obterNomeColaborador(item.criado_por, 'Equipe') : 'Equipe';
            
            const dataPedido = item.criado_em ? item.criado_em.split('T')[0].split('-').reverse().join('/') : '-';
            const dataComprado = item.data_comprado ? item.data_comprado.split('-').reverse().join('/') : dataPedido;

            const card = document.createElement('div');
            card.className = `cartao-compra-item ${ehPendente ? 'cartao-compra-pendente' : 'cartao-compra-comprado'}`;

            const labelData = ehPendente 
                ? `Solicitado em: ${dataPedido}` 
                : `Comprado em: ${dataComprado} (visível por 3 dias para reverter)`;

            const btnAcaoToggle = ehPendente
                ? `<button class="btn-compra-toggle btn-compra-toggle-comprar" onclick="window.marcarItemComoComprado('${item.id}')">✓ Comprar</button>`
                : `<button class="btn-compra-toggle btn-compra-toggle-reverter" onclick="window.reverterItemParaPendente('${item.id}')">↩ Reverter</button>`;

            card.innerHTML = `
                <div class="cartao-compra-info">
                    <span class="cartao-compra-nome">${esc(item.mensagem)}</span>
                    <span class="cartao-compra-data">${labelData}</span>
                    <span class="cartao-compra-solicitante">Solicitante: <strong>${esc(solicitante)}</strong></span>
                </div>
                <div class="cartao-compra-acoes">
                    ${btnAcaoToggle}
                    <button class="btn-compra-excluir" onclick="window.excluirItemCompra('${item.id}')" title="Excluir item definitivamente">🗑️</button>
                </div>
            `;

            listaDiv.appendChild(card);
        });

        container.appendChild(secao);
    });
};

// Renderização na Tela Unificada de Gestão (Pendentes + Comprados nos últimos 3 dias)
window.renderizarQuadroComprasUnificado = function() {
    const container = document.getElementById('container-itens-gestao-compras');
    const filtroCat = document.getElementById('filtro-categoria-gestao-compras')?.value || 'todos';
    if (!container) return;

    const itensValidos = window.obterItensComprasFiltradosPorTempo(cachePedidosCompra);

    const itensFiltrados = filtroCat === 'todos' 
        ? itensValidos 
        : itensValidos.filter(p => (p.categoria || 'Frutos do mar') === filtroCat);

    container.innerHTML = '';

    if (itensFiltrados.length === 0) {
        container.innerHTML = '<p class="status-texto" style="text-align: center; padding: 18px 0; color: var(--cor-sucesso); font-weight:700;">🎉 Nenhuma compra pendente ou recente!</p>';
        return;
    }

    const categoriasParaExibir = [...new Set(itensFiltrados.map(p => p.categoria || 'Frutos do mar'))];

    categoriasParaExibir.forEach(catNome => {
        const itensDaCat = itensFiltrados.filter(p => (p.categoria || 'Frutos do mar') === catNome);
        if (itensDaCat.length === 0) return;

        const secao = document.createElement('div');
        secao.className = 'secao-categoria-compras';
        secao.style.marginBottom = '8px';

        const pendentesQtd = itensDaCat.filter(i => (i.status || (i.lido ? 'comprado' : 'pendente')) === 'pendente').length;
        const infoBadge = pendentesQtd > 0 
            ? `<span class="badge-cat-compras" style="color:var(--cor-erro);">${pendentesQtd} pendente(s)</span>` 
            : `<span class="badge-cat-compras" style="color:var(--cor-sucesso);">Comprados (janela 3d)</span>`;

        secao.innerHTML = `
            <div class="secao-categoria-compras-titulo">
                <span>${esc(window.suiriCategorias?.nome(catNome) || catNome)}</span>
                ${infoBadge}
            </div>
            <div class="secao-categoria-compras-lista"></div>
        `;

        const listaDiv = secao.querySelector('.secao-categoria-compras-lista');

        itensDaCat.forEach(item => {
            const st = item.status || (item.lido ? 'comprado' : 'pendente');
            const ehPendente = st === 'pendente';
            const solicitante = window.obterNomeColaborador ? window.obterNomeColaborador(item.criado_por, 'Equipe') : 'Equipe';
            const dataPedido = item.criado_em ? item.criado_em.split('T')[0].split('-').reverse().join('/') : '-';
            const dataComprado = item.data_comprado ? item.data_comprado.split('-').reverse().join('/') : dataPedido;

            const card = document.createElement('div');
            card.className = `cartao-compra-item ${ehPendente ? 'cartao-compra-pendente' : 'cartao-compra-comprado'}`;

            const labelData = ehPendente 
                ? `Solicitado em: ${dataPedido}` 
                : `Comprado em: ${dataComprado} (ativo por 3 dias para reverter)`;

            const btnAcaoToggle = ehPendente
                ? `<button class="btn-compra-toggle btn-compra-toggle-comprar" onclick="window.marcarItemComoComprado('${item.id}')">✓ Comprar</button>`
                : `<button class="btn-compra-toggle btn-compra-toggle-reverter" onclick="window.reverterItemParaPendente('${item.id}')">↩ Reverter</button>`;

            card.innerHTML = `
                <div class="cartao-compra-info">
                    <span class="cartao-compra-nome">${esc(item.mensagem)}</span>
                    <span class="cartao-compra-data">${labelData}</span>
                    <span class="cartao-compra-solicitante">Por: <strong>${esc(solicitante)}</strong></span>
                </div>
                <div class="cartao-compra-acoes">
                    ${btnAcaoToggle}
                    <button class="btn-compra-excluir" onclick="window.excluirItemCompra('${item.id}')" title="Excluir item definitivamente">🗑️</button>
                </div>
            `;

            listaDiv.appendChild(card);
        });

        container.appendChild(secao);
    });
};

window.marcarItemComoComprado = async function(id) {
    const hojeStr = window.dataLocal();
    const { error } = await cliente.from('pedidos_compra').update({
        status: 'comprado',
        lido: true,
        data_comprado: hojeStr
    }).eq('id', id);

    if (error) {
        window.mostrarToast("Erro ao marcar compra: " + error.message, "erro");
    } else {
        if (typeof window.somConcluirTarefa === 'function') window.somConcluirTarefa();
        window.mostrarToast("Comprado! Ficará visível por 3 dias caso precise reverter.");
        await window.carregarItensComprasModal();
        window.carregarPedidosCompra();
    }
};

window.reverterItemParaPendente = async function(id) {
    const { error } = await cliente.from('pedidos_compra').update({
        status: 'pendente',
        lido: false,
        data_comprado: null
    }).eq('id', id);

    if (error) {
        window.mostrarToast("Erro ao reverter: " + error.message, "erro");
    } else {
        if (typeof window.somIniciarTarefa === 'function') window.somIniciarTarefa();
        window.mostrarToast("Item revertido para pendente!");
        await window.carregarItensComprasModal();
        window.carregarPedidosCompra();
    }
};

window.excluirItemCompra = async function(id) {
    if (!confirm("Excluir definitivamente este item da lista de compras?")) return;

    const { error } = await cliente.from('pedidos_compra').delete().eq('id', id);
    if (error) {
        window.mostrarToast("Erro ao excluir: " + error.message, "erro");
    } else {
        window.mostrarToast("Item excluído com sucesso!");
        await window.carregarItensComprasModal();
        window.carregarPedidosCompra();
    }
};

window.emitirRelatorioComprasGestao = function() {
    const agora = new Date();
    const data30diasAtras = new Date(agora);
    data30diasAtras.setDate(data30diasAtras.getDate() - 30);

    const dIniEl = document.getElementById('data-inicio');
    const dFimEl = document.getElementById('data-fim');
    const tRelEl = document.getElementById('tipo-relatorio');

    if (dIniEl) dIniEl.value = window.dataLocal(data30diasAtras);
    if (dFimEl) dFimEl.value = window.dataLocal(agora);
    if (tRelEl) {
        tRelEl.value = 'pedidos';
        tRelEl.dispatchEvent(new Event('change'));
    }
    const categoria = document.getElementById('filtro-categoria-relatorio');
    if (categoria) {
        const filtroAtivo = document.getElementById('filtro-categoria-gestao-compras')?.value;
        categoria.value = filtroAtivo || 'todos';
    }

    window.alternarTelas('relatorios');
    window.gerarRelatorio();
};

window.emitirRelatorioComprasModal = function() {
    window.fecharModalComprasEstoque();
    window.emitirRelatorioComprasGestao();
};

window.carregarPedidosCompra = async function() {
    const uid = usuarioAtual?.id, empresa = empresaAtualId;
    await window.suiriCategorias?.carregar();
    const container = document.getElementById('lista-pedidos');
    if (!container || uid !== usuarioAtual?.id || empresa !== empresaAtualId) return;
    // Todos podem solicitar reposição; somente quem possui a permissão de compras vê a lista de equipe.
    if (!uid || !empresa || !window.podeSuiri('compras')) {
        container.replaceChildren();
        return;
    }
    const { data,error } = await cliente.from('pedidos_compra')
        .select('*').eq('empresa_id',empresa)
        .or('status.eq.pendente,lido.eq.false')
        .order('criado_em', { ascending: false });
    if (uid !== usuarioAtual?.id || empresa !== empresaAtualId || !window.podeSuiri('compras')) return;
    if (error) {
        container.innerHTML = '<p class="status-texto">Não foi possível consultar as solicitações.</p>';
        return;
    }
    if (!data || data.length === 0) {
        container.innerHTML = '<p class="status-texto" style="text-align: center;">Nenhuma solicitação pendente no momento.</p>';
        return;
    }

    container.innerHTML = '<h4 style="color:var(--cor-pedido); margin-bottom:10px; font-size:14px; font-weight:800;">Solicitações da Equipe (Em Aberto):</h4>';
    data.forEach(pedido => {
        const card = document.createElement('div');
        card.className = 'cartao-lista cartao-pedido';
        const nomeSolicitante = window.obterNomeColaborador ? window.obterNomeColaborador(pedido.criado_por, 'Equipe') : 'Equipe';
        const chaveCategoria = pedido.categoria || 'Frutos do mar';
        const cat = window.suiriCategorias?.nome(chaveCategoria) || chaveCategoria;
        const dataPedido = pedido.criado_em ? pedido.criado_em.split('T')[0].split('-').reverse().join('/') : '-';

        card.innerHTML = `
            <div style="font-size: 13px; font-weight: 800; margin-bottom: 2px;">${esc(pedido.mensagem)} <span class="tag-setor" style="font-size:9px; background:var(--cor-pedido);">${esc(cat)}</span></div>
            <div style="font-size: 11px; color: var(--texto-suave); font-weight: 600;">Pedido por ${esc(nomeSolicitante)} em ${dataPedido}</div>
            <div style="display:flex; gap:6px; margin-top:6px;">
                <button class="btn-acao btn-concluir" style="padding:4px 8px; font-size:11px;" onclick="window.marcarItemComoComprado('${pedido.id}')">✓ Comprar</button>
                <button class="btn-secundario" style="padding:4px 8px; font-size:11px;" onclick="alternarTelas('gestao')">Ver Gestão</button>
            </div>
        `;
        container.appendChild(card);
    });
};

// =========================================================================
// 🍲 2. CARDÁPIO OFICIAL COMPLETO (SABOR DA COSTA) EM MEMÓRIA RAM
// =========================================================================

let cacheCardapioConsumo = [];
let escopoCardapioConsumo;

window.inicializarCardapioConsumo = async function() {
    const empresa = empresaAtualId;
    const usuario = usuarioAtual?.id;
    const escopo = usuario && empresa ? usuario + ':' + empresa : null;
    if (escopo !== escopoCardapioConsumo) {
        cacheCardapioConsumo = [];
        escopoCardapioConsumo = escopo;
    }
    if (!escopo) return;
    const consulta = cliente.from('cardapio_consumo').select('*').eq('ativo', true).order('nome_item').order('id');
    const {data,error} = await window.todosRegistrosSuiri(consulta);
    if (empresa !== empresaAtualId || usuario !== usuarioAtual?.id) return;
    if (error) {
        window.mostrarToast('Não foi possível carregar o cardápio: ' + error.message, 'erro');
        return;
    }
    cacheCardapioConsumo = data || [];
};

// Modal para Sócios/Admin gerenciarem o cardápio
window.abrirModalGerenciarCardapio = function() {
    window.renderizarListaCardapioGerenciar();
    document.getElementById('modal-gerenciar-cardapio')?.classList.remove('oculto');
};

window.fecharModalGerenciarCardapio = function() {
    document.getElementById('modal-gerenciar-cardapio')?.classList.add('oculto');
};

window.renderizarListaCardapioGerenciar = function() {
    const container = document.getElementById('lista-itens-cardapio-gerenciar');
    if (!container) return;

    container.innerHTML = '';
    if (cacheCardapioConsumo.length === 0) {
        container.innerHTML = '<p class="status-texto" style="text-align:center;">Nenhum item cadastrado no cardápio.</p>';
        return;
    }

    cacheCardapioConsumo.forEach(item => {
        const linha = document.createElement('div');
        linha.className = 'consumo-item-linha';
        linha.innerHTML = `
            <div style="flex:1;">
                <strong>${esc(item.nome_item)}</strong>
                <div style="font-size:10px; color:var(--texto-suave);">Valor Padrão: R$ ${Number(item.valor_padrao).toFixed(2)}</div>
            </div>
            <button class="btn-compra-excluir" onclick="window.excluirItemCardapio('${item.id}')" title="Excluir do cardápio">🗑️</button>
        `;
        container.appendChild(linha);
    });
};

window.salvarNovoItemCardapio = async function() {
    const inputNome = document.getElementById('input-novo-item-cardapio-nome');
    const inputValor = document.getElementById('input-novo-item-cardapio-valor');
    const nome = inputNome?.value.trim();
    const valor = parseFloat(inputValor?.value);

    if (!nome || isNaN(valor) || valor <= 0) {
        return window.mostrarToast("Informe o nome e um valor válido.", "erro");
    }

    const payload = {
        nome_item: nome,
        valor_padrao: valor,
        ativo: true
    };

    const { data, error } = await cliente.from('cardapio_consumo').insert([payload]).select();

    if (error) {
        window.mostrarToast("Erro ao adicionar item: " + error.message, "erro");
    } else {
        window.mostrarToast("Item cadastrado no cardápio!");
        if (data && data[0]) cacheCardapioConsumo.push(data[0]);
        else cacheCardapioConsumo.push({ id: 'local_' + Date.now(), ...payload });
        
        if (inputNome) inputNome.value = '';
        if (inputValor) inputValor.value = '';
        window.renderizarListaCardapioGerenciar();
    }
};

window.excluirItemCardapio = async function(id) {
    if (!confirm("Remover este item do catálogo de consumo?")) return;

    const { error } = await cliente.from('cardapio_consumo').delete().eq('id', id);
    if (!error) {
        cacheCardapioConsumo = cacheCardapioConsumo.filter(i => i.id !== id);
        window.mostrarToast("Item removido do cardápio!");
        window.renderizarListaCardapioGerenciar();
    } else {
        window.mostrarToast("Erro ao remover: " + error.message, "erro");
    }
};

// =========================================================================
// 💳 3. CONTAS A PAGAR (PRÓXIMOS 7 DIAS POR DEFEITO & CÂMARA)
// =========================================================================

let cacheContasPagar = [];
let leitorCodigoBarrasZXing = null;

window.toggleFormNovaContaGestao = function() {
    const form = document.getElementById('form-nova-conta-gestao');
    if (form?.classList.toggle('oculto')) window.fecharLeitorCameraGestao();
};

window.alternarTipoContaGestao = function(tipo) {
    const labelCodigo = document.getElementById('label-conta-codigo-gestao');
    const inputCodigo = document.getElementById('input-conta-codigo-gestao');
    const boxFavorecido = document.getElementById('box-conta-favorecido-gestao');

    window.fecharLeitorCameraGestao();
    if (inputCodigo) inputCodigo.inputMode = tipo === 'pix' ? 'text' : 'numeric';
    if (tipo === 'pix') {
        if (labelCodigo) labelCodigo.textContent = 'Chave Pix ou Código Copia e Cola';
        if (inputCodigo) inputCodigo.placeholder = 'Cole a chave Pix ou código...';
        if (boxFavorecido) boxFavorecido.classList.remove('oculto');
    } else {
        if (labelCodigo) labelCodigo.textContent = 'Linha Digitável / Código de Barras';
        if (inputCodigo) inputCodigo.placeholder = 'Cole a linha digitável ou use a câmera';
        if (boxFavorecido) boxFavorecido.classList.add('oculto');
    }
};

window.carregarContasPagar = async function() {
    const { data, error } = await cliente.from('contas_pagar').select('*').order('data_vencimento', { ascending: true });
    if (!error) {
        cacheContasPagar = data || [];
        window.renderizarListaContasGestao();
        window.verificarContasVencendoHojeGestao();
    }
};

window.verificarContasVencendoHojeGestao = async function() {
    const hojeStr = window.dataLocal();
    const { data } = await cliente.from('contas_pagar')
        .select('*')
        .eq('status', 'pendente')
        .lte('data_vencimento', hojeStr);

    const alertaBox = document.getElementById('alerta-box-gestao-contas');
    const textoAlerta = document.getElementById('texto-alerta-gestao-contas');

    if (alertaBox) {
        if (data && data.length > 0) {
            alertaBox.classList.remove('oculto');
            if (textoAlerta) {
                textoAlerta.textContent = `Atenção: Existem ${data.length} conta(s) a pagar vencendo hoje ou já atrasadas!`;
            }
        } else {
            alertaBox.classList.add('oculto');
        }
    }
};

window.filtrarContasHojeGestao = function() {
    const hojeStr = window.dataLocal();
    const container = document.getElementById('container-itens-gestao-contas');
    if (!container) return;

    const contasHoje = cacheContasPagar.filter(c => c.status === 'pendente' && c.data_vencimento <= hojeStr);
    window.desenharCartoesContas(contasHoje, container);
};

// Renderização estrita dos próximos 7 dias por defeito
window.renderizarListaContasGestao = function() {
    const container = document.getElementById('container-itens-gestao-contas');
    const filtro = document.getElementById('filtro-visualizacao-contas-gestao')?.value || '7dias';
    if (!container) return;

    const hoje = new Date();
    
    const limite7Dias = new Date(hoje);
    limite7Dias.setDate(limite7Dias.getDate() + 7);
    const limite7DiasStr = window.dataLocal(limite7Dias);

    let contas = cacheContasPagar;

    if (filtro === '7dias') {
        // Exibe apenas as pendentes que vencem de hoje até aos próximos 7 dias (ou já em atraso)
        contas = contas.filter(c => c.status === 'pendente' && c.data_vencimento <= limite7DiasStr);
    } else if (filtro === 'pendentes_todas') {
        contas = contas.filter(c => c.status === 'pendente');
    } else if (filtro === 'pagas') {
        contas = contas.filter(c => c.status === 'pago');
    }

    window.desenharCartoesContas(contas, container);
};

window.desenharCartoesContas = function(contas, container) {
    container.innerHTML = '';
    const hojeStr = window.dataLocal();

    if (contas.length === 0) {
        container.innerHTML = '<p class="status-texto" style="text-align:center; padding:18px 0; color:var(--cor-sucesso); font-weight:700;">✓ Nenhuma conta a pagar para os próximos 7 dias.</p>';
        return;
    }

    contas.forEach(c => {
        const card = document.createElement('div');
        card.className = 'cartao-conta-item';

        const ehPendente = c.status === 'pendente';
        const vencida = ehPendente && c.data_vencimento < hojeStr;
        const venceHoje = ehPendente && c.data_vencimento === hojeStr;

        let badgeVencimento = `<span style="color:var(--cor-sucesso); font-weight:700;">Vence: ${c.data_vencimento.split('-').reverse().join('/')}</span>`;
        if (venceHoje) {
            badgeVencimento = `<span style="color:var(--cor-alerta); font-weight:800;">⚠️ VENCE HOJE (${c.data_vencimento.split('-').reverse().join('/')})</span>`;
        } else if (vencida) {
            badgeVencimento = `<span style="color:var(--cor-erro); font-weight:800;">🚨 ATRASADA (${c.data_vencimento.split('-').reverse().join('/')})</span>`;
        } else if (!ehPendente) {
            badgeVencimento = `<span style="color:var(--cor-sucesso); font-weight:700;">✓ Pago em ${c.data_pagamento ? c.data_pagamento.split('-').reverse().join('/') : '-'}</span>`;
        }

        const temCodigo = !!c.codigo_barras_pix;
        const btnCopiar = temCodigo 
            ? `<button class="btn-copiar-codigo" onclick="window.copiarCodigoConta(${window.atributoJS(c.codigo_barras_pix)})">📋 Copiar ${c.tipo_pagamento === 'pix' ? 'Pix' : 'Código'}</button>` 
            : '';

        const btnPagar = ehPendente
            ? `<button class="btn-sucesso" style="padding:5px 10px; font-size:11px; margin-top:0; width:auto;" onclick="window.marcarContaComoPaga('${c.id}')">Marcar como paga</button>`
            : `<button class="btn-secundario" style="padding:5px 8px; font-size:10px; margin-top:0; width:auto;" onclick="window.reverterContaPendente('${c.id}')">↩ Reabrir</button>`;

        card.innerHTML = `
            <div class="cartao-conta-topo">
                <div>
                    <div class="cartao-conta-fornecedor">${esc(c.fornecedor_descricao)}</div>
                    <div class="cartao-conta-detalhes">
                        <span>🏷️ ${esc(c.categoria || 'Geral')}</span>
                        <span>Tipo: <strong>${c.tipo_pagamento === 'pix' ? 'Pix' : 'Boleto'}</strong></span>
                        ${c.favorecido_pix ? `<span>Favorecido: <strong>${esc(c.favorecido_pix)}</strong></span>` : ''}
                    </div>
                </div>
                <div class="cartao-conta-valor">R$ ${Number(c.valor || 0).toFixed(2)}</div>
            </div>
            <div style="font-size:11px; margin-top:2px;">${badgeVencimento}</div>
            <div class="cartao-conta-acoes">
                ${btnCopiar}
                ${btnPagar}
                <button class="btn-compra-excluir" style="padding:4px 8px; font-size:11px;" onclick="window.excluirContaPagar('${c.id}')">🗑️</button>
            </div>
        `;

        container.appendChild(card);
    });
};

window.copiarCodigoConta = async function(codigo) {
    if (!codigo) return;
    try {
        await navigator.clipboard.writeText(codigo);
        window.mostrarToast('Código copiado. Use-o no aplicativo do banco.');
    } catch {
        prompt('Copie o código manualmente:', codigo);
    }
};

window.salvarContaPagarGestao = async function() {
    const fornecedor = document.getElementById('input-conta-fornecedor-gestao')?.value.trim();
    const valor = parseFloat(document.getElementById('input-conta-valor-gestao')?.value);
    const vencimento = document.getElementById('input-conta-vencimento-gestao')?.value;
    const tipo = document.getElementById('select-conta-tipo-gestao')?.value || 'boleto';
    const categoria = document.getElementById('select-conta-categoria-gestao')?.value || 'Fornecedores';
    const codigoDigitado = document.getElementById('input-conta-codigo-gestao')?.value.trim();
    const codigo = tipo === 'boleto' && codigoDigitado ? normalizarCodigoConta(codigoDigitado, 'boleto') : codigoDigitado || null;
    if (codigoDigitado && !codigo) {
        return window.mostrarToast('Confira o código do boleto ou a linha digitável.', 'erro');
    }
    const favorecido = document.getElementById('input-conta-favorecido-gestao')?.value.trim() || null;

    if (!fornecedor || isNaN(valor) || valor <= 0 || !vencimento) {
        return window.mostrarToast("Preencha fornecedor, valor e data de vencimento.", "erro");
    }

    const payload = {
        fornecedor_descricao: fornecedor,
        valor: valor,
        data_vencimento: vencimento,
        tipo_pagamento: tipo,
        categoria: categoria,
        codigo_barras_pix: codigo,
        favorecido_pix: favorecido,
        status: 'pendente',
        criado_por: usuarioAtual.id
    };

    const { error } = await cliente.from('contas_pagar').insert([payload]);

    if (error) {
        window.mostrarToast("Erro ao cadastrar conta: " + error.message, "erro");
    } else {
        window.mostrarToast("Conta a pagar cadastrada com sucesso!");
        document.getElementById('input-conta-fornecedor-gestao').value = '';
        document.getElementById('input-conta-valor-gestao').value = '';
        document.getElementById('input-conta-vencimento-gestao').value = '';
        document.getElementById('input-conta-codigo-gestao').value = '';
        document.getElementById('input-conta-favorecido-gestao').value = '';
        window.toggleFormNovaContaGestao();
        window.carregarContasPagar();
    }
};

window.marcarContaComoPaga = async function(id) {
    const hojeStr = window.dataLocal();
    const { error } = await cliente.from('contas_pagar').update({
        status: 'pago',
        data_pagamento: hojeStr
    }).eq('id', id);

    if (!error) {
        if (typeof window.somConcluirTarefa === 'function') window.somConcluirTarefa();
        window.mostrarToast("Conta marcada como PAGA!");
        window.carregarContasPagar();
    } else {
        window.mostrarToast("Erro: " + error.message, "erro");
    }
};

window.reverterContaPendente = async function(id) {
    const { error } = await cliente.from('contas_pagar').update({
        status: 'pendente',
        data_pagamento: null
    }).eq('id', id);

    if (!error) {
        window.mostrarToast("Conta reaberta como pendente!");
        window.carregarContasPagar();
    }
};

window.excluirContaPagar = async function(id) {
    if (!confirm("Excluir este lançamento de conta a pagar?")) return;

    const { error } = await cliente.from('contas_pagar').delete().eq('id', id);
    if (!error) {
        window.mostrarToast("Lançamento excluído!");
        window.carregarContasPagar();
    }
};

// Leitura local pela câmera. O código pode ser colado a qualquer momento.
function normalizarCodigoConta(texto, tipo) {
    const codigo = String(texto || '').trim();
    if (tipo === 'pix') return /^000201/.test(codigo) && /br\.gov\.bcb\.pix/i.test(codigo) ? codigo : null;
    if (!/^[\d.\s-]+$/.test(codigo)) return null;
    const digitos = codigo.replace(/\D/g, '');
    return [44,47,48].includes(digitos.length) ? digitos : null;
}

window.abrirLeitorCameraGestao = async function() {
    if (leitorCodigoBarrasZXing) return;
    const box = document.getElementById('box-leitor-camera-gestao');
    const video = document.getElementById('video-leitor-camera-gestao');
    const status = document.getElementById('leitor-camera-status');
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof ZXing === 'undefined') {
        return window.mostrarToast('Câmera indisponível. Digite ou cole o código.', 'erro');
    }

    const tipo = document.getElementById('select-conta-tipo-gestao').value;
    const pix = tipo === 'pix';
    const formatos = pix ? [ZXing.BarcodeFormat.QR_CODE] : [ZXing.BarcodeFormat.ITF, ZXing.BarcodeFormat.CODE_128];
    const dicas = new Map([[ZXing.DecodeHintType.POSSIBLE_FORMATS, formatos], [ZXing.DecodeHintType.TRY_HARDER, true]]);
    const leitor = new ZXing.BrowserMultiFormatReader(dicas);
    const sessao = {leitor, stream:null};
    leitorCodigoBarrasZXing = sessao;
    box.classList.remove('oculto');
    status.textContent = 'Abrindo câmera…';

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio:false, video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}
        });
        if (leitorCodigoBarrasZXing !== sessao) {
            stream.getTracks().forEach(track => track.stop());
            return;
        }
        sessao.stream = stream;
        status.textContent = pix ? 'Enquadre o QR Code Pix.' : 'Enquadre o código de barras inteiro.';
        await leitor.decodeFromStream(stream, video, resultado => {
            if (!resultado || leitorCodigoBarrasZXing !== sessao) return;
            const codigo = normalizarCodigoConta(resultado.getText(), tipo);
            if (!codigo) {
                status.textContent = pix ? 'Aponte para um QR Code Pix.' : 'Aponte para um código de boleto.';
                return;
            }
            const input = document.getElementById('input-conta-codigo-gestao');
            input.value = codigo;
            window.fecharLeitorCameraGestao();
            input.focus();
            window.mostrarToast('Código preenchido. Confira os dados da conta.');
        });
    } catch (erro) {
        if (leitorCodigoBarrasZXing !== sessao) return;
        window.fecharLeitorCameraGestao();
        window.mostrarToast(erro.name === 'NotAllowedError'
            ? 'Permita o uso da câmera ou cole o código da conta.'
            : 'Não foi possível abrir a câmera. Digite ou cole o código.', 'erro');
    }
};

window.fecharLeitorCameraGestao = function() {
    document.getElementById('box-leitor-camera-gestao')?.classList.add('oculto');
    const sessao = leitorCodigoBarrasZXing;
    leitorCodigoBarrasZXing = null;
    if (!sessao) return;
    const video = document.getElementById('video-leitor-camera-gestao');
    sessao.leitor.reset();
    sessao.stream?.getTracks().forEach(track => { if (track.readyState !== 'ended') track.stop(); });
    if (video) video.srcObject = null;
};
document.addEventListener('visibilitychange', () => {
    if (document.hidden) window.fecharLeitorCameraGestao();
});
window.addEventListener('pagehide', () => window.fecharLeitorCameraGestao());

// =========================================================================
// 💵 4. SEGUIMENTO: FECHAMENTO DE CAIXA DIÁRIO & EXCLUSÃO SEGURA
// =========================================================================

let ultimoFechamentoCaixaObj = null;
let dadosPreFechamentoTemp = null;

window.toggleFormFechamentoCaixa = function() {
    if (typeof window.somPop === 'function') window.somPop();
    const form = document.getElementById('form-fechamento-caixa');
    const btn = document.getElementById('btn-toggle-form-caixa');
    if (!form) return;

    form.classList.toggle('oculto');
    const aberto = !form.classList.contains('oculto');
    if (btn) {
        btn.textContent = aberto ? '✕ Fechar' : '+ Novo Fechamento';
        btn.classList.toggle('btn-toggle-aberto', aberto);
    }

    if (aberto) {
        const inData = document.getElementById('input-caixa-data');
        if (inData && !inData.value) {
            inData.value = window.dataLocal();
        }
        window.recalcularTotaisFormCaixa();
    }
};

window.recalcularTotaisFormCaixa = function() {
    const fundo = parseFloat(document.getElementById('input-caixa-fundo')?.value) || 0;
    const dinheiro = parseFloat(document.getElementById('input-caixa-dinheiro')?.value) || 0;
    const pix = parseFloat(document.getElementById('input-caixa-pix')?.value) || 0;
    const debito = parseFloat(document.getElementById('input-caixa-debito')?.value) || 0;
    const credito = parseFloat(document.getElementById('input-caixa-credito')?.value) || 0;
    const sangrias = parseFloat(document.getElementById('input-caixa-sangrias')?.value) || 0;

    const total = fundo + dinheiro + pix + debito + credito - sangrias;
    const lbl = document.getElementById('label-form-caixa-total');
    if (lbl) {
        lbl.textContent = `R$ ${total.toFixed(2)}`;
    }
    return { fundo, dinheiro, pix, debito, credito, sangrias, total };
};

// Modal de conferência prévia antes da gravação final
window.abrirModalConferenciaCaixa = function() {
    const dataFechamento = document.getElementById('input-caixa-data')?.value;
    if (!dataFechamento) return window.mostrarToast("Selecione a data do fechamento.", "erro");

    const totais = window.recalcularTotaisFormCaixa();
    const obs = document.getElementById('input-caixa-obs')?.value.trim();

    dadosPreFechamentoTemp = {
        data_fechamento: dataFechamento,
        responsavel_id: usuarioAtual.id,
        fundo_troco: totais.fundo,
        valor_dinheiro: totais.dinheiro,
        valor_pix: totais.pix,
        valor_debito: totais.debito,
        valor_credito: totais.credito,
        sangrias: totais.sangrias,
        total_entradas: totais.total,
        observacoes: obs || null
    };

    const dFmt = dataFechamento.split('-').reverse().join('/');
    const respNome = perfilAtual?.nome || 'Eu';

    document.getElementById('conf-caixa-data').textContent = dFmt;
    document.getElementById('conf-caixa-responsavel').textContent = respNome;
    document.getElementById('conf-caixa-fundo').textContent = `R$ ${totais.fundo.toFixed(2)}`;
    document.getElementById('conf-caixa-dinheiro').textContent = `R$ ${totais.dinheiro.toFixed(2)}`;
    document.getElementById('conf-caixa-pix').textContent = `R$ ${totais.pix.toFixed(2)}`;
    document.getElementById('conf-caixa-debito').textContent = `R$ ${totais.debito.toFixed(2)}`;
    document.getElementById('conf-caixa-credito').textContent = `R$ ${totais.credito.toFixed(2)}`;
    document.getElementById('conf-caixa-sangrias').textContent = `- R$ ${totais.sangrias.toFixed(2)}`;
    document.getElementById('conf-caixa-total').textContent = `R$ ${totais.total.toFixed(2)}`;

    if (typeof window.somPop === 'function') window.somPop();
    document.getElementById('modal-conferencia-caixa')?.classList.remove('oculto');
};

window.fecharModalConferenciaCaixa = function() {
    document.getElementById('modal-conferencia-caixa')?.classList.add('oculto');
};

window.confirmarEGravarFechamentoCaixa = async function() {
    if (!dadosPreFechamentoTemp) return;

    const payload = { ...dadosPreFechamentoTemp };

    const res = await window.executarOuOffline('fechamento_caixa_insert', payload, () => 
        cliente.from('fechamento_caixa').insert([payload])
    );

    if (res && res.error) {
        window.mostrarToast("Erro ao gravar fechamento de caixa: " + res.error.message, "erro");
    } else {
        if (typeof window.somConcluirTarefa === 'function') window.somConcluirTarefa();
        window.mostrarToast(res.offline ? "Fechamento salvo offline!" : "Caixa fechado com sucesso!");
        
        window.fecharModalConferenciaCaixa();
        
        // Limpa campos
        document.getElementById('input-caixa-fundo').value = '';
        document.getElementById('input-caixa-dinheiro').value = '';
        document.getElementById('input-caixa-pix').value = '';
        document.getElementById('input-caixa-debito').value = '';
        document.getElementById('input-caixa-credito').value = '';
        document.getElementById('input-caixa-sangrias').value = '';
        document.getElementById('input-caixa-obs').value = '';

        window.toggleFormFechamentoCaixa();
        await window.carregarFechamentoCaixaAtual();
    }
};

// Carrega o último fechamento de caixa homologado para fixar no painel
window.carregarFechamentoCaixaAtual = async function() {
    const boxUltimo = document.getElementById('box-ultimo-fechamento-caixa');
    const msgSem = document.getElementById('msg-sem-fechamento-caixa');

    const { data, error } = await cliente.from('fechamento_caixa')
        .select('*')
        .order('data_fechamento', { ascending: false })
        .order('criado_em', { ascending: false })
        .limit(1);

    if (error || !data || data.length === 0) {
        ultimoFechamentoCaixaObj = null;
        if (boxUltimo) boxUltimo.classList.add('oculto');
        if (msgSem) msgSem.classList.remove('oculto');
        return;
    }

    ultimoFechamentoCaixaObj = data[0];

    if (msgSem) msgSem.classList.add('oculto');
    if (boxUltimo) boxUltimo.classList.remove('oculto');

    const respNome = window.obterNomeColaborador 
        ? window.obterNomeColaborador(ultimoFechamentoCaixaObj.responsavel_id, 'Colaborador') 
        : (mapaNomes[ultimoFechamentoCaixaObj.responsavel_id] || 'Colaborador');

    const dataFmt = ultimoFechamentoCaixaObj.data_fechamento 
        ? ultimoFechamentoCaixaObj.data_fechamento.split('-').reverse().join('/') 
        : '-';

    const lblDataResp = document.getElementById('ultimo-caixa-data-responsavel');
    if (lblDataResp) {
        lblDataResp.textContent = `${dataFmt} • Fechado por ${respNome}`;
    }

    document.getElementById('card-caixa-fundo').textContent = `R$ ${Number(ultimoFechamentoCaixaObj.fundo_troco || 0).toFixed(2)}`;
    document.getElementById('card-caixa-dinheiro').textContent = `R$ ${Number(ultimoFechamentoCaixaObj.valor_dinheiro || 0).toFixed(2)}`;
    document.getElementById('card-caixa-pix').textContent = `R$ ${Number(ultimoFechamentoCaixaObj.valor_pix || 0).toFixed(2)}`;
    document.getElementById('card-caixa-debito').textContent = `R$ ${Number(ultimoFechamentoCaixaObj.valor_debito || 0).toFixed(2)}`;
    document.getElementById('card-caixa-credito').textContent = `R$ ${Number(ultimoFechamentoCaixaObj.valor_credito || 0).toFixed(2)}`;
    document.getElementById('card-caixa-sangrias').textContent = `- R$ ${Number(ultimoFechamentoCaixaObj.sangrias || 0).toFixed(2)}`;
    document.getElementById('card-caixa-total').textContent = `R$ ${Number(ultimoFechamentoCaixaObj.total_entradas || 0).toFixed(2)}`;

    const obsContainer = document.getElementById('ultimo-caixa-obs-container');
    const obsTxt = document.getElementById('ultimo-caixa-obs');
    if (ultimoFechamentoCaixaObj.observacoes) {
        obsContainer?.classList.remove('oculto');
        if (obsTxt) obsTxt.textContent = ultimoFechamentoCaixaObj.observacoes;
    } else {
        obsContainer?.classList.add('oculto');
    }
};

// Exclui o fechamento de caixa ativo exibido no banner de Gestão
window.excluirUltimoFechamentoCaixa = async function() {
    if (!ultimoFechamentoCaixaObj || !ultimoFechamentoCaixaObj.id) {
        return window.mostrarToast("Nenhum fechamento ativo para excluir.", "erro");
    }

    const dataFmt = ultimoFechamentoCaixaObj.data_fechamento 
        ? ultimoFechamentoCaixaObj.data_fechamento.split('-').reverse().join('/') 
        : '';

    if (!confirm(`TEM CERTEZA de que deseja excluir o fechamento de caixa do dia ${dataFmt}? Esta ação não pode ser desfeita.`)) {
        return;
    }

    const { error } = await cliente.from('fechamento_caixa').delete().eq('id', ultimoFechamentoCaixaObj.id);

    if (error) {
        window.mostrarToast("Erro ao excluir fechamento: " + error.message, "erro");
    } else {
        if (typeof window.somPop === 'function') window.somPop();
        window.mostrarToast("Fechamento de caixa excluído!");
        await window.carregarFechamentoCaixaAtual();
    }
};

// Exclui um fechamento de caixa individual a partir do relatório
window.excluirFechamentoCaixaPorId = async function(idCaixa) {
    if (!idCaixa) return;

    if (!confirm("Confirmar a exclusão permanente deste fechamento de caixa?")) return;

    const { error } = await cliente.from('fechamento_caixa').delete().eq('id', idCaixa);

    if (error) {
        window.mostrarToast("Erro ao excluir: " + error.message, "erro");
    } else {
        if (typeof window.somPop === 'function') window.somPop();
        window.mostrarToast("Lançamento excluído com sucesso!");
        if (typeof window.gerarRelatorio === 'function') window.gerarRelatorio();
        await window.carregarFechamentoCaixaAtual();
    }
};

// Formatação do resumo textual para disparo no WhatsApp
window.obterTextoWhatsAppFechamento = function() {
    if (!ultimoFechamentoCaixaObj) return '';
    const dEmpresa = dadosEmpresaAtual?.nome_empresa || 'Sabor da Costa';
    const respNome = window.obterNomeColaborador 
        ? window.obterNomeColaborador(ultimoFechamentoCaixaObj.responsavel_id, 'Colaborador') 
        : (mapaNomes[ultimoFechamentoCaixaObj.responsavel_id] || 'Colaborador');
    const dataFmt = ultimoFechamentoCaixaObj.data_fechamento.split('-').reverse().join('/');

    return `*FECHAMENTO DE CAIXA - ${dEmpresa.toUpperCase()}*\n` +
           `📅 Data: *${dataFmt}*\n` +
           `👤 Responsável: *${respNome}*\n` +
           `---------------------------------\n` +
           `💵 Dinheiro (Gaveta): R$ ${Number(ultimoFechamentoCaixaObj.valor_dinheiro || 0).toFixed(2)}\n` +
           `📱 Pix: R$ ${Number(ultimoFechamentoCaixaObj.valor_pix || 0).toFixed(2)}\n` +
           `💳 Cartão de Débito: R$ ${Number(ultimoFechamentoCaixaObj.valor_debito || 0).toFixed(2)}\n` +
           `💳 Cartão de Crédito: R$ ${Number(ultimoFechamentoCaixaObj.valor_credito || 0).toFixed(2)}\n` +
           `🪙 Fundo de Troco Inicial: R$ ${Number(ultimoFechamentoCaixaObj.fundo_troco || 0).toFixed(2)}\n` +
           `🔴 Sangrias / Retiradas: - R$ ${Number(ultimoFechamentoCaixaObj.sangrias || 0).toFixed(2)}\n` +
           `---------------------------------\n` +
           `💰 *TOTAL APURADO: R$ ${Number(ultimoFechamentoCaixaObj.total_entradas || 0).toFixed(2)}*\n` +
           (ultimoFechamentoCaixaObj.observacoes ? `📝 Obs: ${ultimoFechamentoCaixaObj.observacoes}` : '');
};

// Modal de disparo opcional para WhatsApp (Grupo ou Sócios individuais)
window.abrirModalDisparoWhatsCaixa = function() {
    if (!ultimoFechamentoCaixaObj) return window.mostrarToast("Nenhum fechamento registrado para compartilhar.", "erro");

    const listaSocios = document.getElementById('lista-socios-disparo-whats');
    if (listaSocios) {
        listaSocios.innerHTML = '';
        const socios = Object.values(mapaPerfis || {}).filter(p => p.is_socio || p.is_admin);

        if (socios.length === 0) {
            listaSocios.innerHTML = '<p class="status-texto" style="font-size:11px; text-align:center;">Nenhum sócio ou administrador encontrado.</p>';
        } else {
            socios.forEach(s => {
                const tel = s.telefone_whatsapp ? s.telefone_whatsapp : 'Sem tel cadastrado';
                const temNumero = !!s.telefone_whatsapp;

                const item = document.createElement('div');
                item.className = 'item-whats-socio';
                item.innerHTML = `
                    <div class="item-whats-socio-info">
                        <span class="item-whats-socio-nome">${esc(s.nome)} ${s.is_admin ? '<small style="color:var(--cor-admin); font-weight:800;">(Admin)</small>' : '<small style="color:var(--cor-socio); font-weight:800;">(Sócio)</small>'}</span>
                        <span class="item-whats-socio-tel">${esc(tel)}</span>
                    </div>
                    ${temNumero 
                        ? `<button class="btn-whats" onclick="window.dispararFechamentoSocioDireto(${window.atributoJS(s.telefone_whatsapp)})">Enviar</button>` 
                        : `<span style="font-size:10px; color:var(--texto-suave);">Sem Whats</span>`
                    }
                `;
                listaSocios.appendChild(item);
            });
        }
    }

    if (typeof window.somPop === 'function') window.somPop();
    document.getElementById('modal-disparo-whats-caixa')?.classList.remove('oculto');
};

window.fecharModalDisparoWhatsCaixa = function() {
    document.getElementById('modal-disparo-whats-caixa')?.classList.add('oculto');
};

window.dispararFechamentoGrupoAdmin = function() {
    const texto = window.obterTextoWhatsAppFechamento();
    if (!texto) return;
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(texto)}`, '_blank');
};

window.dispararFechamentoSocioDireto = function(telefone) {
    if (!telefone) return window.mostrarToast("Número de WhatsApp não informado.", "erro");
    const numLimpo = telefone.replace(/\D/g, '');
    const numFinal = numLimpo.startsWith('55') ? numLimpo : '55' + numLimpo;
    const texto = window.obterTextoWhatsAppFechamento();
    window.open(`https://wa.me/${numFinal}?text=${encodeURIComponent(texto)}`, '_blank');
};
