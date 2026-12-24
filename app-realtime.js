(() => {
    'use strict';

    const tabelas = ['tarefas', 'livro_ponto', 'avisos', 'itens_comprados', 'pedidos_compra', 'contas_pagar'];
    const intervalo = 15000;
    const atraso = 200;
    let sessao;
    let encerrandoCanais;

    function ativa(contexto) {
        return sessao === contexto && usuarioAtual?.id === contexto.usuario
            && String(empresaAtualId) === contexto.empresa;
    }

    function visivel(contexto) {
        return ativa(contexto) && !document.hidden && navigator.onLine;
    }

    function agendar(contexto, ...areas) {
        if (!ativa(contexto)) return;
        areas.forEach(area => contexto.pendentes.add(area));
        if (!visivel(contexto) || contexto.consulta || contexto.timer != null || !contexto.pendentes.size) return;
        contexto.timer = setTimeout(() => {
            contexto.timer = null;
            void sincronizar(contexto);
        }, atraso);
    }

    function conferirOperacao(contexto, comAlertas = true) {
        agendar(contexto, 'tarefas', 'historico', 'ponto', 'mural', 'painel', 'acessos');
        // A conferência periódica de notificações já é feita pelo módulo de avisos.
        if (comAlertas) agendar(contexto, 'alerta:mural', 'alerta:inicio', 'alerta:fim', 'alerta:ponto');
    }

    async function sincronizar(contexto) {
        if (!visivel(contexto) || contexto.consulta || !contexto.pendentes.size) return;
        const areas = new Set(contexto.pendentes);
        contexto.pendentes.clear();
        contexto.consulta = true;
        const chamadas = [];
        const consultar = (area, fn) => {
            if (areas.has(area)) chamadas.push(Promise.resolve().then(() => visivel(contexto) && fn()));
        };
        consultar('tarefas', () => window.carregarTarefas?.({
            atualizarPainel: false, atualizarHistorico: areas.has('historico')
        }));
        consultar('ponto', () => window.carregarStatusPonto?.());
        consultar('mural', () => window.carregarAvisos?.());
        const alertas = [...areas].filter(area => area.startsWith('alerta:')).map(area => area.slice(7));
        if (alertas.length) chamadas.push(Promise.resolve().then(() =>
            visivel(contexto) && window.atualizarNotificacoesSuiri?.(alertas)));

        try {
            if (areas.has('acessos') && visivel(contexto)) await window.suiriConferirAcessos?.();
            await Promise.allSettled(chamadas);
            if (areas.has('painel') && visivel(contexto) && suiriTelaAtual === 'painel') {
                await window.carregarPainelAoVivo?.();
            }
        } catch (erro) {
            console.warn('A atualização do painel será repetida.', erro.message);
        } finally {
            contexto.consulta = false;
            agendar(contexto);
        }
    }

    function alteracao(contexto, tabela, evento) {
        if (!ativa(contexto) || String(evento.new?.empresa_id) !== contexto.empresa) return;
        if (tabela === 'avisos') {
            agendar(contexto, 'mural', 'alerta:mural');
            return;
        }
        if (tabela === 'livro_ponto') {
            agendar(contexto, 'painel', 'alerta:ponto');
            if (evento.new.perfil_id === contexto.usuario) agendar(contexto, 'ponto');
            return;
        }

        if (tabela === 'itens_comprados') return agendar(contexto, 'alerta:compras', 'alerta:revisaoGestao', 'alerta:revisaoPessoal');
        if (tabela === 'pedidos_compra') return agendar(contexto, 'alerta:pedidos');
        if (tabela === 'contas_pagar') return agendar(contexto, 'alerta:vencimentos', 'alerta:atrasos', 'alerta:pagamentos');
        const nova = evento.new;
        const anterior = cacheTarefas.find(tarefa => String(tarefa.id) === String(nova.id));
        agendar(contexto, 'tarefas', 'painel');
        if (!anterior || nova.hora_fim !== anterior.hora_fim || nova.status !== anterior.status) {
            if (nova.status === 'concluida' || anterior?.status === 'concluida') {
                agendar(contexto, 'historico', 'alerta:fim');
            }
            if (nova.status === 'aguardando_aprovacao' || anterior?.status === 'aguardando_aprovacao') {
                agendar(contexto, 'mural', 'alerta:mural');
            }
        }
        if (!anterior || ['hora_inicio', 'titulo', 'assumido_por', 'destinado_a', 'setor_destinado']
            .some(campo => nova[campo] !== anterior[campo])
            || JSON.stringify(nova.ajudantes) !== JSON.stringify(anterior.ajudantes)) {
            agendar(contexto, 'alerta:inicio');
        }
    }

    function acompanharCanal(contexto, canal) {
        contexto.canais.set(canal, false);
        canal.subscribe(status => {
            if (!ativa(contexto)) return;
            const conectado = status === 'SUBSCRIBED';
            const estavaConectado = contexto.canais.get(canal);
            contexto.canais.set(canal, conectado);
            if (!estavaConectado && conectado) conferirOperacao(contexto);
        });
    }

    function parar() {
        const anterior = sessao;
        sessao = null;
        if (!anterior) return;
        clearTimeout(anterior.timer);
        clearInterval(anterior.verificacao);
        const remocoes = [...anterior.canais.keys()].map(canal => anterior.cliente.removeChannel(canal));
        const fechamento = Promise.allSettled([encerrandoCanais, ...remocoes]);
        encerrandoCanais = fechamento;
        void fechamento.then(() => {
            if (encerrandoCanais === fechamento) encerrandoCanais = null;
        });
    }

    function iniciar() {
        if (!usuarioAtual?.id || !empresaAtualId || !cliente) return;
        if (sessao && ativa(sessao)) return;
        parar();
        const contexto = {
            cliente, empresa: String(empresaAtualId), usuario: usuarioAtual.id,
            canais: new Map(), pendentes: new Set(), timer: null
        };
        sessao = contexto;
        const conectar = () => {
            if (!ativa(contexto) || typeof contexto.cliente.channel !== 'function') return;
            const dados = contexto.cliente.channel('suiri-atividade-' + contexto.empresa + ':' + contexto.usuario);
            for (const tabela of tabelas) {
                for (const event of ['INSERT', 'UPDATE']) {
                    dados.on('postgres_changes', {
                        event, schema: 'public', table: tabela, filter: 'empresa_id=eq.' + contexto.empresa
                    }, evento => alteracao(contexto, tabela, evento));
                }
            }
            acompanharCanal(contexto, dados);
            const remocoes = contexto.cliente.channel('suiri-remocoes:' + contexto.empresa, {config: {private: true}});
            remocoes.on('broadcast', {event: 'remocao'}, () => conferirOperacao(contexto));
            acompanharCanal(contexto, remocoes);
        };
        if (encerrandoCanais) void encerrandoCanais.then(conectar);
        else conectar();

        let verificacoes = 0;
        contexto.verificacao = setInterval(() => {
            if (!visivel(contexto)) return;
            verificacoes++;
            const canaisAtivos = contexto.canais.size === 2 && [...contexto.canais.values()].every(Boolean);
            if (!canaisAtivos || verificacoes % 4 === 0) conferirOperacao(contexto, false);
        }, intervalo);
    }

    function retomou() {
        if (sessao && visivel(sessao)) conferirOperacao(sessao);
    }

    document.addEventListener('visibilitychange', retomou);
    window.addEventListener('online', retomou);
    window.suiriRealtime = {iniciar, parar};
})();
