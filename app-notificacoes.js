(() => {
    'use strict';

    const categorias = {
        mural: 'Mural de avisos',
        mensagem: 'Mensagens diretas',
        vencimento: 'Contas a vencer e vencendo hoje',
        atraso: 'Contas atrasadas',
        pagamento: 'Contas pagas',
        tarefaNova: 'Novas tarefas disponíveis',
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
            <div class="suiri-dialog-cabecalho">
                <h2 id="notificacoes-titulo" tabindex="-1">Notificações</h2>
                <button type="button" id="buscar-alertas" aria-label="Pesquisar notificações" aria-expanded="false" aria-controls="alertas-busca">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.7"/><path d="m16 16 5 5"/></svg>
                </button>
                <button type="button" id="ajustar-alertas" aria-label="Preferências de notificações">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4m5 0h9M3 17h10m5 0h3"/><circle cx="9.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/></svg>
                </button>
                <button type="button" id="fechar-alertas" aria-label="Fechar notificações">×</button>
            </div>
            <div id="alertas-busca" hidden>
                <input type="search" id="termo-alertas" placeholder="Buscar aviso, pessoa ou assunto" aria-label="Pesquisar nos avisos" autocomplete="off">
            </div>
            <div id="filtros-alertas" role="group" aria-label="Filtrar notificações">
                <button type="button" data-filtro-alertas="todas" aria-pressed="true">Todas</button>
                <button type="button" data-filtro-alertas="acao" aria-pressed="false">Pendências <b></b></button>
                <button type="button" data-filtro-alertas="novas" aria-pressed="false">Não lidas <b></b></button>
            </div>
            <div class="alertas-barra">
                <small id="resumo-alertas" role="status"></small>
                <button type="button" id="ler-alertas">Marcar todas como lidas</button>
            </div>
            <div class="alertas-rolagem">
                <p id="alertas-status" role="status"></p>
                <ul id="alertas-lista"></ul>
                <button type="button" class="btn-secundario" id="mais-alertas" hidden>Mostrar mais</button>
            </div>
            <button type="button" class="btn-principal" id="ver-central-alertas" hidden>Ver todas as notificações</button>
            <div class="suiri-alertas-acoes">
                <button type="button" class="btn-secundario" id="abrir-central-pelas-notificacoes">Central de Comando</button>
            </div>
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
    dialogo.querySelector('.alertas-rolagem').insertBefore(formularioAviso, el('alertas-status'));
    publicar.addEventListener('suiri-publicacao-aberta', () => {
        if (!formularioAviso.classList.contains('oculto')) {
            rolagem.scrollTop = 0;
            el('input-titulo-aviso')?.focus({preventScroll:true});
        }
    });
    aprovacoes.addEventListener('click', () => { if(dialogo.open) dialogo.close(); });
    el('conteudo-configuracoes').insertAdjacentHTML('beforeend', `
        <section class="cartao-geral suiri-alertas-ajustes">
            <h2>Notificações</h2>
            <div class="suiri-alertas-acoes">
                <button type="button" class="btn-principal" id="abrir-preferencias-alertas">Escolher notificações</button>
                <button type="button" class="btn-secundario" id="abrir-alertas-ajustes">Ver notificações</button>
                <button type="button" class="btn-secundario oculto" id="ativar-alertas-android">Permissões do Android</button>
            </div>
            <p id="alertas-permissao" role="status"></p>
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

    let repeticaoPush, falhasPush=0;
    function tentarNovamente(){
        clearTimeout(repeticaoPush);
        if (!identidade || !navigator.onLine || document.hidden || falhasPush>=3) return;
        repeticaoPush=setTimeout(atualizarPush,[10000,30000,90000][falhasPush++]);
    }
    function categoriasPush() {
        return Object.keys(categorias).filter(tipo => preferencia(tipo).ativa && preferencia(tipo).bandeja);
    }

    function atualizarPush() {
        if (!identidade || !estado || !window.suiriAndroid?.registrarPush) return;
        const versao = geracao;
        clearTimeout(repeticaoPush);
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
                tentarNovamente();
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
            if (error?.code === '22023' && tipos.includes('tarefaNova')) {
                tipos=tipos.filter(tipo=>tipo!=='tarefaNova');
                ({data,error}=await registrar(tipos));
                if (versao !== geracao) return;
            }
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
                if (!error && data===true) {
                    clearTimeout(repeticaoPush);
                    falhasPush=0;
                    return registro;
                }
                if(error || tipos.length) tentarNovamente();
                return null;
            }
        }).catch(() => {
            if (versao === geracao) {
                pushAtivo.clear();
                tentarNovamente();
                el('alertas-permissao').textContent = 'Não foi possível verificar o push. O Suíri vai tentar de novo.';
            }
        });
        return filaPush;
    }

    function lerEstado() {
        try {
            const salvo = JSON.parse(localStorage.getItem(identidade) || '{}');
            return { muralLidos: new Set(salvo.muralLidos || []), preferencias: salvo.preferencias || {}, vistos: new Set(salvo.vistos || []), lidos: new Set(salvo.lidos || []), inicializadas: new Set(salvo.inicializadas || []) };
        } catch {
            return { muralLidos: new Set(), preferencias: {}, vistos: new Set(), lidos: new Set(), inicializadas: new Set() };
        }
    }

    function salvarEstado() {
        try {
            localStorage.setItem(identidade, JSON.stringify({
                preferencias: estado.preferencias,
                muralLidos: [...estado.muralLidos].slice(-1500),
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
        if (item.escopo !== escopo()) return false;
        if (item.grupo === 'ponto') return item.executor === usuarioAtual.id || permissao('ponto','inspecao','financeiro','relatorios');
        if (item.grupo === 'compras') return item.executor === usuarioAtual.id || permissao('financeiro','relatorios');
        if (item.grupo === 'revisaoGestao') return podeRevisar();
        if (item.grupo === 'pedidos') return item.executor === usuarioAtual.id || permissao('compras');
        if (['vencimentos','atrasos','pagamentos'].includes(item.grupo)) return permissao('contas');
        return !['tarefaInicio','tarefaFim'].includes(item.tipo) || podeReceberAcaoDaTarefa(item.executor);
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

    const assuntos = {
        mural: ['Mural', 'Ler aviso', 'aviso'], mensagem: ['Mensagem', 'Ler mensagem', 'aviso'],
        aprovacao: ['Aprovação', 'Revisar solicitação', 'revisao'],
        inteligente: ['Assistente', 'Ver recomendação', 'alerta'],
        atraso: ['Financeiro', 'Revisar conta', 'conta'], vencimento: ['Financeiro', 'Ver conta', 'conta'],
        pagamento: ['Financeiro', 'Ver pagamentos', 'conta'],
        tarefaNova: ['Missões', 'Ver tarefa', 'missao'],
        tarefaInicio: ['Missões', 'Ver missão', 'missao'], tarefaFim: ['Missões', 'Ver missões', 'missao'],
        pontoEntrada: ['Livro ponto', 'Ver jornada', 'ponto'], pontoSaida: ['Livro ponto', 'Ver jornada', 'ponto'],
        pontoPausa: ['Livro ponto', 'Ver jornada', 'ponto'], pontoRetorno: ['Livro ponto', 'Ver jornada', 'ponto'],
        consumo: ['Consumo', 'Ver consumo', 'consumo'], revisao: ['Consumo', 'Revisar consumo', 'revisao'],
        pedido: ['Compras', 'Ver pedido', 'consumo']
    };
    const icones = {
        conta: 'M5 3h14v18l-3-2-4 2-4-2-3 2z M9 8h6m-6 4h4',
        alerta: 'M10.4 4.6a1.85 1.85 0 0 1 3.2 0l8 13.5a1.85 1.85 0 0 1-1.6 2.8H4a1.85 1.85 0 0 1-1.6-2.8ZM12 10v4m0 3v.1',
        aviso: 'M4 4h16q1 0 1 2v10q0 2-2 2h-9l-5 3v-3q-2 0-2-2V6q0-2 1-2ZM7 9h10m-10 4h6',
        ponto: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2',
        revisao: 'M8 5H5v16h14V5h-3M9 3h6v4H9z M8.5 13l2.5 2.5 5-5',
        consumo: 'M3 4h2l3 12h11l2-9H6M9 20h.2m8.8 0h.2M12 3v8m-3-3 3 3 3-3',
        missao: 'M19 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h9 M8 11l4 4 9-11',
        ler: 'M3 6h18v13H3z M3 7l9 6 9-6', lida: 'M3 10l9-7 9 7v10H3zM3 10l9 5 9-5'
    };
    function icone(nome) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const path = document.createElementNS(svg.namespaceURI, 'path');
        svg.setAttribute('viewBox','0 0 24 24');
        svg.setAttribute('aria-hidden','true');
        path.setAttribute('d', icones[nome]);
        svg.append(path);
        return svg;
    }
    const texto = (tag, classe, conteudo) => {
        const node = document.createElement(tag);
        node.className = classe;
        node.textContent = conteudo;
        return node;
    };
    const normalizar = valor => String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
    const filtros = [...dialogo.querySelectorAll('[data-filtro-alertas]')];
    const rolagem = dialogo.querySelector('.alertas-rolagem');
    let filtro = 'todas';
    let limite = 30;
    const naoLida = item => !estado.lidos.has(item.id);
    const exigeAcao = item => !!item.prioridade;
    function filtrar(itens) {
        if (avisosDaJanela) return itens.filter(item => avisosDaJanela.has(item.id));
        const termo = normalizar(el('termo-alertas').value);
        return itens.filter(item => (filtro === 'todas' || (filtro === 'acao' ? exigeAcao(item) : naoLida(item)))
            && (!termo || normalizar([item.titulo, item.detalhe, assuntos[item.tipo][0], categorias[item.tipo]].join(' ')).includes(termo)));
    }

    function criarLinha(item) {
        const [assunto, acao, simbolo] = assuntos[item.tipo];
        const linha = document.createElement('li');
        const nova = naoLida(item);
        linha.className = 'alerta-linha';
        linha.dataset.item = item.id;
        linha.dataset.nivel = item.prioridade === 2 ? 'urgente' : item.prioridade ? 'pendente' : simbolo;
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'suiri-alerta-item';
        botao.classList.toggle('suiri-alerta-novo', nova);
        const marca = texto('span','alerta-marca','');
        marca.append(icone(simbolo));
        const bloco = document.createElement('div');
        const categoria = texto('small','suiri-alerta-contexto', assunto);
        const horario = instanteDeAviso(item.data);
        const quando = horario && diaBrasil.format(horario) === diaBrasil.format(Date.now())
            ? (window.suiriGlobal?.regiaoAtual?.fuso ? window.suiriGlobal.instante(horario,true) : dataDeAviso(item.data).slice(-5)) : item.prazo ? '' : dataDeAviso(item.data);
        if (quando) {
            const data = texto('time','',quando);
            data.dateTime = item.data;
            categoria.append(' · ',data);
        }
        bloco.append(categoria, texto('strong','',item.titulo));
        if (item.detalhe) bloco.append(texto('span','alerta-detalhe',item.detalhe));
        if (item.abrir) bloco.append(texto('span','alerta-destino',item.acao || acao));
        botao.append(marca, bloco);
        botao.onclick = () => {
            estado.lidos.add(item.id);
            salvarEstado();
            dialogo.close();
            item.abrir?.();
        };
        const alternar = document.createElement('button');
        alternar.type = 'button';
        alternar.className = 'alerta-leitura';
        alternar.title = nova ? 'Marcar como lida' : 'Marcar como não lida';
        alternar.setAttribute('aria-label', alternar.title + ' · ' + item.titulo);
        alternar.append(icone(nova ? 'ler' : 'lida'));
        alternar.onclick = () => {
            if (naoLida(item)) estado.lidos.add(item.id);
            else estado.lidos.delete(item.id);
            salvarEstado();
            renderizar();
            const alvo = [...el('alertas-lista').children].find(li => li.dataset.item === item.id);
            (alvo?.querySelector('.alerta-leitura') || filtros.find(b => b.dataset.filtroAlertas === filtro)).focus({preventScroll:true});
        };
        linha.append(botao, alternar);
        return linha;
    }

    function renderizar() {
        const lista = el('alertas-lista');
        const habilitados = alertasVisiveis();
        const total = habilitados.filter(naoLida).length;
        const pendentes = habilitados.filter(exigeAcao).length;
        const exibidos = filtrar(habilitados);
        el('alertas-contador').textContent = total > 99 ? '99+' : total;
        el('alertas-contador').classList.toggle('oculto', total === 0);
        el('abrir-alertas').hidden = !identidade;
        el('abrir-alertas').setAttribute('aria-label', total ? `Notificações, ${total} não lidas` : 'Notificações');
        el('notificacoes-titulo').textContent = avisosDaJanela ? 'Novos avisos' : 'Notificações';
        el('ver-central-alertas').hidden = !avisosDaJanela;
        el('filtros-alertas').hidden = el('buscar-alertas').hidden = !!avisosDaJanela;
        filtros.forEach(b => {
            b.setAttribute('aria-pressed', String(b.dataset.filtroAlertas === filtro));
            const n = b.querySelector('b');
            if (n) n.textContent = b.dataset.filtroAlertas === 'acao' ? pendentes : total;
        });
        const parcial = avisosDaJanela || filtro !== 'todas' || normalizar(el('termo-alertas').value);
        el('ler-alertas').textContent = parcial ? 'Marcar seleção como lida' : 'Marcar todas como lidas';
        el('ler-alertas').disabled = !exibidos.some(naoLida);
        el('resumo-alertas').textContent = exibidos.length === 1 ? '1 aviso' : exibidos.length + ' avisos';
        const aviso = !navigator.onLine ? 'Sem conexão. Exibindo a última consulta.' :
            erroConsulta ? 'Algumas informações podem estar desatualizadas.' : '';
        const vazio = normalizar(el('termo-alertas').value) ? 'Nenhum resultado. Tente outro termo.' :
            filtro === 'novas' ? 'Você leu todos os avisos.' : filtro === 'acao' ? 'Nenhuma pendência por aqui.' : 'Nenhuma notificação recente.';
        el('alertas-status').textContent = aviso || (!exibidos.length ? vazio : '');
        const grupos = new Map();
        const hoje = diaBrasil.format(new Date());
        for (const item of exibidos) {
            const instante = instanteDeAviso(item.data);
            const dia = instante ? diaBrasil.format(instante) : item.data;
            const grupo = item.prioridade === 2 ? 'Atenção imediata' : item.prioridade ? 'Aguardam ação' :
                dia === hoje ? 'Hoje' : 'Dias anteriores';
            if (!grupos.has(grupo)) grupos.set(grupo, []);
            grupos.get(grupo).push(item);
        }
        const fragmento = document.createDocumentFragment();
        let restantes = limite;
        for (const grupo of ['Atenção imediata', 'Aguardam ação', 'Hoje', 'Dias anteriores']) {
            const itens = grupos.get(grupo);
            if (!itens || restantes <= 0) continue;
            const cabecalho = texto('li','alerta-grupo',grupo);
            if (grupo === 'Atenção imediata') cabecalho.classList.add('alerta-critico');
            fragmento.append(cabecalho);
            for (const item of itens.slice(0, restantes)) fragmento.append(criarLinha(item));
            restantes -= itens.length;
        }
        const posicao = rolagem.scrollTop;
        lista.replaceChildren(fragmento);
        el('mais-alertas').hidden = restantes >= 0;
        rolagem.scrollTop = posicao;
    }

    function reiniciarLista() {
        limite = 30;
        rolagem.scrollTop = 0;
        renderizar();
    }
    filtros.forEach(b => b.onclick = () => {
        filtro = b.dataset.filtroAlertas;
        reiniciarLista();
    });
    el('mais-alertas').onclick = () => { limite += 30; renderizar(); };
    el('termo-alertas').oninput = reiniciarLista;
    el('buscar-alertas').onclick = () => {
        const aberta = el('alertas-busca').hidden;
        el('alertas-busca').hidden = !aberta;
        el('buscar-alertas').setAttribute('aria-expanded',String(aberta));
        if (aberta) el('termo-alertas').focus();
        else { el('termo-alertas').value = ''; reiniciarLista(); }
    };
    function limparFiltros() {
        filtro = 'todas';
        el('alertas-busca').hidden = true;
        el('buscar-alertas').setAttribute('aria-expanded','false');
        el('termo-alertas').value = '';
        limite = 30;
        rolagem.scrollTop = 0;
    }

    const diaSaoPaulo = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const diaBrasil = {format:d=>window.suiriGlobal?.regiaoAtual?.fuso
        ? window.suiriCalendario.civil(d).slice(0,10) : diaSaoPaulo.format(d)};
    const dataHoraBrasil = new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo'
    });
    const moedaBrasilPadrao=new Intl.NumberFormat('pt-BR', {style: 'currency', currency: 'BRL'});
    const moedaBrasil={format:v=>window.suiriGlobal?.moeda(v) ?? moedaBrasilPadrao.format(v)};
    const dataCurta = valor => window.suiriGlobal?.data(String(valor).slice(0,10)) ?? String(valor).slice(0, 10).split('-').reverse().join('/');
    const instanteDeAviso = valor => /^\d{4}-\d{2}-\d{2}$/.test(valor) ? 0 : Date.parse(valor) || 0;
    const dataDeAviso = valor => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return dataCurta(valor);
        const instante = instanteDeAviso(valor);
        return instante ? (window.suiriGlobal?.regiaoAtual?.fuso ? window.suiriGlobal.instante(instante) : dataHoraBrasil.format(instante)) : '';
    };
    const moeda = valor => valor != null && valor !== '' && Number.isFinite(Number(valor)) ? moedaBrasil.format(Number(valor)) : '';
    const detalhes = (...partes) => partes.filter(Boolean).join(' · ');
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
        limparFiltros();
        avisosDaJanela = ids;
        renderizar();
        foco = document.activeElement;
        dialogo.showModal();
        el("notificacoes-titulo").focus({preventScroll:true});
    }

    function chaveDoAviso(tipo, ref) {
        const partes = /^(tarefaInicio|pontoPausa|pontoRetorno)$/.test(tipo) && /^([^:]+):(.+)$/.exec(ref);
        if (partes && Number.isFinite(Date.parse(partes[2]))) ref = partes[1] + ':' + Date.parse(partes[2]);
        return tipo + ':' + ref;
    }

    const podeRevisar = () => window.podeRevisarConsumoSuiri?.()
        ?? !!(perfilAtual?.is_admin || perfilAtual?.is_socio || perfilAtual?.is_gerente);
    const escopo = () => JSON.stringify([usuarioAtual?.id, empresaAtualId, perfilAtual?.is_admin, perfilAtual?.setor, perfilAtual?.suiri_participa_missoes,
        window.permissoesSuiri?.() || [], podeRevisar()]);

    // O conteúdo completo continua acessível depois de entrar no app.
    function paraAndroid(item) {
        const {id, chave, titulo, detalhe, tipo, data} = item;
        const texto = {
            tarefaNova: ['Nova tarefa disponível', 'Abra Missões para ver a tarefa.'],
            mural: ['Novo aviso no mural', 'Confira o comunicado da equipe.'],
            mensagem: ['Nova mensagem direta', 'Toque para ler sua mensagem privada.'],
            aprovacao: ['Solicitação para aprovação', 'Confira os detalhes antes de decidir.'],
            inteligente: ['Suíri Inteligente · Atenção necessária', 'Confira o motivo e a ação recomendada na Central.'],
            consumo: [titulo, 'Confira o item e o valor em Consumo.'],
            revisao: [titulo, item.prioridade ? 'Revise o item, a quantidade e o valor antes de decidir.' : 'Confira a decisão em Meu consumo.'],
            pedido: [titulo, 'Confira os itens na área de compras.'],
            pagamento: [titulo, 'Confira o registro em Contas pagas.']
        }[tipo];
        const instante = instanteDeAviso(data);
        let corpo = texto?.[1] || detalhe || titulo;
        if (tipo === 'vencimento' || tipo === 'atraso') corpo = 'Vencimento em ' + dataCurta(item.prazo) + ' · Confira o pagamento em Contas.';
        return {id, identidade, chave, titulo: texto?.[0] || titulo, detalhe: corpo,
            categoria: categorias[tipo], instante};
    }

    const abrirConsumo = () => {
        window.abrirMeuConsumo();
        el('meu-consumo-solicitacoes').open = true;
    };

    const visaoEmpresa = () => perfilAtual?.is_admin || permissao('tarefas','inspecao','relatorios','ponto','contas','compras','financeiro');
    const verAssistente = (visao, id) => {
        window.alternarTelas('central','resumo');
        const seletor = document.querySelector('[data-central-visao="' + visao + '"]');
        if (seletor && seletor.getAttribute('aria-pressed') !== 'true') seletor.click();
        window.suiriInteligente?.verAviso?.(visao,id);
        el('suiri-inteligente')?.scrollIntoView?.({block:'start'});
    };
    const dadosIntel = new Map();
    window.registrarAlertasInteligentesSuiri = (visao, dados) => {
        if (!identidade || identidade !== `suiri-alertas:${empresaAtualId}:${usuarioAtual?.id}`) return;
        dadosIntel.set(visao, {dados, escopo: escopo()});
        sincronizar(['intel-' + visao]);
    };

    async function consultar(grupos) {
        const versao = geracao;
        const uid = usuarioAtual.id;
        const acesso = escopo();
        const gestaoConsumo = podeRevisar();
        const agora = Date.now();
        const desde = new Date(agora - 7 * 86400000).toISOString();
        const hoje = diaBrasil.format(agora);
        const ate = window.suiriCalendario?.somar(hoje,3) ?? diaBrasil.format(agora + 3 * 86400000);
        const empresa = empresaAtualId;
        const tabela = (nome, colunas) => cliente.from(nome).select(colunas).eq('empresa_id', empresa);
        const recentes = (query, campo, limite = desde) => window.todosRegistrosSuiri(
            query.gte(campo, limite).order(campo, {ascending:false}).order('id'));
        const registros = [];
        const fontes = [];
        const avisosLidosNoMural = new Set();
        const adicionar = (grupo, tipo, ref, data, titulo, detalhe, abrir, aprovac = false, executor, opcoes = {}) => {
            registros.push({ grupo, tipo, id: tipo + ':' + ref, escopo: acesso, data, titulo, detalhe, abrir,
                chave: chaveDoAviso(tipo, opcoes.referencia || ref), aprovacaoTarefa: aprovac, executor, ...opcoes });
        };
        const fonte = (grupo, consultarFonte, aplicar) => {
            if (grupos && !grupos.has(grupo)) return;
            const promessa = Promise.resolve().then(consultarFonte).then(({ data, error }) => {
                if (error) throw error;
                aplicar(data);
            });
            fontes.push({grupo, promessa});
        };

        for (const visao of visaoEmpresa() ? ['empresa','pessoal'] : ['pessoal']) {
            if (window.suiriConfig?.ambiente === 'demo') break;
            const grupo = 'intel-' + visao;
            fonte(grupo, async () => {
                const cache = dadosIntel.get(visao);
                dadosIntel.delete(visao);
                if (cache?.escopo === acesso) return {data: cache.dados};
                const r = await cliente.rpc('suiri_inteligente_listar_v1', {p_visao: visao});
                return r.error?.code === 'PGRST202' ? {data: null} : r;
            }, dados => {
                if (!dados?.habilitado || dados.desatualizado) return;
                for (const a of dados.alertas || []) {
                    if (a.nivel !== 'critico' || a.acao === 'dispensar' ||
                        (a.acao === 'adiar' && Date.parse(a.adiado_ate) > agora)) continue;
                    adicionar(grupo, 'inteligente', a.id, a.aberto_em, a.titulo, detalhes(a.motivo,a.sugestao),
                        () => verAssistente(visao, a.id), false, null, {prioridade: 2});
                }
            });
        }
        fonte('mural', () => window.buscarAvisosSuiri(desde, false), avisos => {
            for (const aviso of avisos || []) {
                const aprovar = aviso.tarefa_autonoma_id || aviso.ponto_freelance_id;
                const tipo = aprovar ? 'aprovacao' : aviso.destinado_a ? 'mensagem' : 'mural';
                if (!aprovar && aviso.lidos_por?.includes(uid)) avisosLidosNoMural.add(tipo + ':' + aviso.id);
                adicionar('mural', tipo,
                    aviso.id, aviso.criado_em, aviso.titulo || 'Novo aviso',
                    detalhes(aviso.mensagem, aviso.criado_por && `De ${pessoa(aviso.criado_por)}`),
                    () => window.abrirAvisoNoMuralSuiri(aviso.id), !!aviso.tarefa_autonoma_id, null, {prioridade: aprovar ? 1 : 0});
            }
        });
        fonte('novasTarefas', () => recentes(tabela('tarefas',
            'id,titulo,criado_por,criado_em,status,autonoma,aguardando_aprovacao,destinado_a,setor_destinado,assumido_por')
            .eq('status','pendente'), 'criado_em'), tarefas => {
            if (!perfilAtual || perfilAtual.suiri_participa_missoes === false) return;
            for (const tarefa of tarefas || []) {
                if (tarefa.status !== 'pendente' || tarefa.autonoma || tarefa.aguardando_aprovacao
                    || tarefa.assumido_por || tarefa.criado_por === uid) continue;
                if (tarefa.destinado_a ? tarefa.destinado_a !== uid
                    : !['','todos',perfilAtual.setor || 'frente'].includes(tarefa.setor_destinado || '')) continue;
                adicionar('novasTarefas','tarefaNova',tarefa.id,tarefa.criado_em,
                    tarefa.destinado_a ? 'Nova tarefa para você' : 'Nova tarefa disponível', tarefa.titulo, () => {
                        window.alternarTelas('operacao');
                        if (!window.filtroTurno?.revisar?.(tarefa.id)) el('secao-tarefas')?.scrollIntoView?.({block:'start'});
                    });
            }
        });
        fonte('inicio', () => recentes(tabela('tarefas', 'id,titulo,hora_inicio,assumido_por'), 'hora_inicio'), tarefas => {
            for (const tarefa of (tarefas || [])) {
                if (!podeReceberAcaoDaTarefa(tarefa.assumido_por)) continue;
                adicionar('inicio', 'tarefaInicio', tarefa.id + ':' + tarefa.hora_inicio, tarefa.hora_inicio,
                    `${pessoa(tarefa.assumido_por)} iniciou uma tarefa`, tarefa.titulo, () => {
                        window.alternarTelas('operacao');
                        if (!window.filtroTurno?.revisar?.(tarefa.id)) el('secao-tarefas')?.scrollIntoView?.({block:'start'});
                    },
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
                const destino = linha.perfil_id === uid ? () => window.suiriCentral.abrirPonto() :
                    permissao('inspecao') ? ir('painel') : permissao('ponto') ? ir('admin') : ir('relatorios');
                const registrar = (tipo, instante, acao, detalhe, inicio) => {
                    if (instante) adicionar('ponto', tipo, linha.id + ':' + instante, instante, `${autor} ${acao}`, detalhe, destino,
                        false, linha.perfil_id, {referencia: inicio ? linha.id + ':' + inicio : String(linha.id)});
                };
                registrar('pontoEntrada', linha.horario_entrada, 'iniciou o expediente', 'Entrada registrada');
                registrar('pontoSaida', linha.horario_saida, 'finalizou o expediente', 'Saída registrada');
                const descansos = Array.isArray(linha.suiri_descansos) ? linha.suiri_descansos : [];
                for (const [indice, descanso] of descansos.entries()) {
                    registrar('pontoPausa', descanso.inicio, 'pausou o expediente', 'Pausa do expediente', descanso.inicio);
                    const encerradaAutomaticamente = linha.horario_saida
                        ? Date.parse(descanso.fim) >= Date.parse(linha.horario_saida)
                        : indice === descansos.length - 1 && linha.status_turno !== 'presente';
                    if (!encerradaAutomaticamente) {
                        registrar('pontoRetorno', descanso.fim, 'retornou da pausa', 'Pausa do expediente', descanso.inicio);
                    }
                }
            }
        });
        fonte('compras', () => recentes(tabela('itens_comprados', 'id,perfil_id,descricao_item,data_compra,valor_final'), 'data_compra', desde.slice(0, 10)), itens => {
            for (const item of itens || []) adicionar('compras', 'consumo', item.id, item.data_compra,
                'Consumo registrado', detalhes(item.descricao_item, pessoa(item.perfil_id), moeda(item.valor_final)),
                item.perfil_id === uid ? abrirConsumo : permissao('relatorios') ? ir('relatorios') : ir('admin'), false, item.perfil_id);
        });
        fonte('pedidos', () => recentes(tabela('pedidos_compra', 'id,mensagem,status,criado_em,criado_por,data_comprado'), 'criado_em'), pedidos => {
            for (const pedido of pedidos || []) {
                if (pedido.criado_por !== uid && !permissao('compras')) continue;
                adicionar('pedidos', 'pedido', pedido.id + ':' + (pedido.status || 'pendente'), pedido.data_comprado || pedido.criado_em,
                    pedido.status === 'comprado' ? 'Reposição comprada' : 'Pedido de reposição', pedido.mensagem,
                    permissao('compras') ? ir('gestao','suiri-bloco-compras') : ir('central','secao-compras'), false, pedido.criado_por,
                    {prioridade: permissao('compras') && (!pedido.status || pedido.status === 'pendente') ? 1 : 0});
            }
        });
        for (const gestao of gestaoConsumo ? [false, true] : [false]) {
            const grupo = gestao ? 'revisaoGestao' : 'revisaoPessoal';
            fonte(grupo, () => cliente.rpc('suiri_listar_consumos', { p_gestao: gestao, p_limite: 30, p_pular: 0 }), dados => {
                for (const item of dados?.itens || []) {
                    if (gestao !== (item.status === 'pendente')) continue;
                    const titulo = gestao ? 'Consumo para aprovação'
                        : item.status === 'aprovado' ? 'Consumo aprovado' : 'Consumo recusado';
                    const quantidade = item.quantidade_aprovada ?? item.quantidade_informada;
                    const valor = moeda(item.valor_aprovado ?? item.valor_informado);
                    const resumo = detalhes(gestao && item.colaborador, item.nome_item,
                        quantidade && valor ? quantidade + ' × ' + valor : valor);
                    adicionar(grupo, 'revisao', grupo + ':' + item.id + ':' + item.status, item.criado_em,
                        titulo, resumo, gestao ? () => el('btn-consumo-pendencias').click() : abrirConsumo, false, null,
                        {prioridade: gestao ? 1 : 0, referencia: item.id + ':' + item.status, acao: gestao ? 'Revisar consumo' : 'Ver decisão'});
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
                        dadosConta(linha), venceHoje ? () => window.suiriCentral.abrirContas() : ir('gestao', 'suiri-bloco-pagar'),
                        false, null, {prazo: data, prioridade: venceHoje ? 2 : 0});
                }
            });
            const ontem = window.suiriCalendario?.somar(hoje,-1) ?? diaBrasil.format(agora - 86400000);
            fonte('atrasos', () => pendentes().lte('data_vencimento', ontem).order('data_vencimento', { ascending: false }).limit(100), linhas => {
                for (const linha of linhas || []) adicionar('atrasos', 'atraso', linha.id + ':' + linha.data_vencimento,
                    hoje, 'Conta atrasada', dadosConta(linha), () => window.suiriCentral.abrirContas(), false, null,
                    {prazo: linha.data_vencimento, prioridade: 2});
            });
            fonte('pagamentos', () => recentes(contas().eq('status', 'pago'), 'data_pagamento', desde.slice(0, 10)), linhas => {
                for (const linha of linhas || []) adicionar('pagamentos', 'pagamento', linha.id + ':' + (linha.data_pagamento || 'pago'),
                    linha.data_pagamento, 'Conta paga', detalhes(linha.fornecedor_descricao, moeda(linha.valor)), ir('gestao', 'suiri-bloco-pagar'));
            });
        }

        const resultados = await Promise.allSettled(fontes.map(fonte => fonte.promessa));
        if (versao !== geracao || document.hidden || acesso !== escopo()) return;
        for (const id of avisosLidosNoMural) {
            if (!estado.muralLidos.has(id)) estado.lidos.add(id);
            estado.muralLidos.add(id);
        }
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
            .sort((a, b) => (Date.parse(b.data) || 0) - (Date.parse(a.data) || 0));
        salvarEstado();
        renderizar();
        if (!novas.length) return;
        if (window.suiriAndroid?.notificarDetalhes) {
            const mensagens = novas.filter(item => preferencia(item.tipo).bandeja).map(paraAndroid);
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
        clearTimeout(repeticaoPush);
        falhasPush=0;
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
        dadosIntel.clear();
        limparFiltros();
        fontesComErro.clear();
        estado = null;
        eventos = [];
        avisosDaJanela = null;
        erroConsulta = false;
        if (dialogoPreferencias.open) dialogoPreferencias.close();
        if (dialogo.open) dialogo.close();
        el('alertas-preferencias').replaceChildren();
        el('alertas-permissao').textContent = '';
        renderizar();
    };

    window.iniciarNotificacoesSuiri = () => {
        if (!usuarioAtual || !perfilAtual || !empresaAtualId) return;
        const chave = `suiri-alertas:${empresaAtualId}:${usuarioAtual.id}`;
        if (identidade === chave) return sincronizar();
        window.pararNotificacoesSuiri(false);
        identidade = chave;
        window.suiriAndroid?.iniciarAvisos?.(chave);
        estado = lerEstado();
        preferencias();
        const ajustesAndroid = el('ativar-alertas-android');
        ajustesAndroid.classList.toggle('oculto', !window.suiriAndroid?.permitirNotificacoes);
        if (window.suiriAndroid?.abrirPermissoes) ajustesAndroid.textContent = 'Permissões do Android';
        atualizarPush();
        timer = setInterval(() => {
            if (document.hidden || !navigator.onLine) return;
            atualizarPush();
            sincronizar();
        }, 300000);
        return sincronizar();
    };

    function garantirSessaoAlertas() {
        if (!usuarioAtual || !perfilAtual || !empresaAtualId || tela.classList.contains('oculto')) return false;
        if (!estado || identidade !== `suiri-alertas:${empresaAtualId}:${usuarioAtual.id}`) {
            window.iniciarNotificacoesSuiri();
        }
        return !!estado;
    }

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
        for (const item of filtrar(alertasVisiveis())) estado.lidos.add(item.id);
        salvarEstado();
        if (!avisosDaJanela && filtro === 'todas' && !normalizar(el('termo-alertas').value)) window.suiriAndroid?.limparNotificacoes?.().catch(() => {});
        renderizar();
    };
    dialogo.addEventListener('close', () => {
        if (dialogo.open) return;
        avisosDaJanela = null;
        limparFiltros();
        renderizar();
        if (identidade && !document.querySelector('dialog[open]')) foco?.focus();
    });
    window.addEventListener('offline', renderizar);
    window.atualizarNotificacoesSuiri = sincronizar;
    window.suiriPushAtivo = tipo => pushAtivo.has(tipo);
    window.suiriAlertaAtivo = tipo => !!(estado && preferencia(tipo).ativa);
    document.addEventListener('visibilitychange', sincronizar);
    window.addEventListener('online', sincronizar);
    window.addEventListener('online', atualizarPush);
    window.addEventListener('suiri-push-token', atualizarPush);
    document.addEventListener('visibilitychange',()=>{
        if(!document.hidden && identidade){if(!pushAtivo.size) atualizarPush();}
    });
    window.addEventListener('suiri-android-permissoes', atualizarPush);
})();
