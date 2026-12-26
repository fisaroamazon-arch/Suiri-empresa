(() => {
    'use strict';

    const tabelas = ['tarefas', 'livro_ponto', 'avisos', 'itens_comprados', 'pedidos_compra', 'contas_pagar', 'vales', 'fechamento_caixa'];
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
        agendar(contexto, 'tarefas', 'historico', 'ponto', 'mural', 'painel', 'acessos', 'pedidos', 'contas', 'financeiro', 'caixa', 'consumo');
        // A conferência periódica de notificações já é feita pelo módulo de avisos.
        if (comAlertas) agendar(contexto, 'alerta:mural', 'alerta:novasTarefas', 'alerta:inicio', 'alerta:fim', 'alerta:ponto');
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
        // Atualizar o conteúdo aberto, além da bandeja. Nunca substituir um formulário em edição.
        const gestao=suiriTelaAtual==='gestao';
        const editando=document.activeElement?.matches?.('input, textarea, select, [contenteditable=true]');
        const atualizar=(area,fn)=>{
            if (!areas.has(area)) return;
            if(editando) contexto.adiadas.add(area);
            else consultar(area,fn);
        };
        if (suiriTelaAtual==='perfil') atualizar('financeiro',()=>window.renderizarPainelPerfilCompleto?.());
        if (gestao && window.podeSuiri?.('contas')) atualizar('contas',()=>window.carregarContasPagar?.());
        if (gestao && window.podeSuiri?.('fechar_caixa')) atualizar('caixa',()=>window.carregarFechamentoCaixaAtual?.());
        if (gestao && window.podeSuiri?.('compras')) atualizar('pedidos',()=>window.carregarItensComprasModal?.());
        if (suiriTelaAtual==='central'){
            atualizar('consumo',()=>window.atualizarConsumoSuiri?.());
            atualizar('pedidos',()=>window.carregarPedidosCompra?.());
        }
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

        if (tabela === 'itens_comprados') return agendar(contexto, 'financeiro', 'consumo', 'alerta:compras', 'alerta:revisaoGestao', 'alerta:revisaoPessoal');
        if (tabela === 'pedidos_compra') return agendar(contexto, 'pedidos', 'alerta:pedidos');
        if (tabela === 'contas_pagar') return agendar(contexto, 'contas', 'alerta:vencimentos', 'alerta:atrasos', 'alerta:pagamentos');
        if (tabela==='vales') return agendar(contexto,'financeiro');
        if (tabela==='fechamento_caixa') return agendar(contexto,'caixa');
        const nova = evento.new;
        const anterior = cacheTarefas.find(tarefa => String(tarefa.id) === String(nova.id));
        agendar(contexto, 'tarefas', 'painel');
        if (nova.status === 'pendente' || anterior?.status === 'pendente' || evento.eventType === 'INSERT') {
            agendar(contexto, 'alerta:novasTarefas');
        }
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
            if (conectado && !estavaConectado) conferirOperacao(contexto);
            if (!conectado && estavaConectado) conferirOperacao(contexto,false);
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
        if (sessao && ativa(sessao) && sessao.cliente===cliente) return;
        parar();
        const contexto = {
            cliente, empresa: String(empresaAtualId), usuario: usuarioAtual.id,
            canais: new Map(), pendentes: new Set(), adiadas:new Set(), timer: null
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
    window.addEventListener('pageshow',retomou);
    window.addEventListener('suiri-android-permissoes',retomou);
    document.addEventListener('focusout',()=>{
        const alvo=sessao;
        if(!alvo?.adiadas.size || !ativa(alvo))return;
        agendar(alvo,...alvo.adiadas);
        alvo.adiadas.clear();
    });
    window.suiriRealtime = {iniciar, parar};
})();
