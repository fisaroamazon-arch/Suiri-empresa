(() => {
    const el = nome => document.getElementById('suiri-pagamento-' + nome);
    const dialogo = document.getElementById('suiri-fechar-pagamento');
    const form = el('form');
    const inicio = el('inicio');
    const fim = el('fim');
    const painel = el('previa');
    const status = el('status');
    const confirmar = el('confirmar');
    const consultar = el('consultar');
    const lancar = el('lancar');
    const moedaPadrao=new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'});
    const moeda={format:v=>window.suiriGlobal?.moeda(v) ?? moedaPadrao.format(v)};
    const dataBR = data => data.split('-').reverse().join('/');
    let sessao;
    let previa;

    function ativa(s) {
        return s && s === sessao && dialogo.open && usuarioAtual?.id === s.usuario
            && empresaAtualId === s.empresa && window.podeSuiri('financeiro');
    }

    function limparPrevia() {
        previa = null;
        painel.hidden = true;
        lancar.checked = false;
        el('detalhes').open = false;
    }

    function renderizar(resumo) {
        const totais = [
            [resumo.diarias == null ? 'Salário-base mensal' : 'Diárias aprovadas (' + resumo.diarias + ')',resumo.bruto],
            ['Vales',resumo.total_vales],
            ['Consumo',resumo.total_consumo],
            [resumo.fechado ? 'Líquido fechado' : 'Líquido a pagar',resumo.liquido]
        ];
        el('totais').replaceChildren(...totais.flatMap(([titulo,valor]) => {
            const dt = document.createElement('dt');
            const dd = document.createElement('dd');
            dt.textContent = titulo;
            dd.textContent = moeda.format(valor);
            return [dt,dd];
        }));
        const itens = [
            ...resumo.vales.map(item => ({...item,tipo:'Vale'})),
            ...resumo.consumos.map(item => ({...item,tipo:'Consumo'}))
        ].sort((a,b) => a.data.localeCompare(b.data));
        el('itens').replaceChildren(...itens.map(item => {
            const li = document.createElement('li');
            li.textContent = dataBR(item.data) + ' · ' + item.tipo + ' · ' + item.nome + ' · ' + moeda.format(item.valor);
            return li;
        }));
        const podeConfirmar = !resumo.fechado && Number(resumo.bruto) > 0 && Number(resumo.liquido) >= 0;
        lancar.checked = false;
        el('opcao').hidden = !podeConfirmar || Number(resumo.liquido) === 0 || !window.podeSuiri('contas');
        el('detalhes').hidden = itens.length === 0;
        confirmar.hidden = !podeConfirmar;
        painel.hidden = false;
        previa = podeConfirmar ? resumo : null;
        status.textContent = resumo.fechado
            ? (resumo.conta_lancada ? 'Pagamento fechado com saída no Financeiro.' : 'Pagamento fechado sem saída no Financeiro.')
            : !podeConfirmar ? 'Confira o salário ou as diárias e os descontos antes de fechar.' : '';
    }

    async function consultarPagamento(fechar = false) {
        const s = sessao;
        if (!ativa(s) || s.ocupado || (fechar && !previa) || !form.reportValidity()) return;
        if (inicio.value > fim.value) {
            status.textContent = 'A data inicial deve vir antes da data final.';
            return;
        }
        if (!navigator.onLine) {
            status.textContent = 'Conecte-se à internet para consultar ou fechar o pagamento.';
            return;
        }
        const incluirConta = fechar && !el('opcao').hidden && lancar.checked;
        const assinatura = fechar ? previa.previa : null;
        if (!fechar) limparPrevia();
        s.ocupado = true;
        inicio.disabled = fim.disabled = lancar.disabled = consultar.disabled = confirmar.disabled = true;
        status.textContent = fechar ? 'Registrando o fechamento…' : 'Buscando os vales e consumos do período…';
        try {
            const {data,error} = await cliente.rpc('suiri_fechar_pagamento_v1', {
                p_perfil:s.perfil, p_inicio:inicio.value, p_fim:fim.value,
                p_previa:assinatura, p_lancar_conta:incluirConta
            });
            if (!ativa(s)) return;
            if (error || !data) {
                if (error?.code === '40001' || error?.code === '23P01') limparPrevia();
                throw new Error(error?.code === 'PGRST202'
                    ? 'O fechamento por período ainda precisa ser habilitado no servidor.'
                    : error?.message || 'O servidor não confirmou o pagamento.');
            }
            renderizar(data);
            if (fechar && data.fechado) {
                window.renderizarPainelPerfilCompleto?.();
                if (document.getElementById('select-inspecionar-colab')?.value === s.perfil) {
                    window.inspecionarColaborador(s.perfil);
                }
                if (data.conta_lancada) window.carregarContasPagar?.();
            }
        } catch (error) {
            if (ativa(s)) status.textContent = error.message || 'Não foi possível consultar ou fechar o pagamento.';
        } finally {
            s.ocupado = false;
            if (s === sessao) inicio.disabled = fim.disabled = lancar.disabled = consultar.disabled = confirmar.disabled = false;
        }
    }

    window.quitarValesColaborador = perfil => {
        if (!window.podeSuiri('financeiro') || !usuarioAtual || !empresaAtualId || !perfil || dialogo.open) return;
        sessao = {usuario:usuarioAtual.id,empresa:empresaAtualId,perfil};
        const [ano,mes] = window.dataLocal().split('-');
        inicio.value = ano + '-' + mes + '-01';
        fim.value = ano + '-' + mes + '-' + new Date(Date.UTC(Number(ano),Number(mes),0)).getUTCDate();
        inicio.disabled = fim.disabled = lancar.disabled = consultar.disabled = confirmar.disabled = false;
        el('pessoa').textContent = window.obterNomeColaborador(perfil,'Colaborador');
        limparPrevia();
        status.textContent = '';
        dialogo.showModal();
    };

    form.addEventListener('submit', e => {
        e.preventDefault();
        void consultarPagamento();
    });
    form.addEventListener('input', () => {
        limparPrevia();
        status.textContent = '';
    });
    confirmar.addEventListener('click', () => void consultarPagamento(true));
    el('fechar').addEventListener('click', () => dialogo.close());
    dialogo.addEventListener('close', () => {
        if (!dialogo.open) {
            sessao = null;
            limparPrevia();
        }
    });
    window.suiriFecharJanelaPagamento = () => {
        if (dialogo.open) dialogo.close();
    };
})();
