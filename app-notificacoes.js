(() => {
    'use strict';

    const categorias = {
        mural: 'Mural de avisos',
        mensagem: 'Mensagens diretas',
        vencimento: 'Contas a vencer e vencendo hoje',
        atraso: 'Contas atrasadas',
        pagamento: 'Contas pagas',
        tarefaInicio: 'Tarefas iniciadas',
        tarefaFim: 'Tarefas concluídas',
        pontoEntrada: 'Entrada de funcionários',
        pontoSaida: 'Saída de funcionários',
        pontoPausa: 'Pausas do expediente',
        pontoRetorno: 'Retornos da pausa do expediente',
        consumo: 'Compras e consumos de funcionários',
        revisao: 'Solicitações e decisões de consumo',
        pedido: 'Pedidos de reposição',
        aprovacao: 'Tarefas autônomas e diárias para aprovação',
        inteligente: 'Suíri Inteligente — recomendações críticas'
    };
    const urgentes = ['mural', 'atraso', 'inteligente'];
    const tela = document.getElementById('tela-app');
    const topo = tela.querySelector('.suiri-acoes-topo');
    topo.insertAdjacentHTML('beforeend', `
        <button type="button" class="config-marca suiri-alertas-sino" id="abrir-alertas" aria-label="Notificações" hidden>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/></svg>
            <span id="alertas-contador" class="oculto"></span>
        </button>`);
    tela.insertAdjacentHTML('beforeend', `
        <dialog id="notificacoes-suiri" aria-labelledby="notificacoes-titulo">
            <div class="suiri-dialog-cabecalho"><h2 id="notificacoes-titulo">Notificações</h2>
                <button type="button" id="fechar-alertas" aria-label="Fechar notificações">×</button>
            </div>
            <div class="suiri-alertas-acoes">
                <button type="button" class="btn-secundario" id="ler-alertas">Marcar todas como lidas</button>
                <button type="button" class="btn-secundario" id="ver-central-alertas" hidden>Ver todas as notificações</button>
                <button type="button" class="btn-secundario" id="abrir-central-pelas-notificacoes">Central de Comando</button>
                <button type="button" class="btn-secundario" id="ajustar-alertas">Ajustes</button>
            </div>
            <p id="alertas-status" role="status"></p>
            <ul id="alertas-lista"></ul>
        </dialog>
        <dialog id="preferencias-alertas-suiri" aria-labelledby="preferencias-alertas-titulo">
            <div class="suiri-dialog-cabecalho"><h2 id="preferencias-alertas-titulo">Preferências de notificações</h2>
                <button type="button" id="fechar-preferencias-alertas" aria-label="Fechar preferências">×</button>
            </div>
            <p>Escolha os avisos que quer receber e quais aparecem em uma janela enquanto usa o aplicativo.</p>
            <div id="alertas-preferencias"></div>
        </dialog>`);
    const el = id => document.getElementById(id);
    const dialogo = el('notificacoes-suiri');
    const dialogoPreferencias = el('preferencias-alertas-suiri');
    const aprovacoes = el('atalho-aprovacoes').content.firstElementChild;
    dialogo.querySelector('.suiri-alertas-acoes').append(aprovacoes);
    const [publicar, formularioAviso] = el('publicacao-aviso-suiri').content.children;
    dialogo.querySelector('.suiri-alertas-acoes').append(publicar);
    dialogo.insertBefore(formularioAviso, el('alertas-status'));
    aprovacoes.addEventListener('click', () => { if(dialogo.open) dialogo.close(); });
    el('conteudo-configuracoes').insertAdjacentHTML('beforeend', `
        <section class="cartao-geral suiri-alertas-ajustes">
            <h2>Notificações</h2>
            <div class="suiri-alertas-acoes">
                <button type="button" class="btn-principal" id="abrir-preferencias-alertas">Escolher notificações</button>
                <button type="button" class="btn-secundario" id="abrir-alertas-ajustes">Ver notificações</button>
                <button type="button" class="btn-secundario oculto" id="ativar-alertas-android">Permissões do Android</button>
                <button type="button" class="btn-secundario" id="testar-push-android" hidden>Testar push em 30 segundos</button>
            </div>
            <p id="alertas-permissao" role="status"></p>
            <p id="alertas-teste-status" role="status"></p>
        </section>`);

    let identidade = null;
    let estado;
    let eventos = [];
    let geracao = 0;
    let consulta = null;
    let consultaCompletaPendente = false;
    const gruposPendentes = new Set();
    const fontesComErro = new Set();
    let timer;
    let foco;
    let erroConsulta = false;
    let registroPush;
    let pushAtivo = new Set();
    let filaPush = Promise.resolve();
    let avisosDaJanela = null;

    function categoriasPush() {
        return Object.keys(categorias).filter(tipo => preferencia(tipo).ativa && preferencia(tipo).bandeja);
    }

    function atualizarPush() {
        if (!identidade || !estado || !window.suiriAndroid?.registrarPush) return;
        const versao = geracao;
        if (registroPush) window.suiriAndroid.categoriasPush(registroPush.sessao, categoriasPush());
        const permissaoAndroid = window.suiriAndroid.estadoPermissoes?.().notificacoes;
        if (permissaoAndroid && permissaoAndroid !== 'permitidas') {
            pushAtivo.clear();
            el('alertas-permissao').textContent = 'Autorize as notificações nas permissões do Android.';
            return;
        }
        if (!navigator.onLine) {
            el('alertas-permissao').textContent = 'Avisos em segundo plano serão verificados ao reconectar.';
            return;
        }
        filaPush = filaPush.then(async () => {
            if (versao !== geracao) return;
            const registro = await window.suiriAndroid.registrarPush(identidade);
            if (versao !== geracao) return;
            if (!registro?.token || !registro.sessao || !registro.instalacao) {
                pushAtivo.clear();
                el('alertas-permissao').textContent = 'O aparelho ainda não registrou o push. O Suíri vai tentar de novo.';
                return;
            }
            registroPush = registro;
            let tipos = categoriasPush();
            // O worker pode entregar um aviso recente assim que o servidor vincula o aparelho.
            window.suiriAndroid.categoriasPush(registro.sessao, tipos);
            const registrar = lista => cliente.rpc('suiri_push_registrar_v1', {
                p_instalacao: registro.instalacao, p_sessao: registro.sessao, p_token: registro.token, p_categorias: lista
            });
            let {data, error} = await registrar(tipos);
            if (versao !== geracao) return;
            // A atualização do app e a migração de notificações podem chegar em momentos diferentes.
            if (error?.code === '22023' && tipos.includes('inteligente')) {
                tipos=tipos.filter(tipo=>tipo!=='inteligente');
                ({data,error}=await registrar(tipos));
            }
            if (versao !== geracao) return;
            if (error?.code === '22023' && tipos.some(tipo => tipo === 'pontoPausa' || tipo === 'pontoRetorno')) {
                tipos = tipos.filter(tipo => tipo !== 'pontoPausa' && tipo !== 'pontoRetorno');
                ({data, error} = await registrar(tipos));
            }
            if (versao === geracao) {
                window.suiriAndroid.categoriasPush(registro.sessao, tipos);
                pushAtivo = new Set(!error && data === true ? tipos : []);
                el('alertas-permissao').textContent = pushAtivo.size
                    ? 'Avisos em segundo plano ativos neste aparelho.'
                    : error ? 'Não foi possível registrar este aparelho no serviço de notificações.'
                        : tipos.length ? 'O envio em segundo plano ainda está indisponível no servidor.'
                        : 'Ative pelo menos uma categoria na bandeja do Android.';
                return !error && data === true ? registro : null;
            }
        }).catch(() => {
            if (versao === geracao) {
                pushAtivo.clear();
                el('alertas-permissao').textContent = 'Não foi possível verificar o push. O Suíri vai tentar de novo.';
            }
        });
        return filaPush;
    }

    function lerEstado() {
        try {
            const salvo = JSON.parse(localStorage.getItem(identidade) || '{}');
            return { preferencias: salvo.preferencias || {}, vistos: new Set(salvo.vistos || []), lidos: new Set(salvo.lidos || []), inicializadas: new Set(salvo.inicializadas || []) };
        } catch {
            return { preferencias: {}, vistos: new Set(), lidos: new Set(), inicializadas: new Set() };
        }
    }

    function salvarEstado() {
        try {
            localStorage.setItem(identidade, JSON.stringify({
                preferencias: estado.preferencias,
                vistos: [...estado.vistos].slice(-1500),
                lidos: [...estado.lidos].slice(-1500),
                inicializadas: [...estado.inicializadas]
            }));
        } catch { /* Preferências continuam disponíveis nesta sessão. */ }
    }

    function preferencia(tipo) {
        return { ativa: true, janela: urgentes.includes(tipo), bandeja: true, ...estado.preferencias[tipo] };
    }

    function podeReceberAcaoDaTarefa(executor) {
        const uid = usuarioAtual?.id;
        return !!uid && (executor === uid || window.podeSuiri?.('tarefas') || window.podeSuiri?.('inspecao'));
    }

    function alertaPermitido(item) {
        return (item.tipo !== 'tarefaInicio' && item.tipo !== 'tarefaFim') || podeReceberAcaoDaTarefa(item.executor);
    }

    function alertasVisiveis() {
        return estado ? eventos.filter(item => alertaPermitido(item)
            && (item.aprovacaoTarefa || preferencia(item.tipo).ativa)) : [];
    }

    function preferencias() {
        el('alertas-preferencias').innerHTML = Object.entries(categorias).map(([tipo, titulo]) => {
            const { ativa, janela, bandeja } = preferencia(tipo);
            if (!podeReceberAcaoDaTarefa(null)) {
                if (tipo === 'tarefaInicio') titulo = 'Início das minhas tarefas';
                if (tipo === 'tarefaFim') titulo = 'Conclusão das minhas tarefas';
            }
            const controleAndroid = window.suiriAndroid?.notificarDetalhes
                ? `<label><input type="checkbox" data-opcao="bandeja" ${bandeja ? 'checked' : ''} ${ativa ? '' : 'disabled'}> Na bandeja do Android</label>` : '';
            return `<fieldset data-alerta="${tipo}"><legend>${titulo}</legend>
                <label><input type="checkbox" data-opcao="ativa" ${ativa ? 'checked' : ''}> Receber</label>
                <label><input type="checkbox" data-opcao="janela" ${janela ? 'checked' : ''} ${ativa ? '' : 'disabled'}> Mostrar janela</label>
                ${controleAndroid}</fieldset>`;
        }).join('');
    }

    function renderizar() {
        const lista = el('alertas-lista');
        lista.replaceChildren();
        const habilitados = alertasVisiveis();
        const total = habilitados.filter(item => !estado.lidos.has(item.id)).length;
        const exibidos = avisosDaJanela ? habilitados.filter(item => avisosDaJanela.has(item.id)) : habilitados;
        el('alertas-contador').textContent = total > 99 ? '99+' : total;
        el('alertas-contador').classList.toggle('oculto', total === 0);
        el('abrir-alertas').hidden = total === 0;
        el('abrir-alertas').setAttribute('aria-label', total ? `Notificações, ${total} não lidas` : 'Notificações');
        el('notificacoes-titulo').textContent = avisosDaJanela ? 'Novos avisos' : 'Notificações';
        el('ver-central-alertas').hidden = !avisosDaJanela;
        el('ler-alertas').textContent = avisosDaJanela ? 'Marcar estes avisos como lidos' : 'Marcar todas como lidas';
        el('ler-alertas').disabled = !exibidos.some(item => !estado.lidos.has(item.id));
        el('alertas-status').textContent = erroConsulta
            ? 'Alguns alertas podem estar desatualizados. A consulta será repetida.'
            : exibidos.length ? '' : 'Nenhuma notificação recente.';
        for (const item of exibidos) {
            const linha = document.createElement('li');
            const botao = document.createElement('button');
            botao.type = 'button';
            botao.className = 'suiri-alerta-item';
            botao.classList.toggle('suiri-alerta-novo', !estado.lidos.has(item.id));
            const titulo = document.createElement('strong');
            titulo.textContent = item.titulo;
            const categoria = document.createElement('small');
            categoria.className = 'suiri-alerta-contexto';
            categoria.textContent = categorias[item.tipo];
            const quando = dataDeAviso(item.data);
            if (quando) {
                const data = document.createElement('time');
                data.dateTime = item.data;
                data.textContent = quando;
                categoria.append(' · ', data);
            }
            const detalhe = document.createElement('span');
            detalhe.textContent = item.detalhe;
            botao.append(categoria, titulo, detalhe);
            botao.onclick = () => {
                estado.lidos.add(item.id);
                salvarEstado();
                dialogo.close();
                if (item.abrir) item.abrir();
                renderizar();
            };
            linha.append(botao);
            lista.append(linha);
        }
    }

    const diaBrasil = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const dataHoraBrasil = new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo'
    });
    const moedaBrasil = new Intl.NumberFormat('pt-BR', {style: 'currency', currency: 'BRL'});
    const dataCurta = valor => String(valor).slice(0, 10).split('-').reverse().join('/');
    const instanteDeAviso = valor => /^\d{4}-\d{2}-\d{2}$/.test(valor) ? 0 : Date.parse(valor) || 0;
    const dataDeAviso = valor => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return dataCurta(valor);
        const instante = instanteDeAviso(valor);
        return instante ? dataHoraBrasil.format(instante) : '';
    };
    const moeda = valor => valor != null && valor !== '' && Number.isFinite(Number(valor)) ? moedaBrasil.format(Number(valor)) : '';
    const detalhes = (...partes) => partes.filter(Boolean).join('\n');
    const permissao = (...chaves) => chaves.some(chave => window.podeSuiri(chave));
    const pessoa = id => window.obterNomeColaborador?.(id, 'Colaborador') || 'Colaborador';

    const ir = (guia, alvo) => () => {
        window.alternarTelas(guia,guia==='central'?'solicitacoes':undefined);
        if (alvo === 'suiri-bloco-compras') suiriMostrarBlocoGestao('compras');
        if (alvo === 'suiri-bloco-pagar') suiriMostrarBlocoGestao('pagar');
        if (alvo) requestAnimationFrame(() => {
            const secao = el(alvo);
            if (secao?.tagName === 'DETAILS') secao.open = true;
            secao?.scrollIntoView({block:'start'});
        });
    };

    function abrirDialogo(ids = null) {
        if (dialogo.open) return;
        avisosDaJanela = ids;
        renderizar();
        foco = document.activeElement;
        dialogo.showModal();
    }

    async function consultar(grupos) {
        const versao = geracao;
        const uid = usuarioAtual.id;
        const perfil = perfilAtual;
        const gestaoConsumo = perfil.is_admin || perfil.is_socio || perfil.is_gerente;
        const agora = Date.now();
        const desde = new Date(agora - 7 * 86400000).toISOString();
        const hoje = diaBrasil.format(agora);
        const ate = diaBrasil.format(agora + 3 * 86400000);
        const empresa = empresaAtualId;
        const tabela = (nome, colunas) => cliente.from(nome).select(colunas).eq('empresa_id', empresa);
        const recentes = (query, campo, limite = desde) => window.todosRegistrosSuiri(
            query.gte(campo, limite).order(campo, {ascending:false}).order('id'));
        const registros = [];
        const fontes = [];
        const avisosLidosNoMural = new Set();
        const adicionar = (grupo, tipo, ref, data, titulo, detalhe, abrir, aprovac = false, executor) => {
            registros.push({ grupo, tipo, id: tipo + ':' + ref, data, titulo, detalhe, abrir, aprovacaoTarefa: aprovac, executor });
        };
        const fonte = (grupo, consultarFonte, aplicar) => {
            if (grupos && !grupos.has(grupo)) return;
            const promessa = Promise.resolve().then(consultarFonte).then(({ data, error }) => {
                if (error) throw error;
                aplicar(data);
            });
            fontes.push({grupo, promessa});
        };

        fonte('mural', () => window.buscarAvisosSuiri(desde, false), avisos => {
            for (const aviso of avisos || []) {
                const aprovar = aviso.tarefa_autonoma_id || aviso.ponto_freelance_id;
                const tipo = aprovar ? 'aprovacao' : aviso.destinado_a ? 'mensagem' : 'mural';
                if (!aprovar && aviso.lidos_por?.includes(uid)) avisosLidosNoMural.add(tipo + ':' + aviso.id);
                adicionar('mural', tipo,
                    aviso.id, aviso.criado_em, aviso.titulo || 'Novo aviso',
                    detalhes(aviso.mensagem, aviso.criado_por && `De ${pessoa(aviso.criado_por)}`),
                    () => window.abrirAvisoNoMuralSuiri(aviso.id), !!aviso.tarefa_autonoma_id);
            }
        });
        fonte('inicio', () => recentes(tabela('tarefas', 'id,titulo,hora_inicio,assumido_por'), 'hora_inicio'), tarefas => {
            for (const tarefa of (tarefas || [])) {
                if (!podeReceberAcaoDaTarefa(tarefa.assumido_por)) continue;
                adicionar('inicio', 'tarefaInicio', tarefa.id + ':' + tarefa.hora_inicio, tarefa.hora_inicio,
                    `${pessoa(tarefa.assumido_por)} iniciou uma tarefa`, tarefa.titulo, ir('operacao', 'secao-tarefas'),
                    false, tarefa.assumido_por);
            }
        });
        fonte('fim', () => recentes(tabela('suiri_historico_tarefas', 'id,concluida_em,registro'), 'concluida_em'), tarefas => {
            for (const linha of tarefas || []) {
                if (!linha.registro || !podeReceberAcaoDaTarefa(linha.registro.suiri_finalizado_por)) continue;
                adicionar('fim', 'tarefaFim', linha.id, linha.concluida_em,
                    `${pessoa(linha.registro.suiri_finalizado_por || linha.registro.assumido_por)} finalizou uma tarefa`, linha.registro.titulo,
                    ir('operacao', 'secao-tarefas'), false, linha.registro.suiri_finalizado_por);
            }
        });
        const camposPonto = 'id,perfil_id,horario_entrada,horario_saida,data_registro,status_turno';
        const pontosRecentes = campos => recentes(tabela('livro_ponto', campos), 'data_registro', desde.slice(0, 10));
        const consultarPontos = async () => {
            const resultado = await pontosRecentes(camposPonto + ',suiri_descansos');
            return resultado.error?.code === '42703' ? pontosRecentes(camposPonto) : resultado;
        };
        fonte('ponto', () => consultarPontos(), pontos => {
            for (const linha of pontos || []) {
                const autor = pessoa(linha.perfil_id);
                const destino = linha.perfil_id !== uid && permissao('inspecao') ? ir('painel') : ir('operacao', 'status-ponto');
                const registrar = (tipo, instante, acao, detalhe) => {
                    if (instante) adicionar('ponto', tipo, linha.id + ':' + instante, instante, `${autor} ${acao}`, detalhe, destino);
                };
                registrar('pontoEntrada', linha.horario_entrada, 'iniciou o expediente', 'Entrada registrada');
                registrar('pontoSaida', linha.horario_saida, 'finalizou o expediente', 'Saída registrada');
                const descansos = Array.isArray(linha.suiri_descansos) ? linha.suiri_descansos : [];
                for (const [indice, descanso] of descansos.entries()) {
                    registrar('pontoPausa', descanso.inicio, 'pausou o expediente', 'Pausa do expediente');
                    const encerradaAutomaticamente = linha.horario_saida
                        ? Date.parse(descanso.fim) >= Date.parse(linha.horario_saida)
                        : indice === descansos.length - 1 && linha.status_turno !== 'presente';
                    if (!encerradaAutomaticamente) {
                        registrar('pontoRetorno', descanso.fim, 'retornou da pausa', 'Pausa do expediente');
                    }
                }
            }
        });
        fonte('compras', () => recentes(tabela('itens_comprados', 'id,perfil_id,descricao_item,data_compra,valor_final'), 'data_compra', desde.slice(0, 10)), itens => {
            for (const item of itens || []) adicionar('compras', 'consumo', item.id, item.data_compra,
                'Consumo registrado', detalhes(item.descricao_item, pessoa(item.perfil_id), moeda(item.valor_final)), ir('central', 'secao-meu-consumo'));
        });
        fonte('pedidos', () => recentes(tabela('pedidos_compra', 'id,mensagem,status,criado_em,criado_por,data_comprado'), 'criado_em'), pedidos => {
            for (const pedido of pedidos || []) {
                if (pedido.criado_por !== uid && !permissao('compras')) continue;
                adicionar('pedidos', 'pedido', pedido.id + ':' + (pedido.status || 'pendente'), pedido.data_comprado || pedido.criado_em,
                    pedido.status === 'comprado' ? 'Reposição comprada' : 'Pedido de reposição', pedido.mensagem,
                    permissao('compras') ? ir('gestao','suiri-bloco-compras') : ir('central','secao-compras'));
            }
        });
        for (const gestao of gestaoConsumo ? [false, true] : [false]) {
            const grupo = gestao ? 'revisaoGestao' : 'revisaoPessoal';
            fonte(grupo, () => cliente.rpc('suiri_listar_consumos', { p_gestao: gestao, p_limite: 30, p_pular: 0 }), dados => {
                for (const item of dados?.itens || []) {
                    if (!gestao && item.status === 'pendente') continue;
                    const titulo = gestao ? 'Consumo para aprovação'
                        : item.status === 'aprovado' ? 'Consumo aprovado' : 'Consumo recusado';
                    adicionar(grupo, 'revisao', grupo + ':' + item.id + ':' + item.status, item.criado_em,
                        titulo, item.nome_item, gestao ? () => el('btn-consumo-pendencias').click() : ir('central', 'secao-meu-consumo'));
                }
            });
        }
        if (permissao('contas')) {
            const contas = () => tabela('contas_pagar', 'id,fornecedor_descricao,data_vencimento,data_pagamento,status,valor');
            const pendentes = () => contas().eq('status', 'pendente');
            const dadosConta = linha => detalhes(linha.fornecedor_descricao, moeda(linha.valor), `Vencimento em ${dataCurta(linha.data_vencimento)}`);
            fonte('vencimentos', () => pendentes().gte('data_vencimento', hoje).lte('data_vencimento', ate).order('data_vencimento').limit(100), linhas => {
                for (const linha of linhas || []) {
                    const data = linha.data_vencimento;
                    const venceHoje = data === hoje;
                    adicionar('vencimentos', 'vencimento', linha.id + ':' + data + (venceHoje ? ':hoje' : ''),
                        hoje, venceHoje ? 'Conta vence hoje' : 'Conta a vencer',
                        dadosConta(linha), ir('gestao', 'suiri-bloco-pagar'));
                }
            });
            const ontem = diaBrasil.format(agora - 86400000);
            fonte('atrasos', () => pendentes().lte('data_vencimento', ontem).order('data_vencimento', { ascending: false }).limit(100), linhas => {
                for (const linha of linhas || []) adicionar('atrasos', 'atraso', linha.id + ':' + linha.data_vencimento,
                    hoje, 'Conta atrasada', dadosConta(linha), ir('gestao', 'suiri-bloco-pagar'));
            });
            fonte('pagamentos', () => recentes(contas().eq('status', 'pago'), 'data_pagamento', desde.slice(0, 10)), linhas => {
                for (const linha of linhas || []) adicionar('pagamentos', 'pagamento', linha.id + ':' + linha.data_pagamento,
                    linha.data_pagamento, 'Conta paga', detalhes(linha.fornecedor_descricao, moeda(linha.valor)), ir('gestao', 'suiri-bloco-pagar'));
            });
        }

        const resultados = await Promise.allSettled(fontes.map(fonte => fonte.promessa));
        if (versao !== geracao || document.hidden) return;
        for (const id of avisosLidosNoMural) estado.lidos.add(id);
        const atualizados = new Set();
        resultados.forEach(({status}, indice) => {
            const {grupo} = fontes[indice];
            if (status === 'fulfilled') {
                fontesComErro.delete(grupo);
                atualizados.add(grupo);
            } else fontesComErro.add(grupo);
        });
        erroConsulta = fontesComErro.size > 0;
        const novas = registros.filter(item => alertaPermitido(item) && preferencia(item.tipo).ativa && !estado.vistos.has(item.id) && !estado.lidos.has(item.id)
            && (estado.inicializadas.has(item.grupo) || ['atraso', 'vencimento'].includes(item.tipo)));
        for (const item of registros) estado.vistos.add(item.id);
        for (const grupo of atualizados) estado.inicializadas.add(grupo);
        eventos = [...eventos.filter(item => !atualizados.has(item.grupo)), ...registros]
            .sort((a, b) => String(b.data).localeCompare(String(a.data)));
        salvarEstado();
        renderizar();
        if (!novas.length) return;
        if (window.suiriAndroid?.notificarDetalhes) {
            const mensagens = novas.filter(item => !pushAtivo.has(item.tipo) && preferencia(item.tipo).bandeja)
                .map(({id, titulo, detalhe, tipo, data}) => ({
                    id, titulo, detalhe: detalhe || titulo, categoria: categorias[tipo], instante: instanteDeAviso(data)
                }));
            if (mensagens.length) window.suiriAndroid.notificarDetalhes(mensagens)
                .catch(erro => console.warn('Notificações do Android:', erro.message));
        }
        const emEdicao = document.activeElement?.matches('input, textarea, select, [contenteditable]');
        const selecionadas = novas.filter(item => preferencia(item.tipo).janela);
        if (!emEdicao && selecionadas.length && !document.querySelector('dialog[open], .modal-overlay:not(.oculto)')) {
            abrirDialogo(new Set(selecionadas.map(item => item.id)));
        }
    }

    function sincronizar(grupos) {
        if (!identidade || !usuarioAtual || !perfilAtual || !navigator.onLine || document.hidden) return;
        if (Array.isArray(grupos)) grupos.forEach(grupo => gruposPendentes.add(grupo));
        else consultaCompletaPendente = true;
        if (consulta) return consulta;
        const versao = geracao;
        consulta = Promise.resolve().then(async () => {
            while (versao === geracao && !document.hidden && navigator.onLine
                && (consultaCompletaPendente || gruposPendentes.size)) {
                const proximos = consultaCompletaPendente ? null : new Set(gruposPendentes);
                consultaCompletaPendente = false;
                gruposPendentes.clear();
                await consultar(proximos);
            }
        }).catch(() => {
            if (versao !== geracao) return;
            erroConsulta = true;
            renderizar();
        }).finally(() => {
            if (versao === geracao) consulta = null;
        });
        return consulta;
    }

    window.pararNotificacoesSuiri = (desativar = true) => {
        geracao++;
        clearInterval(timer);
        if (desativar) {
            window.suiriAndroid?.desativarPush?.();
            if (registroPush && navigator.onLine) {
                const {instalacao, sessao} = registroPush;
                Promise.resolve(cliente.rpc('suiri_push_desativar_v1', {
                    p_instalacao: instalacao, p_sessao: sessao
                })).catch(() => {});
            }
            window.suiriAndroid?.limparNotificacoes?.().catch(() => {});
        }
        registroPush = null;
        pushAtivo.clear();
        identidade = null;
        consulta = null;
        consultaCompletaPendente = false;
        gruposPendentes.clear();
        fontesComErro.clear();
        estado = null;
        eventos = [];
        avisosDaJanela = null;
        erroConsulta = false;
        if (dialogoPreferencias.open) dialogoPreferencias.close();
        if (dialogo.open) dialogo.close();
        el('alertas-preferencias').replaceChildren();
        el('alertas-permissao').textContent = '';
        el('alertas-teste-status').textContent = '';
        renderizar();
    };

    window.iniciarNotificacoesSuiri = () => {
        if (!usuarioAtual || !perfilAtual || !empresaAtualId) return;
        const chave = `suiri-alertas:${empresaAtualId}:${usuarioAtual.id}`;
        if (identidade === chave) return sincronizar();
        window.pararNotificacoesSuiri(false);
        identidade = chave;
        estado = lerEstado();
        preferencias();
        const ajustesAndroid = el('ativar-alertas-android');
        ajustesAndroid.classList.toggle('oculto', !window.suiriAndroid?.permitirNotificacoes);
        el('testar-push-android').hidden = !window.suiriAndroid?.registrarPush;
        if (window.suiriAndroid?.abrirPermissoes) ajustesAndroid.textContent = 'Permissões do Android';
        atualizarPush();
        timer = setInterval(() => {
            atualizarPush();
            sincronizar();
        }, 60000);
        return sincronizar();
    };

    function garantirSessaoAlertas() {
        if (!usuarioAtual || !perfilAtual || !empresaAtualId || tela.classList.contains('oculto')) return false;
        if (!estado || identidade !== `suiri-alertas:${empresaAtualId}:${usuarioAtual.id}`) {
            window.iniciarNotificacoesSuiri();
        }
        return !!estado;
    }

    el('testar-push-android').onclick = async ({ currentTarget: botao }) => {
        const status = el('alertas-teste-status');
        if (!garantirSessaoAlertas() || botao.disabled) return;
        if (!navigator.onLine) {
            status.textContent = 'Conecte-se à internet para pedir o teste de push.';
            return;
        }
        const versao = geracao;
        botao.disabled = true;
        status.textContent = 'Preparando o teste neste aparelho…';
        try {
            const registro = await atualizarPush();
            if (versao !== geracao) return;
            if (!registro) throw new Error(el('alertas-permissao').textContent || 'Confira o registro de push deste aparelho.');
            const { data, error } = await cliente.rpc('suiri_agendar_teste_push_v1', {
                p_instalacao: registro.instalacao, p_sessao: registro.sessao
            });
            if (versao !== geracao) return;
            if (error || !data) {
                throw new Error(error?.code === 'PGRST202'
                    ? 'O teste de push ainda precisa ser habilitado no servidor.'
                    : error?.message || 'O servidor não confirmou o teste.');
            }
            status.textContent = 'Teste agendado. Agora volte à tela inicial ou bloqueie o celular. O servidor começa o envio após 30 segundos.';
        } catch (error) {
            if (versao === geracao) status.textContent = error.message || 'Não foi possível agendar o teste.';
        } finally {
            botao.disabled = false;
        }
    };

    el('alertas-preferencias').onchange = ({ target }) => {
        const grupo = target.closest('[data-alerta]');
        if (!grupo || !target.dataset.opcao || !estado) return;
        const tipo = grupo.dataset.alerta;
        estado.preferencias[tipo] = { ...preferencia(tipo), [target.dataset.opcao]: target.checked };
        grupo.querySelectorAll('[data-opcao]:not([data-opcao="ativa"])').forEach(input => {
            input.disabled = !preferencia(tipo).ativa;
        });
        if (!preferencia(tipo).ativa || !preferencia(tipo).bandeja) window.suiriAndroid?.cancelarCategoria?.(tipo);
        salvarEstado();
        atualizarPush();
        renderizar();
    };
    el('ativar-alertas-android').onclick = async () => {
        if (window.suiriAndroid?.abrirPermissoes) {
            window.suiriAndroid.abrirPermissoes();
            return;
        }
        const versao = geracao;
        const permitido = await window.suiriAndroid.permitirNotificacoes().catch(() => false);
        if (versao === geracao) el('alertas-permissao').textContent = permitido
            ? 'Avisos do Android autorizados.' : 'Autorize os avisos nas configurações do Android.';
    };
    el('abrir-alertas').onclick = el('abrir-alertas-ajustes').onclick = () => {
        if (!garantirSessaoAlertas()) return window.mostrarToast('Aguarde a abertura da sua sessão.', 'erro');
        abrirDialogo();
        sincronizar();
    };
    el('fechar-alertas').onclick = () => dialogo.close();
    el('abrir-central-pelas-notificacoes').onclick = () => {dialogo.close();window.alternarTelas('central','avisos');};
    el('abrir-preferencias-alertas').onclick = el('ajustar-alertas').onclick = () => {
        if (!garantirSessaoAlertas()) return window.mostrarToast('Aguarde a abertura da sua sessão.', 'erro');
        if (dialogoPreferencias.open) return;
        preferencias();
        dialogoPreferencias.showModal();
    };
    el('fechar-preferencias-alertas').onclick = () => dialogoPreferencias.close();
    el('ver-central-alertas').onclick = () => {
        avisosDaJanela = null;
        renderizar();
        el('notificacoes-titulo').closest('.suiri-dialog-cabecalho').querySelector('button').focus();
    };
    el('ler-alertas').onclick = () => {
        if (!estado) return;
        for (const item of alertasVisiveis()) {
            if (!avisosDaJanela || avisosDaJanela.has(item.id)) estado.lidos.add(item.id);
        }
        salvarEstado();
        if (!avisosDaJanela) window.suiriAndroid?.limparNotificacoes?.().catch(() => {});
        renderizar();
    };
    dialogo.addEventListener('close', () => {
        if (dialogo.open) return;
        avisosDaJanela = null;
        renderizar();
        if (identidade) foco?.focus();
    });
    window.atualizarNotificacoesSuiri = sincronizar;
    window.suiriPushAtivo = tipo => pushAtivo.has(tipo);
    window.suiriAlertaAtivo = tipo => !!(estado && preferencia(tipo).ativa);
    document.addEventListener('visibilitychange', sincronizar);
    window.addEventListener('online', sincronizar);
    window.addEventListener('online', atualizarPush);
    window.addEventListener('suiri-android-permissoes', atualizarPush);
})();
