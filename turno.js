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
    // As escolhas são só rotas, separadas por conta e empresa. O menu continua
    // determinando o que pode ser aberto e a lista é revalidada também no toque.
    const editor = el('atalhos-pessoais'), opcoes = el('atalhos-opcoes');
    const formAtalhos = el('form-atalhos'), estadoAtalhos = el('atalhos-estado');
    const padrao = ['central/avisos', 'central/solicitacoes'];
    const rotulos = new Map([
        ['central/avisos', ['Avisos','aviso']], ['central/solicitacoes',['Solicitações','compras']],
        ['central/pendencias',['Pendências','tarefas']], ['painel/', ['Ao vivo','painel']],
        ['perfil/extrato',['Extrato','cardapio']], ['central/reposicao',['Reposição','compras']],
        ['gestao/pagar',['Contas','pagar']], ['admin/',['Equipe','admin']],
        ['relatorios/',['Relatórios','relatorios']], ['perfil/',['Perfil','perfil']]
    ]);
    const chaveAtalhos = () => usuarioAtual?.id && empresaAtualId
        ? 'suiri_atalhos_turno_v1_' + JSON.stringify([empresaAtualId,usuarioAtual.id]) : '';
    function opcoesValidas() {
        const disponiveis = new Map(destinos().map(item=>[item.id,item]));
        return [...rotulos.keys()].filter(id=>disponiveis.has(id));
    }
    function escolhas() {
        let salvos;
        const chave = chaveAtalhos();
        try { if (chave) salvos = JSON.parse(localStorage.getItem(chave)); } catch {}
        if (!Array.isArray(salvos) || salvos.length !== 2) return padrao;
        const validos = opcoesValidas();
        return [...new Set([...salvos,...padrao].filter(id=>validos.includes(id)))].slice(0,2);
    }
    const botoes = [...document.querySelectorAll('[data-turno]')];
    window.atualizarAtalhosSuiri = function() {
        const ids = escolhas();
        botoes.forEach((botao,i)=>{
            const id = ids[i] || padrao[i];
            const [rotulo,icone] = rotulos.get(id);
            if (botao.dataset.destino === id) return;
            botao.dataset.turno = id.split('/').filter(Boolean).pop();
            botao.dataset.destino = id;
            botao.textContent = rotulo;
            window.desenharIconeAtalho?.(botao,icone);
            botao.onclick = () => {
                const atual = destinos().find(item=>item.id === id);
                if (!atual || !chaveAtalhos()) return window.atualizarAtalhosSuiri();
                atual.abrir();
            };
        });
    };
    let contaEdicao;
    const marcados = () => [...opcoes.querySelectorAll('input:checked')].map(c=>c.value);
    function validarEdicao() {
        const usados = marcados().length;
        for (const caixa of opcoes.querySelectorAll('input')) caixa.disabled = !caixa.checked && usados >= 2;
        formAtalhos.querySelector('[type=submit]').disabled = usados !== 2;
        estadoAtalhos.textContent = usados === 2 ? 'Para trocar, desmarque uma opção.' : 'Escolha mais ' + (2-usados) + (usados ? ' atalho.' : ' atalhos.');
    }
    function montarOpcoes(ids) {
        contaEdicao = chaveAtalhos();
        opcoes.replaceChildren();
        for (const id of opcoesValidas()) {
            const label = document.createElement('label'), caixa = document.createElement('input');
            caixa.type = 'checkbox';
            caixa.value = id;
            caixa.checked = ids.includes(id);
            label.append(caixa,rotulos.get(id)[0]);
            opcoes.append(label);
        }
        validarEdicao();
    }
    editor.addEventListener('toggle',()=>{ if(editor.open) montarOpcoes(escolhas()); });
    opcoes.addEventListener('change',validarEdicao);
    el('atalhos-padrao').onclick = () => montarOpcoes(padrao);
    formAtalhos.onsubmit = e => {
        e.preventDefault();
        const ids = marcados(), validos = opcoesValidas();
        if (!contaEdicao || contaEdicao !== chaveAtalhos() || ids.length !== 2 || !ids.every(i=>validos.includes(i))) {
            montarOpcoes(escolhas());
            estadoAtalhos.textContent = 'As opções mudaram. Confira os atalhos.';
            return;
        }
        try { localStorage.setItem(contaEdicao,JSON.stringify(ids)); } catch {
            estadoAtalhos.textContent = 'Não foi possível salvar neste aparelho.';
            return;
        }
        window.atualizarAtalhosSuiri();
        editor.open = false;
        menu.close();
        window.mostrarToast('Atalhos da tela Missão salvos.');
    };

    function abrirFuncao(tela, secao, id) {
        window.alternarTelas(tela,secao);
        const alvo = el(id);
        if (!alvo || alvo.closest('main.oculto')) return;
        if (id === 'cartao-registro-ponto') {
            if (alvo.classList.contains('oculto')) return;
            alvo.open = true;
        }
        alvo.scrollIntoView?.({block:'center'});
        const foco = alvo.matches('input,button') ? alvo : alvo.querySelector('summary');
        foco?.focus({preventScroll:true});
    }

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
                operacao:'turno trabalho missão operação',
                painel:'inspeção histórico presença', perfil:'meus dados senha foto telefone',
                relatorios:'pdf excel produtividade frequência'
            })[id]);
        }
        incluir('central','avisos','Avisos e aprovações','mural notificações recados mensagens');
        if (window.pendenciasSuiri?.permitido()) {
            incluir('central','pendencias','Pendências','aprovar aprovações revisão autorizar decisões',
                ()=>abrirFuncao('central','avisos','pendencias-equipe'));
        }
        if (perfilAtual?.suiri_livre_ponto !== false) {
            incluir('operacao','livro','Livro ponto','bater registrar marcar ponto entrada saída descanso pausa expediente retomar encerrar',
                ()=>abrirFuncao('operacao',undefined,'cartao-registro-ponto'));
        }
        incluir('operacao','tarefas','Buscar tarefa','missões etapas subtarefa urgente checklist',
            ()=>abrirFuncao('operacao',undefined,'buscar-tarefa'));
        incluir('perfil','extrato','Meu extrato','vales acerto mensal meus gastos histórico financeiro',
            ()=>abrirFuncao('perfil',undefined,'perfil-financeiro-titulo'));
        incluir('central','reposicao','Pedir reposição','pedido repor comprar material estoque',
            ()=>abrirFuncao('central','solicitacoes','input-pedido'));
        incluir('operacao','atalhos','Personalizar atalhos','trocar botões favoritos tela missão',()=>{
            el('suiri-menu-abrir').click();
            editor.open=true;
            editor.querySelector('summary').focus();
        });
        incluir('central','consumo','Meu consumo','lançar lançamento registrar repetir consumo próprio recente bebida lanche cardápio café',window.abrirMeuConsumo);
        incluir('central','solicitacoes','Solicitações','compras pedidos');
        const termosGestao = {comercial:'clientes fornecedores receber', pagar:'boleto despesas',
            compras:'lista reposição', caixa:'fechar fechamento'};
        for (const [id,,permitido] of suiriSecoesGestao()) {
            if (!permitido) continue;
            const aba = document.querySelector('[data-atalho-suiri="' + id + '"]');
            const nome = aba.getAttribute('aria-label') || aba.textContent.trim();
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
        const consulta = termos(campo);
        const uteis = consulta.filter(p=>!['a','o','as','os','de','do','da','dos','das','no','na','para'].includes(p));
        const palavras = uteis.length ? uteis : consulta;
        resultados.replaceChildren();
        resultados.hidden = !palavras.length;
        menu.classList.toggle('buscando', !resultados.hidden);
        if (resultados.hidden) return;
        const peso = i => {
            const nome = normalizar(i.nome);
            if (nome === consulta.join(' ')) return 0;
            return palavras.every(p=>nome.includes(p)) ? 1 : 2;
        };
        const encontrados = destinos().filter(i=>palavras.every(p=>i.busca.includes(p)));
        for (const item of encontrados.sort((a,b)=>peso(a)-peso(b))) {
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
        editor.open = false;
        window.atualizarAtalhosSuiri();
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

    window.atualizarAtalhosSuiri();

    // A busca só indexa os cartões autorizados. Cada cartão tem uma única ficha:
    // em telas largas movemos essa mesma ficha para o lado, sem duplicar ações.
    const filtro = el('buscar-tarefa'), urgente = el('so-urgentes'), resumo = el('resultado-turno');
    const abertas = el('ver-abertas'), feitas = el('ver-concluidas'), vazio = el('turno-vazio');
    const lista = el('lista-tarefas'), painel = el('painel-tarefa');
    const largo = matchMedia('(min-width: 860px)');
    const indice = new WeakMap();
    const titulo = card => card.querySelector('.suiri-missao-titulo-abrir');
    const expandida = card => !card.hidden && !card.parentElement.classList.contains('oculto')
        && !card.closest('.bloco-categoria-tarefas').hidden;
    const estadoAtual = () => JSON.stringify([usuarioAtual?.id, empresaAtualId]);
    let contexto, situacao, filtrando = false, concluidas = false;
    let selecao, destino, restaurar, rolagem = 0;

    function limparFiltros() {
        situacao = undefined;
        filtro.value = '';
        urgente.setAttribute('aria-pressed','false');
    }
    function recolher() {
        const ficha = painel.firstElementChild;
        if (selecao && ficha) {
            const dados = ficha.querySelector('.missao-detalhes');
            dados.open = dados.hasAttribute('data-aberta-no-celular');
            selecao.append(ficha);
            selecao.removeAttribute('data-selecionada');
            titulo(selecao).removeAttribute('aria-current');
        }
        painel.replaceChildren();
        painel.hidden = true;
        selecao = undefined;
    }
    function limparSessao() {
        limparFiltros();
        recolher();
        concluidas = filtrando = false;
        destino = restaurar = undefined;
        rolagem = 0;
        contexto = estadoAtual();
        if (!usuarioAtual?.id || !empresaAtualId) {
            for (const card of lista.querySelectorAll('.missao-tarefa')) card.remove();
            lista.hidden = resumo.hidden = vazio.hidden = el('filtros-turno').hidden = true;
            abertas.firstElementChild.textContent = feitas.firstElementChild.textContent = '0';
        }
    }
    function ficha(id) {
        const card = el('card-tarefa-' + id);
        return (selecao && selecao === card ? painel : card)?.querySelector('.missao-ficha');
    }
    function antesDeDesenhar() {
        if (estadoAtual() !== contexto) {
            limparSessao();
            for (const detalhes of lista.querySelectorAll('.missao-detalhes[open]')) detalhes.open = false;
        }
        const foco = document.activeElement;
        if (selecao) {
            destino = selecao.id;
            rolagem = painel.scrollTop;
            if (painel.contains(foco)) {
                restaurar = {id: destino, subitem: foco.dataset.subitem};
            } else if (foco === titulo(selecao)) restaurar = {id:destino};
        }
        recolher();
    }
    function mostrar(card) {
        if (selecao === card) return;
        recolher();
        if (!card) return;
        const ficha = card.querySelector('.missao-ficha');
        const dados = ficha.querySelector('.missao-detalhes');
        dados.toggleAttribute('data-aberta-no-celular', dados.open);
        dados.open = true;
        selecao = card;
        card.setAttribute('data-selecionada','');
        titulo(card).setAttribute('aria-current','true');
        painel.dataset.prioridade = card.dataset.prioridade;
        painel.hidden = false;
        painel.append(ficha);
        painel.scrollTop = destino === card.id ? rolagem : 0;
        if (restaurar?.id === card.id) {
            const etapa = restaurar.subitem && [...painel.querySelectorAll('[data-subitem]')]
                .find(btn => btn.dataset.subitem === restaurar.subitem);
            (etapa || titulo(card)).focus({preventScroll:true});
        }
    }
    function selecionarVisivel() {
        if (largo.matches) {
            const candidatas = [...lista.querySelectorAll('.missao-tarefa:not([hidden])')].filter(expandida);
            const preferida = destino ? el(destino) : selecao;
            mostrar(candidatas.includes(preferida) ? preferida
                : candidatas.find(card => card.hasAttribute('data-executando')) || candidatas[0]);
        } else recolher();
        destino = restaurar = undefined;
        rolagem = 0;
    }
    function configurarBotao(card) {
        const botao = titulo(card);
        botao.removeAttribute('aria-haspopup');
        botao.removeAttribute('aria-expanded');
        if (largo.matches) {
            botao.setAttribute('aria-controls', painel.id);
        } else if (card.hasAttribute('data-executando')) {
            botao.setAttribute('aria-controls','suiri-missao-foco');
            botao.setAttribute('aria-haspopup','dialog');
        } else {
            const dados = card.querySelector('.missao-detalhes');
            dados.id = 'detalhe-' + card.id;
            botao.setAttribute('aria-controls',dados.id);
            botao.setAttribute('aria-expanded',String(dados.open));
        }
    }
    function destacar(id) {
        const card = el('card-tarefa-' + id);
        if (!largo.matches || !card || !expandida(card) || !lista.contains(card)) return false;
        mostrar(card);
        const posicao = painel.getBoundingClientRect();
        if (posicao.top > innerHeight * .55 || posicao.bottom < 80) painel.scrollIntoView({block:'start'});
        return true;
    }
    lista.addEventListener('click', evento => {
        const botao = evento.target.closest('.suiri-missao-titulo-abrir');
        if (!botao || contexto !== estadoAtual()) return;
        const card = botao.closest('.missao-tarefa');
        if (largo.matches) {
            destacar(indice.get(card).id);
            if (evento.detail === 0) painel.focus({preventScroll:true});
        } else if (card.hasAttribute('data-executando')) {
            window.abrirChecklistMissao(indice.get(card).id);
        } else {
            const dados = card.querySelector('.missao-detalhes');
            dados.open = !dados.open;
            configurarBotao(card);
        }
    });
    largo.addEventListener('change', () => {
        recolher();
        lista.querySelectorAll('.missao-tarefa').forEach(configurarBotao);
        selecionarVisivel();
    });

    function atualizar() {
        if (estadoAtual() !== contexto) limparSessao();
        const palavras = termos(filtro);
        const prioridade = urgente.getAttribute('aria-pressed') === 'true';
        const ativo = !!situacao || prioridade || palavras.length > 0;
        let total = 0, encerradas = 0, pendentes = 0;
        abertas.setAttribute('aria-pressed',String(!concluidas));
        feitas.setAttribute('aria-pressed',String(concluidas));
        urgente.hidden = concluidas;
        if (!ativo && !concluidas) window.aplicarEstadoSanfonasTarefas();
        for (const bloco of lista.querySelectorAll('.bloco-categoria-tarefas')) {
            const botao = bloco.querySelector('.missao-categoria-toggle');
            const grupo = el(botao.getAttribute('aria-controls'));
            const fechado = grupo.id === 'lista-tarefas-concluidas-main';
            let quantidade = 0;
            for (const card of grupo.querySelectorAll('.missao-tarefa')) {
                total++;
                const atende = (fechado || !prioridade || card.matches('[data-em-aberto][data-prioridade="1"]'))
                    && palavras.every(t => indice.get(card)?.texto.includes(t))
                    && (fechado || !situacao || (indice.has(card) && situacao.incluir(indice.get(card).tarefa)));
                card.hidden = !atende || fechado !== concluidas;
                if (atende) quantidade++;
            }
            if (fechado) encerradas += quantidade;
            else pendentes += quantidade;
            bloco.hidden = fechado !== concluidas || !quantidade;
            if (!bloco.hidden && (ativo || fechado)) {
                grupo.classList.remove('oculto');
                botao.setAttribute('aria-expanded','true');
            }
        }
        const visiveis = concluidas ? encerradas : pendentes;
        abertas.firstElementChild.textContent = pendentes;
        feitas.firstElementChild.textContent = encerradas;
        filtrando = ativo;
        lista.classList.toggle('filtrada',ativo);
        lista.classList.toggle('encerradas',concluidas);
        lista.hidden = !visiveis;
        el('filtros-turno').hidden = !ativo && !total;
        resumo.hidden = !ativo;
        resumo.firstElementChild.textContent = visiveis ? (visiveis === 1 ? '1 tarefa' : visiveis + ' tarefas') : 'Nenhuma tarefa encontrada';
        if (situacao) resumo.firstElementChild.textContent = situacao.nome + ' · ' + resumo.firstElementChild.textContent;
        vazio.hidden = !!visiveis || ativo;
        vazio.textContent = concluidas ? 'Ainda não há tarefas concluídas neste turno.' : 'Nenhuma tarefa aberta neste turno.';
        selecionarVisivel();
    }
    abertas.onclick = () => { situacao = undefined; concluidas = false; atualizar(); };
    feitas.onclick = () => {
        situacao = undefined;
        concluidas = true;
        urgente.setAttribute('aria-pressed','false');
        atualizar();
    };
    filtro.oninput = atualizar;
    urgente.onclick = () => {
        urgente.setAttribute('aria-pressed', String(urgente.getAttribute('aria-pressed') !== 'true'));
        atualizar();
    };
    el('limpar-turno').onclick = () => { limparFiltros(); atualizar(); filtro.focus(); };
    window.filtroTurno = {
        indexar(card, tarefa) {
            const textos = [tarefa.titulo];
            if (Array.isArray(tarefa.subitens)) textos.push(...tarefa.subitens.map(s => s.texto));
            indice.set(card, {id:tarefa.id, tarefa, texto:normalizar(textos.join(' '))});
            configurarBotao(card);
        },
        missaoVisivel(id) {
            if(contexto!==estadoAtual()||id==null)return null;
            const tarefa=indice.get(el('card-tarefa-'+id))?.tarefa;
            if(!tarefa || tarefa.status==='concluida' || String(tarefa.empresa_id)!==String(empresaAtualId))return null;
            const situacaoCard=el('card-tarefa-'+id).querySelector('.missao-status');
            return {titulo:tarefa.titulo,estado:situacaoCard?.textContent?.trim()||''};
        },
        revisar(id) {
            if(contexto!==estadoAtual())limparSessao();
            limparFiltros();
            concluidas=false;
            const disponivel=!!this.missaoVisivel(id);
            if(disponivel)situacao={nome:'Em revisão',incluir:t=>String(t.id)===String(id)};
            atualizar();
            if(!disponivel)return false;
            const card=el('card-tarefa-'+id);
            if(!expandida(card))return false;
            card.scrollIntoView?.({block:'center'});
            window.abrirChecklistMissao?.(id);
            return true;
        },
        porSituacao(nome, incluir) {
            if (contexto !== estadoAtual()) limparSessao();
            limparFiltros();
            concluidas = false;
            situacao = {nome, incluir};
            atualizar();
        },
        ativo: () => filtrando,
        atualizar, antesDeDesenhar, selecionarVisivel, destacar, limparSessao, ficha
    };
})();
