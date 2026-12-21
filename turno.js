// A mesma navegação serve ao navegador e ao WebView. Nenhuma consulta paralela ao banco.
(() => {
    'use strict';
    const el = id => document.getElementById(id);
    const normalizar = valor => valor.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu, '');
    const termos = campo => normalizar(campo.value.trim()).split(/\s+/).filter(Boolean);
    const senha = el('senha'), exibir = el('ver-senha');
    function visibilidadeSenha(visivel) {
        senha.type = visivel ? 'text' : 'password';
        exibir.textContent = visivel ? 'Ocultar' : 'Mostrar';
        exibir.setAttribute('aria-pressed', String(visivel));
    }
    exibir.onclick = () => visibilidadeSenha(senha.type === 'password');
    el('form-login').addEventListener('submit', () => visibilidadeSenha(false));
    el('link-alternar-modo').addEventListener('click', () => visibilidadeSenha(false));

    for (const btn of document.querySelectorAll('[data-turno]')) {
        btn.onclick = () => window.alternarTelas('central', btn.dataset.turno);
    }
    el('suiri-atualizar-dados').onclick = async evento => {
        const botao = evento.currentTarget;
        if (botao.disabled) return;
        botao.disabled = true;
        try {
            if (suiriTelaAtual === 'central') window.suiriCentral.atualizar();
            else await window.atualizarDadosGeral();
        } finally {
            botao.disabled = false;
        }
    };

    const menu = el('suiri-menu-lateral'), campo = el('buscar-funcao'), resultados = el('resultados-funcao');
    const inicio = el('inicio-tela');
    const podeEscolher = () => perfilAtual?.is_admin || perfilAtual?.is_socio || perfilAtual?.is_gerente;
    inicio.onchange = () => {
        if (!usuarioAtual?.id || !podeEscolher() || !suiriTelasNoMenu().some(([id]) => id === inicio.value)) return;
        try {
            localStorage.setItem('suiri_home_page_' + usuarioAtual.id, inicio.value);
            window.mostrarToast('Tela inicial salva neste aparelho.');
        } catch {
            inicio.value = window.obterTelaHomeTravada();
            window.mostrarToast('Não foi possível salvar a tela inicial.', 'erro');
        }
    };
    // Gerar as opções a cada busca e revalidar no toque, inclusive após mudança de papel.
    function destinos() {
        const telas = new Map(suiriTelasNoMenu().map(([id,,,nome]) => [id,nome]));
        for (const [id,,,nome] of suiriTelasPermitidas()) {
            if (['empresa','configuracoes'].includes(id)) telas.set(id,nome);
        }
        const itens = [];
        function incluir(tela, chave, nome, extras='', acao) {
            if (!telas.has(tela)) return;
            const grupo = telas.get(tela);
            itens.push({id:tela + '/' + chave, nome, grupo,
                busca:normalizar(nome + ' ' + extras),
                abrir:acao || (() => window.alternarTelas(tela, chave || undefined))});
        }
        for (const [id,nome] of telas) {
            if (id !== 'configuracoes') incluir(id, '', nome, ({
                operacao:'ponto turno entrada saída descanso pausa tarefa',
                painel:'inspeção histórico presença', perfil:'meus vales extrato mensal',
                relatorios:'pdf excel produtividade frequência'
            })[id]);
        }
        incluir('central','avisos','Avisos e aprovações','mural notificações');
        incluir('central','solicitacoes','Solicitações','meu consumo pedidos reposição compras');
        const termosGestao = {comercial:'clientes fornecedores receber', pagar:'boleto despesas',
            compras:'lista reposição', caixa:'fechar fechamento'};
        for (const [id,,permitido] of suiriSecoesGestao()) {
            if (!permitido) continue;
            const nome = document.querySelector('[data-atalho-suiri="' + id + '"]').textContent.trim();
            incluir('gestao',id,nome,termosGestao[id]);
        }
        for (const [tela,id,nome] of window.suiriConfiguracoes.destinos()) {
            const extras = {conta:'atualizar aplicativo apk offline sair sincronização',
                aparencia:'tema animações escuro', equipe:'funcionário cargos permissões livro ponto',
                funcionamento:'horários', empresa:'localização GPS', categorias:'cardápio', convites:'convite'};
            incluir(tela,id,nome,(extras[id] || '') + (tela === 'configuracoes' ? ' ajustes configurações' : ''));
        }
        const ranking = el('suiri-menu-ranking');
        if (!ranking.hidden) incluir('perfil','ranking',ranking.lastElementChild.textContent,'xp desempenho',()=>ranking.click());
        return itens;
    }
    function pesquisar() {
        const palavras = termos(campo);
        resultados.replaceChildren();
        resultados.hidden = !palavras.length;
        menu.classList.toggle('buscando', !resultados.hidden);
        if (resultados.hidden) return;
        for (const item of destinos()) {
            if (!palavras.every(p => item.busca.includes(p))) continue;
            const botao = document.createElement('button');
            botao.type = 'button';
            botao.textContent = item.nome;
            if (item.nome !== item.grupo) {
                const grupo = document.createElement('small');
                grupo.textContent = item.grupo;
                botao.append(grupo);
            }
            botao.onclick = () => {
                const atual = destinos().find(d => d.id === item.id);
                if (!atual) return pesquisar();
                menu.close();
                atual.abrir();
                const chave = atual.id.split('/')[1];
                const grupo = chave && el('suiri-config-' + chave);
                if (grupo?.open && !grupo.hidden && grupo.closest('main:not(.oculto)')) {
                    const rotulo = grupo.querySelector('summary');
                    if (rotulo?.getClientRects().length) rotulo.focus();
                }
            };
            resultados.append(botao);
        }
        if (!resultados.childElementCount) resultados.textContent = 'Nenhuma função encontrada.';
    }
    campo.oninput = pesquisar;
    campo.onkeydown = e => {
        if (e.key === 'Enter' && resultados.childElementCount === 1) resultados.firstChild.click();
        if (e.key === 'Escape' && campo.value) {
            e.preventDefault();
            campo.value = '';
            pesquisar();
        }
    };
    window.prepararBuscaMenu = () => {
        campo.value = '';
        pesquisar();
        el('inicio-preferencia').hidden = !podeEscolher();
        inicio.replaceChildren();
        if (podeEscolher()) {
            for (const [id,,,nome] of suiriTelasNoMenu()) inicio.add(new Option(nome,id));
            const atual = window.obterTelaHomeTravada();
            inicio.value = Array.from(inicio.options).some(o => o.value === atual) ? atual : 'operacao';
        }
        menu.scrollTop = 0;
    };

    // Filtrar os cartões já autorizados. A busca nunca escreve nas preferências das categorias.
    const filtro = el('buscar-tarefa'), urgente = el('so-urgentes'), resumo = el('resultado-turno');
    const indice = new WeakMap();
    let contexto, filtrando = false;
    function limpar() {
        filtro.value = '';
        urgente.setAttribute('aria-pressed','false');
    }
    function atualizar() {
        const atual = JSON.stringify([usuarioAtual?.id, empresaAtualId]);
        if (atual !== contexto) { limpar(); contexto = atual; }
        const palavras = termos(filtro);
        const prioridade = urgente.getAttribute('aria-pressed') === 'true';
        const ativo = prioridade || palavras.length > 0;
        const lista = el('lista-tarefas');
        let total = 0, visiveis = 0;
        for (const bloco of lista.querySelectorAll('.bloco-categoria-tarefas')) {
            const botao = bloco.querySelector('.missao-categoria-toggle');
            const grupo = el(botao.getAttribute('aria-controls'));
            let quantidade = 0;
            for (const card of grupo.querySelectorAll('.missao-tarefa')) {
                total++;
                const mostrar = (!prioridade || card.matches('[data-em-aberto][data-prioridade="1"]'))
                    && palavras.every(t => indice.get(card)?.includes(t));
                card.hidden = !mostrar;
                if (mostrar) quantidade++;
            }
            visiveis += quantidade;
            bloco.hidden = ativo && !quantidade;
            if (ativo) {
                grupo.classList.remove('oculto');
                botao.setAttribute('aria-expanded','true');
            }
        }
        if (!ativo && filtrando) window.aplicarEstadoSanfonasTarefas();
        filtrando = ativo;
        lista.classList.toggle('filtrada',ativo);
        el('filtros-turno').hidden = !ativo && !total;
        resumo.hidden = !ativo;
        resumo.firstElementChild.textContent = visiveis ? (visiveis === 1 ? '1 tarefa' : visiveis + ' tarefas') : 'Nenhuma tarefa encontrada';
    }
    filtro.oninput = atualizar;
    urgente.onclick = () => {
        urgente.setAttribute('aria-pressed', String(urgente.getAttribute('aria-pressed') !== 'true'));
        atualizar();
    };
    el('limpar-turno').onclick = () => { limpar(); atualizar(); filtro.focus(); };
    window.filtroTurno = {
        indexar(card, tarefa) {
            const textos = [tarefa.titulo];
            if (Array.isArray(tarefa.subitens)) textos.push(...tarefa.subitens.map(s => s.texto));
            indice.set(card, normalizar(textos.join(' ')));
        },
        ativo: () => filtrando,
        atualizar
    };
})();
