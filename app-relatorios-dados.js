(() => {
    'use strict';

    const diaMs = 86400000;
    const moedaPadrao=new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'});
    const moeda={format:v=>window.suiriGlobal?.moeda(v) ?? moedaPadrao.format(v)};
    const inteiro = new Intl.NumberFormat('pt-BR', {maximumFractionDigits:1});
    const hora = new Intl.DateTimeFormat('pt-BR', {hour:'2-digit', minute:'2-digit'});
    const rotulos = {
        ambos:'Visão geral da empresa', produtividade:'Produtividade de tarefas', frequencia:'Frequência e ponto',
        financeiro:'Vales, consumo e acerto', consumo:'Consumo', fechamento_caixa:'Fechamento de caixa', pedidos:'Pedidos de reposição',
        contas:'Contas a pagar', vendas:'Vendas e recebimentos'
    };
    const tipos = Object.keys(rotulos).filter(tipo => tipo !== 'ambos' && tipo !== 'consumo');
    const escopoGlobal = tipo => tipo === 'contas' || tipo === 'vendas';
    const podeVer = tipo => tipo === 'contas'
        ? window.podeSuiri('contas')
        : tipo !== 'vendas' || window.podeSuiri('gestao');

    const dia = iso => Date.parse(iso + 'T00:00:00Z') / diaMs;
    const isoDia = inteiroDia => new Date(inteiroDia * diaMs).toISOString().slice(0,10);
    const mes = iso => Number(iso.slice(0,4)) * 12 + Number(iso.slice(5,7)) - 1;
    const isoMes = indice => new Date(Date.UTC(Math.floor(indice / 12), indice % 12, 1)).toISOString().slice(0,10);
    const data = valor => !valor ? '—' : window.suiriGlobal?.data(valor.slice(0,10)) ?? valor.slice(0,10).split('-').reverse().join('/');
    const dataCurta = valor => valor.slice(8,10) + '/' + valor.slice(5,7);
    const dataHora = valor => Number.isFinite(Date.parse(valor))
        ? window.suiriGlobal?.instante(valor) ?? (data(window.dataInstanteLocal(valor)) + ' ' + hora.format(new Date(valor))) : '—';
    const horario = valor => Number.isFinite(Date.parse(valor)) ? window.suiriGlobal?.instante(valor,true) ?? hora.format(new Date(valor)) : '—';
    const instanteDoDia = iso => (window.suiriCalendario?.limite(iso) ?? new Date(iso + 'T00:00:00')).toISOString();
    const instanteSeguinte = iso => instanteDoDia(isoDia(dia(iso) + 1));
    const noPeriodo = (valor, f) => !!valor && valor >= f.inicio && valor <= f.fim;

    function periodoAnterior({inicio,fim}) {
        const começo = dia(inicio);
        return {inicio:isoDia(2 * começo - dia(fim) - 1), fim:isoDia(começo - 1)};
    }

    function formato(valor, tipo) {
        if (valor == null || valor === '') return '—';
        if (tipo === 'brl') return moeda.format(valor);
        if (tipo === 'min') return window.formatarTempoDuracao(Math.round(valor)) || '0 min';
        if (tipo === 'data') return data(valor);
        if (tipo === 'percentual') return inteiro.format(valor) + '%';
        return typeof valor === 'number' ? inteiro.format(valor) : String(valor);
    }

    const numero = valor => Number.isFinite(Number(valor)) ? Number(valor) : 0;
    const dinheiro = valor => Math.round(numero(valor) * 100) / 100;
    const somar = (linhas, extrair) => linhas.reduce((total, linha) => total + extrair(linha), 0);
    const somarBRL = (linhas, extrair) => somar(linhas, linha => Math.round(numero(extrair(linha)) * 100)) / 100;
    const nome = (id, alternativa = 'Equipe') => window.obterNomeColaborador(id, alternativa);
    const metrica = (rotulo, valor, tipo, comparar = true) => ({rotulo, valor, tipo, comparar});
    const tabela = (titulo, colunas, linhas) => ({titulo,colunas,linhas});
    const grafico = (titulo, series, grupos, tipo, nota = '') => ({titulo,series,grupos,tipo,nota});
    const ehComprado = p => (p.status || (p.lido ? 'comprado' : 'pendente')) === 'comprado';

    function faixas(f) {
        const inicio = dia(f.inicio);
        const fim = dia(f.fim);
        const dias = fim - inicio + 1;
        if (dias <= 84) {
            const passo = dias <= 14 ? 1 : 7;
            return {
                chave: iso => Math.floor((dia(iso) - inicio) / passo),
                rotulos: Array.from({length:Math.ceil(dias / passo)}, (_, i) => {
                    const primeiro = inicio + i * passo;
                    const ultimo = Math.min(fim, primeiro + passo - 1);
                    return primeiro === ultimo ? dataCurta(isoDia(primeiro))
                        : dataCurta(isoDia(primeiro)) + ' a ' + dataCurta(isoDia(ultimo));
                }),
                nota: passo === 1 ? 'Agrupamento diário' : 'Intervalos de 7 dias a partir da data inicial'
            };
        }
        const primeiro = mes(f.inicio);
        const ultimo = mes(f.fim);
        const passo = Math.ceil((ultimo - primeiro + 1) / 12);
        const abreviar = i => isoMes(i).slice(5,7) + '/' + isoMes(i).slice(0,4);
        return {
            chave: iso => Math.floor((mes(iso) - primeiro) / passo),
            rotulos: Array.from({length:Math.ceil((ultimo - primeiro + 1) / passo)}, (_, i) => {
                const começo = primeiro + i * passo;
                const fimFaixa = Math.min(ultimo, começo + passo - 1);
                return começo === fimFaixa ? abreviar(começo) : abreviar(começo) + ' a ' + abreviar(fimFaixa);
            }),
            nota: passo === 1 ? 'Agrupamento mensal' : 'Intervalos de ' + passo + ' meses'
        };
    }

    function tendencia(f, titulo, tipo, entradas) {
        const {chave,rotulos,nota} = faixas(f);
        const grupos = rotulos.map(rotulo => ({rotulo, valores: entradas.map(() => 0)}));
        entradas.forEach((serie, i) => {
            for (const item of serie.linhas) {
                const diaItem = serie.data(item);
                if (noPeriodo(diaItem, f)) grupos[chave(diaItem)].valores[i] += serie.valor(item);
            }
        });
        return grafico(titulo, entradas.map(s => s.rotulo), grupos, tipo, nota);
    }

    function ranking(titulo, rotuloSerie, linhas, rotular, medir, tipo) {
        const somas = new Map();
        for (const linha of linhas) {
            const categoria = rotular(linha);
            const atual = somas.get(categoria.id) ?? {rotulo:categoria.rotulo, valores:[0]};
            atual.valores[0] += medir(linha);
            somas.set(categoria.id, atual);
        }
        const grupos = [...somas.values()].sort((a,b) => b.valores[0] - a.valores[0] || a.rotulo.localeCompare(b.rotulo,'pt-BR'));
        return grafico(titulo, [rotuloSerie], grupos.slice(0,8), tipo, grupos.length > 8 ? 'Os 8 maiores resultados' : '');
    }

    async function registros(consulta) {
        const {data, error} = await window.todosRegistrosSuiri(consulta);
        if (error) throw error;
        return data || [];
    }

    async function buscarIds(tabela,campos,ids,empresaIa) {
        const unicos = [...new Set(ids.filter(Boolean))];
        const lotes = [];
        for (let i=0; i<unicos.length; i+=100) {
            const base=cliente.from(tabela).select(campos);
            if(empresaIa)base.eq('empresa_id',empresaIa);
            lotes.push(registros(base.in('id',unicos.slice(i,i+100)).order('id')));
        }
        return (await Promise.all(lotes)).flat();
    }

    function consultaData(tabela, campos, coluna, inicio, fim, pessoa, colunaPessoa, empresaIa) {
        let consulta = cliente.from(tabela).select(campos).gte(coluna,inicio).lte(coluna,fim);
        if (empresaIa) consulta=consulta.eq('empresa_id',empresaIa);
        if (pessoa !== 'todos' && colunaPessoa) consulta = Array.isArray(pessoa)?consulta.in(colunaPessoa,pessoa):consulta.eq(colunaPessoa,pessoa);
        return consulta.order(coluna).order('id');
    }

    function consultaInstante(tabela, campos, coluna, f, colunaPessoa) {
        let consulta = cliente.from(tabela).select(campos).gte(coluna,instanteDoDia(f.inicio)).lt(coluna,instanteSeguinte(f.fim));
        if (f.empresaIa) consulta=consulta.eq('empresa_id',f.empresaIa);
        if (f.pessoa !== 'todos' && colunaPessoa) consulta = Array.isArray(f.pessoa)?consulta.in(colunaPessoa,f.pessoa):consulta.eq(colunaPessoa,f.pessoa);
        return consulta.order(coluna).order('id');
    }

    async function consultarPonto(f, comDescansos) {
        const campos = 'id,perfil_id,data_registro,horario_entrada,horario_saida,status_turno';
        const consulta = selecao => consultaData('livro_ponto',selecao,'data_registro',f.inicio,f.fim,f.pessoa,'perfil_id',f.empresaIa);
        if (!comDescansos) return registros(consulta(campos));
        try {
            return await registros(consulta(campos + ',suiri_descansos'));
        } catch (erro) {
            if (erro.code !== '42703' || !erro.message.includes('suiri_descansos')) throw erro;
            return registros(consulta(campos));
        }
    }

    function planejados(f) {
        if (f.tipo !== 'ambos') return podeVer(f.tipo) ? [f.tipo] : [];
        return tipos.filter(tipo => podeVer(tipo) && (!escopoGlobal(tipo) || (f.pessoa === 'todos' && f.setor === 'todos')));
    }

    async function pessoasDoSetor(setor) {
        if (setor === 'todos') return null;
        const q=cliente.from('perfis').select('id').eq('empresa_id',empresaAtualId);
        const pessoas = await registros((Array.isArray(setor)?q.in('setor',setor):q.eq('setor',setor)).order('id'));
        return new Set(pessoas.map(p=>p.id));
    }

    async function consultar(f, pessoasSetor, seisMeses = true) {
        const consultarTipo = planejados(f);
        const precisa = tipo => consultarTipo.includes(tipo);
        const {inicio,fim,pessoa,categoria} = f;
        const setorOk = id => !pessoasSetor || pessoasSetor.has(id);
        const pessoaOk = id => pessoa === 'todos' || (Array.isArray(pessoa)?pessoa.includes(id):id === pessoa);
        const inicioHistorico = isoMes(mes(fim) - 5);
        const inicioFinanceiro = seisMeses && inicioHistorico < inicio ? inicioHistorico : inicio;
        const tipoConsumo = precisa('financeiro') ? 'financeiro' : 'consumo';
        const lista = (tipo, tabela, campos, coluna, colunaPessoa, inicioDaConsulta = inicio) => precisa(tipo)
            ? registros(consultaData(tabela,campos,coluna,inicioDaConsulta,fim,pessoa,colunaPessoa,f.empresaIa))
            : [];

        const [ponto,tarefas,historico,vales,consumos,caixas,pedidosComprados,pedidosCriados,contas,vendas,recebimentos] = await Promise.all([
            precisa('frequencia') || (precisa('financeiro') && !f.somenteVales) ? consultarPonto(f,precisa('frequencia')) : [],
            precisa('produtividade') ? registros(consultaInstante('tarefas','id,titulo,assumido_por,ajudantes,hora_inicio,hora_fim,suiri_pausa_total_ms,suiri_pontos_inicio,suiri_pontos_fim', 'hora_fim',f).eq('status','concluida')) : [],
            precisa('produtividade') ? registros(consultaInstante('suiri_historico_tarefas','registro,concluida_em','concluida_em',f)) : [],
            lista('financeiro','vales','id,perfil_id,data_vale,valor,pago,observacao','data_vale','perfil_id',inicioFinanceiro),
            f.somenteVales ? [] : lista(tipoConsumo,'itens_comprados','id,perfil_id,data_compra,descricao_item,valor_unitario,porcentagem_desconto,valor_final',
                'data_compra','perfil_id',tipoConsumo === 'financeiro' ? inicioFinanceiro : inicio),
            lista('fechamento_caixa','fechamento_caixa','id,responsavel_id,data_fechamento,fundo_troco,valor_dinheiro,valor_pix,valor_debito,valor_credito,sangrias,total_entradas','data_fechamento','responsavel_id'),
            lista('pedidos','pedidos_compra','id,mensagem,categoria,criado_por,criado_em,status,lido,data_comprado','data_comprado','criado_por'),
            precisa('pedidos') ? registros(consultaInstante('pedidos_compra','id,mensagem,categoria,criado_por,criado_em,status,lido,data_comprado','criado_em',f,'criado_por')) : [],
            lista('contas','contas_pagar','id,fornecedor_descricao,categoria,status,data_vencimento,data_pagamento,valor','data_vencimento'),
            lista('vendas','suiri_vendas','id,contato_id,data_venda,vencimento,total_centavos,cancelada_em','data_venda'),
            lista('vendas','suiri_recebimentos','id,venda_id,data_recebimento,valor_centavos,forma,estornado_em','data_recebimento')
        ]);

        const vendasPorId = new Map(vendas.map(venda=>[venda.id,venda]));
        const vendasAnteriores = await buscarIds('suiri_vendas','id,contato_id',
            recebimentos.map(r=>r.venda_id).filter(id=>!vendasPorId.has(id)),f.empresaIa);
        for (const venda of vendasAnteriores) vendasPorId.set(venda.id,venda);
        const clientes = new Map((await buscarIds('suiri_contatos','id,nome',
            [...vendasPorId.values()].map(venda=>venda.contato_id),f.empresaIa)).map(c=>[c.id,c.nome]));
        const clienteDaVenda = venda => clientes.get(venda?.contato_id) || 'Cliente não identificado';

        const taskMap = new Map();
        for (const t of [...tarefas,...historico.map(h => h.registro && {...h.registro,hora_fim:h.registro.hora_fim || h.concluida_em})]) {
            if (!t?.id || !t.hora_fim) continue;
            const participantes = [t.assumido_por,...(Array.isArray(t.ajudantes) ? t.ajudantes : [])].filter(Boolean);
            const coincide = f.setor === 'todos' && f.pessoa === 'todos' || participantes.some(id => pessoaOk(id) && setorOk(id));
            if (coincide && noPeriodo(window.dataInstanteLocal(t.hora_fim),f)) taskMap.set(t.id + '|' + Date.parse(t.hora_fim),t);
        }
        const pedidos = new Map();
        for (const p of [...pedidosCriados,...pedidosComprados]) {
            const dataBase = p.data_comprado || window.dataInstanteLocal(p.criado_em);
            if (noPeriodo(dataBase,f) && setorOk(p.criado_por) && (categoria === 'todos' || (Array.isArray(categoria)?categoria.includes(p.categoria || 'Frutos do mar'):(p.categoria || 'Frutos do mar') === categoria))) {
                pedidos.set(p.id,{...p,dataBase});
            }
        }
        return {
            ponto:ponto.filter(p => setorOk(p.perfil_id)),
            tarefas:[...taskMap.values()].sort((a,b) => Date.parse(a.hora_fim) - Date.parse(b.hora_fim)),
            vales:vales.filter(v => setorOk(v.perfil_id)),
            consumos:consumos.filter(c => setorOk(c.perfil_id)),
            caixas:caixas.filter(c => setorOk(c.responsavel_id)),
            pedidos:[...pedidos.values()].sort((a,b) => a.dataBase.localeCompare(b.dataBase)),
            contas,pessoasSetor,
            vendas:vendas.map(v=>({...v,cliente:clienteDaVenda(v)})),
            recebimentos:recebimentos.map(r=>({...r,cliente:clienteDaVenda(vendasPorId.get(r.venda_id))}))
        };
    }

    function jornada(p, agora) {
        const entrada = Date.parse(p.horario_entrada);
        const saida = Date.parse(p.horario_saida);
        if (!Number.isFinite(entrada)) return {trabalho:null,descanso:null,status:'Sem entrada'};
        const fechado = Number.isFinite(saida) && saida >= entrada;
        const limite = fechado ? saida : agora;
        const pausas = (Array.isArray(p.suiri_descansos) ? p.suiri_descansos : [])
            .map(pausa => [Math.max(entrada,Date.parse(pausa.inicio)), Math.min(limite,pausa.fim ? Date.parse(pausa.fim) : limite)])
            .filter(([i,f]) => f > i).sort(([a],[b]) => a-b);
        let descanso = 0;
        let contabilizadoAte = entrada;
        for (const [inicio,fim] of pausas) {
            descanso += Math.max(0,fim - Math.max(inicio,contabilizadoAte));
            contabilizadoAte = Math.max(contabilizadoAte,fim);
        }
        return {
            trabalho:fechado ? Math.max(0,saida - entrada - descanso) / 60000 : null,
            descanso:descanso / 60000,
            status:fechado ? 'Encerrado' : (pausas.length && (p.suiri_descansos || []).some(d => !d.fim) ? 'Em descanso' : 'Aberto')
        };
    }

    function frequencia(f, {ponto}) {
        const linhas = ponto.map(p => ({...p,...jornada(p,f.agora)}));
        const completos = linhas.filter(p => p.trabalho != null);
        return {
            metricas:[metrica('Registros de ponto',linhas.length),metrica('Turnos encerrados',completos.length),
                metrica('Horas trabalhadas',Math.floor(somar(completos,p => p.trabalho)),'min'),
                metrica('Colaboradores com registro',new Set(linhas.map(p => p.perfil_id).filter(Boolean)).size)],
            graficos:[
                tendencia(f,'Horas registradas por período','min',[{rotulo:'Trabalho',linhas:completos,data:p=>p.data_registro,valor:p=>p.trabalho},
                    {rotulo:'Descanso',linhas:completos,data:p=>p.data_registro,valor:p=>p.descanso}]),
                ranking('Horas por colaborador','Horas trabalhadas',completos,p=>({id:p.perfil_id,rotulo:nome(p.perfil_id)}),p=>p.trabalho,'min')
            ],
            tabelas:[tabela('Livro de ponto',[['Data','data'],['Colaborador'],['Status'],['Entrada'],['Saída'],['Descanso','min'],['Horas trabalhadas','min']],
                linhas.map(p=>[p.data_registro,nome(p.perfil_id),p.status,horario(p.horario_entrada),horario(p.horario_saida),p.descanso == null ? null : Math.floor(p.descanso),p.trabalho == null ? null : Math.floor(p.trabalho)]))],
            nota:'Horas trabalhadas consideram turnos encerrados, com desconto dos descansos registrados. A frequência se baseia no livro de ponto.'
        };
    }

    function produtividade(f, {tarefas}) {
        const linhas = tarefas.map(t => {
            const min = window.tempoAtivoTarefa(t);
            return {...t, dia:window.dataInstanteLocal(t.hora_fim), tempo:min == null ? null : min / 60000};
        });
        const medidas = linhas.filter(t=>t.tempo != null);
        const total = somar(medidas,t=>t.tempo);
        return {
            metricas:[metrica('Tarefas concluídas',linhas.length),
                metrica('Tempo ativo total',medidas.length ? total : null,'min'),
                metrica('Tempo ativo médio',medidas.length ? total / medidas.length : null,'min'),
                metrica('Com tempo registrado',medidas.length)],
            graficos:[tendencia(f,'Conclusões por período','numero',[{rotulo:'Concluídas',linhas,data:t=>t.dia,valor:()=>1}]),
                ranking('Conclusões por responsável','Tarefas',linhas,t=>({id:t.assumido_por,rotulo:nome(t.assumido_por)}),()=>1,'numero')],
            tabelas:[tabela('Tarefas concluídas',[['Tarefa'],['Responsável'],['Ajudantes'],['Tempo ativo','min'],['Conclusão']],
                linhas.map(t=>[t.titulo,nome(t.assumido_por),(Array.isArray(t.ajudantes) ? t.ajudantes.map(id=>nome(id,'Colega')).join(', ') : '') || '—',t.tempo,dataHora(t.hora_fim)]))].map(t=>({...t,datas:linhas.map(l=>l.dia)})),
            nota:'O tempo ativo considera as pausas registradas. O ranking atribui cada tarefa ao responsável.'
        };
    }

    function resumirConsumo(registros) {
        const linhas = registros.map(c=>[
            c.data_compra, nome(c.perfil_id), c.descricao_item,
            c.valor_unitario == null ? null : dinheiro(c.valor_unitario),
            c.porcentagem_desconto == null ? null : numero(c.porcentagem_desconto),
            c.valor_final == null ? null : dinheiro(c.valor_final)
        ]);
        return {
            tabela:tabela('Compras e consumo',[
                ['Data','data'],['Colaborador'],['Item'],['Sem desconto','brl'],['Desconto','percentual'],['Com desconto','brl']
            ],linhas),
            totalSemDesconto:somarBRL(registros,c=>c.valor_unitario),
            totalComDesconto:somarBRL(registros,c=>c.valor_final),
            faltamPrecos:registros.some(c=>c.valor_unitario == null || c.valor_final == null)
        };
    }

    function consumo(f, {consumos}) {
        const resumo = resumirConsumo(consumos.filter(c=>noPeriodo(c.data_compra,f)));
        return {
            consumo:resumo,
            metricas:[metrica('Lançamentos de consumo',resumo.tabela.linhas.length),
                metrica('Total sem desconto',resumo.totalSemDesconto,'brl'),
                metrica('Total com desconto',resumo.totalComDesconto,'brl')],
            graficos:[],
            tabelas:[resumo.tabela],
            nota:resumo.faltamPrecos ? 'Os totais somam os valores disponíveis nos registros do período.' : ''
        };
    }

    function financeiro(f, {vales,consumos,ponto,pessoasSetor}, historico, perfilPessoal) {
        const valesPeriodo = vales.filter(v=>noPeriodo(v.data_vale,f));
        const consumoPeriodo = consumos.filter(c=>noPeriodo(c.data_compra,f));
        const resumoConsumo = resumirConsumo(consumoPeriodo);
        const pendentes = somarBRL(valesPeriodo.filter(v=>!v.pago),v=>v.valor);
        const quitados = somarBRL(valesPeriodo.filter(v=>v.pago),v=>v.valor);
        const consumo = resumoConsumo.totalComDesconto;
        const descontos = dinheiro(pendentes + consumo);
        const metricas = [metrica('Vales em aberto',pendentes,'brl'),metrica('Vales quitados',quitados,'brl'),
            metrica('Consumo registrado',consumo,'brl'),metrica('Descontos do acerto',descontos,'brl')];
        let acerto;
        const perfil = f.somenteVales ? null : perfilPessoal || (f.pessoa === 'todos' || Array.isArray(f.pessoa) || (pessoasSetor && !pessoasSetor.has(f.pessoa))
            ? null : mapaPerfis[f.pessoa]);
        if (perfil) {
            const diaria = perfil.tipo_contrato === 'freelance';
            const dias = new Set(ponto.filter(p => p.status_turno === 'diaria_aprovada'
                || (p.horario_saida && (!perfilPessoal || p.status_turno === 'presente')))
                .map(p => p.data_registro)).size;
            const bruto = diaria ? dinheiro(dias * numero(perfil.valor_diaria)) : dinheiro(perfil.salario_base);
            const liquido = Math.max(0,dinheiro(bruto - descontos));
            acerto = {bruto,pendentes,consumo,liquido,telefone:perfil.telefone_whatsapp};
            metricas.push(metrica(diaria ? 'Valor das diárias registradas' : 'Salário-base mensal',bruto,'brl',diaria),
                metrica('Líquido estimado',liquido,'brl',false));
        }
        const graficos = [tendencia(f,'Vales e consumo no período','brl',[
            {rotulo:'Vales',linhas:valesPeriodo,data:v=>v.data_vale,valor:v=>dinheiro(v.valor)},
            {rotulo:'Consumo',linhas:consumoPeriodo,data:c=>c.data_compra,valor:c=>dinheiro(c.valor_final)}
        ])];
        if (historico) {
            const primeiro = mes(f.fim) - 5;
            const grupos = Array.from({length:6},(_,i)=> {
                const mês = isoMes(primeiro + i).slice(0,7);
                return {rotulo:mês.slice(5) + '/' + mês.slice(0,4),valores:[
                    somarBRL(vales.filter(v=>v.data_vale?.startsWith(mês)),v=>v.valor),
                    somarBRL(consumos.filter(c=>c.data_compra?.startsWith(mês)),c=>c.valor_final)
                ]};
            });
            graficos.push(grafico('Histórico de 6 meses',['Vales','Consumo'],grupos,'brl','Termina no dia '+data(f.fim)+'.' + (perfilPessoal ? '' : ' Mantém os filtros de colaborador e setor.')));
        }
        const nota = perfilPessoal
            ? 'O relatório inclui os lançamentos do mês e a situação atual de cada vale. O líquido é uma estimativa com os dados atuais do seu contrato e os descontos do período.'
            : 'Inclui os valores registrados de consumo e de vales. O acerto individual é uma estimativa com base no cadastro e nos descontos do período.';
        return {metricas,graficos,acerto,consumo:resumoConsumo,valesPeriodo,consumoPeriodo,nota,
            tabelas:[
                tabela('Vales',[['Data','data'],['Colaborador'],['Observação'],['Situação'],['Valor','brl']],
                    valesPeriodo.map(v=>[v.data_vale,nome(v.perfil_id),v.observacao,v.pago?'Quitado':'Em aberto',dinheiro(v.valor)])),
                resumoConsumo.tabela
            ]};
    }

    function caixa(f, {caixas}) {
        const brl = campo=>somarBRL(caixas,c=>c[campo]);
        const bruto = brl('total_entradas');
        return {
            metricas:[metrica('Fechamentos',caixas.length),metrica('Total declarado',bruto,'brl'),
                metrica('Sangrias',brl('sangrias'),'brl'),metrica('Média por fechamento',caixas.length ? bruto / caixas.length : null,'brl')],
            graficos:[tendencia(f,'Total declarado por período','brl',[{rotulo:'Total declarado',linhas:caixas,data:c=>c.data_fechamento,valor:c=>dinheiro(c.total_entradas)}]),
                grafico('Formas de pagamento',['Valor'],[
                    {rotulo:'Dinheiro',valores:[brl('valor_dinheiro')]},{rotulo:'Pix',valores:[brl('valor_pix')]},
                    {rotulo:'Débito',valores:[brl('valor_debito')]},{rotulo:'Crédito',valores:[brl('valor_credito')]}],'brl')],
            tabelas:[tabela('Registros de fechamento',[['Data','data'],['Responsável'],['Fundo','brl'],['Dinheiro','brl'],['Pix','brl'],['Débito','brl'],['Crédito','brl'],['Sangrias','brl'],['Total declarado','brl']],
                caixas.map(c=>[c.data_fechamento,nome(c.responsavel_id),...['fundo_troco','valor_dinheiro','valor_pix','valor_debito','valor_credito','sangrias','total_entradas'].map(campo=>dinheiro(c[campo]))]))]
        };
    }

    function reposicao(f, {pedidos}) {
        const comprados = pedidos.filter(ehComprado);
        const categoria = p => {
            const id = p.categoria || 'Frutos do mar';
            return {id,rotulo:window.suiriCategorias?.nome(id) || id};
        };
        return {
            metricas:[metrica('Itens listados',pedidos.length),metrica('Comprados',comprados.length),
                metrica('Pendentes',pedidos.length-comprados.length),metrica('Taxa de atendimento',pedidos.length ? 100*comprados.length/pedidos.length : null,'percentual')],
            graficos:[tendencia(f,'Reposição por período','numero',[
                {rotulo:'Comprados',linhas:comprados,data:p=>p.dataBase,valor:()=>1},
                {rotulo:'Pendentes',linhas:pedidos.filter(p=>!ehComprado(p)),data:p=>p.dataBase,valor:()=>1}
            ]),ranking('Itens por categoria','Itens',pedidos,categoria,()=>1,'numero')],
            tabelas:[tabela('Pedidos de reposição',[['Item'],['Categoria'],['Solicitante'],['Solicitado em','data'],['Comprado em','data'],['Situação']],
                pedidos.map(p=>[p.mensagem,categoria(p).rotulo,nome(p.criado_por),window.dataInstanteLocal(p.criado_em),p.data_comprado,ehComprado(p)?'Comprado':'Pendente']))],
            nota:'Itens comprados entram pela data da compra. Os demais entram pela data da solicitação.'
        };
    }

    function contasPagar(f, {contas}) {
        const status = c => c.status === 'pago' ? 'Pago' : c.status === 'pendente' ? (c.data_vencimento < f.hoje ? 'Em atraso' : 'Em aberto') : (c.status || 'Sem situação');
        const estados = ['Pago','Em aberto','Em atraso'];
        const valorStatus = rotulo => somarBRL(contas.filter(c=>status(c)===rotulo),c=>c.valor);
        return {
            metricas:[metrica('Contas com vencimento no período',contas.length),...estados.map(rotulo=>metrica(rotulo,valorStatus(rotulo),'brl'))],
            graficos:[tendencia(f,'Valores por vencimento','brl',[{rotulo:'Valor das contas',linhas:contas,data:c=>c.data_vencimento,valor:c=>dinheiro(c.valor)}]),
                grafico('Distribuição por situação',['Valor'],estados.map(rotulo=>({rotulo,valores:[valorStatus(rotulo)]})),'brl')],
            tabelas:[tabela('Contas a pagar',[['Vencimento','data'],['Fornecedor ou descrição'],['Categoria'],['Situação'],['Pagamento','data'],['Valor','brl']],
                contas.map(c=>[c.data_vencimento,c.fornecedor_descricao,c.categoria,status(c),c.data_pagamento,dinheiro(c.valor)]))],
            nota:'O período considera a data de vencimento. A situação reflete o momento da consulta.'
        };
    }

    function comercial(f, {vendas,recebimentos}) {
        const ativas = vendas.filter(v=>!v.cancelada_em);
        const efetivos = recebimentos.filter(r=>!r.estornado_em);
        const total = somar(ativas,v=>numero(v.total_centavos))/100;
        const recebido = somar(efetivos,r=>numero(r.valor_centavos))/100;
        return {
            metricas:[metrica('Vendas válidas',ativas.length),metrica('Valor vendido',total,'brl'),
                metrica('Valor recebido',recebido,'brl'),metrica('Ticket médio',ativas.length ? total / ativas.length : null,'brl')],
            graficos:[tendencia(f,'Vendas e recebimentos por período','brl',[
                {rotulo:'Vendido',linhas:ativas,data:v=>v.data_venda,valor:v=>numero(v.total_centavos)/100},
                {rotulo:'Recebido',linhas:efetivos,data:r=>r.data_recebimento,valor:r=>numero(r.valor_centavos)/100}
            ]),ranking('Recebimentos por forma','Valor recebido',efetivos,r=>({id:r.forma,rotulo:r.forma || 'Sem forma registrada'}),r=>numero(r.valor_centavos)/100,'brl')],
            tabelas:[
                tabela('Vendas',[['Data da venda','data'],['Cliente'],['Venda'],['Vencimento','data'],['Situação'],['Total','brl']],
                    vendas.map(v=>[v.data_venda,v.cliente,v.id,v.vencimento,v.cancelada_em?'Cancelada':'Válida',numero(v.total_centavos)/100])),
                tabela('Recebimentos',[['Data do recebimento','data'],['Cliente'],['Venda'],['Forma'],['Situação'],['Valor','brl']],
                    recebimentos.map(r=>[r.data_recebimento,r.cliente,r.venda_id,r.forma,r.estornado_em?'Estornado':'Confirmado',numero(r.valor_centavos)/100]))
            ],
            nota:'Vendas e recebimentos seguem suas próprias datas. Os totais excluem cancelamentos e estornos.'
        };
    }

    const montar = {frequencia,produtividade,financeiro,consumo,fechamento_caixa:caixa,pedidos:reposicao,contas:contasPagar,vendas:comercial};

    function montarRelatorio(f,dados,anteriores) {
        return planejados(f).map(tipo=>{
            const atual = montar[tipo](f,dados,true);
            const previo = anteriores ? montar[tipo]({...f,...periodoAnterior(f)},anteriores,false) : null;
            for (const [indice,m] of atual.metricas.entries()) {
                if (m.comparar && m.valor != null) m.anterior = previo?.metricas[indice]?.valor;
            }
            return {tipo,titulo:rotulos[tipo],...atual};
        });
    }

    window.suiriRelatoriosDados = {rotulos,escopoGlobal,podeVer,pessoasDoSetor,consultar,montarRelatorio,jornada,financeiro,periodoAnterior,dia,isoDia,mes,isoMes,data,formato};
})();
