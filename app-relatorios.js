(() => {
    'use strict';

    const el = id => document.getElementById(id);
    const dados = window.suiriRelatoriosDados;
    const filtro = el('relatorios-filtros');
    const status = el('relatorios-status');
    const resultado = el('relatorio-pdf-container');
    const corpo = el('area-resultados-relatorio');
    const formato = el('relatorios-formato');
    const resumoWhatsApp = el('relatorios-resumo-whatsapp');
    const textoResumoWhatsApp = el('relatorios-resumo-texto');
    const statusResumoWhatsApp = el('relatorios-resumo-status');
    const botoesPeriodo = [...filtro.querySelectorAll('[data-relatorio-periodo]')];
    const porPagina = 25;
    let versao = 0;
    let relatorio;
    let exportando = false;
    const escopo = () => usuarioAtual?.id && empresaAtualId ? JSON.stringify([usuarioAtual.id,empresaAtualId]) : '';
    const podeAcessar = () => !!escopo() && window.podeSuiri('relatorios');

    function atualizarFiltros() {
        const seletor = el('tipo-relatorio');
        for (const tipo of ['contas','vendas']) seletor.querySelector('[value="' + tipo + '"]').hidden = !dados.podeVer(tipo);
        const tipo = seletor.value;
        const global = dados.escopoGlobal(tipo);
        el('campo-func-relatorio').hidden = global;
        el('campo-setor-relatorio').hidden = global;
        el('campo-categoria-relatorio').hidden = tipo !== 'pedidos';
    }

    function periodo(atalho) {
        const hoje = window.dataLocal();
        const dia = dados.dia(hoje);
        const mes = dados.mes(hoje);
        if (atalho === 'mes') return [dados.isoMes(mes),hoje];
        if (atalho === 'anterior') return [dados.isoMes(mes-1),dados.isoDia(dados.dia(dados.isoMes(mes))-1)];
        return [dados.isoDia(dia-Number(atalho)+1),hoje];
    }

    function destacarPeriodo() {
        for (const botao of botoesPeriodo) {
            const [inicio,fim] = periodo(botao.dataset.relatorioPeriodo);
            botao.setAttribute('aria-pressed', String(inicio===el('data-inicio').value && fim===el('data-fim').value));
        }
    }

    function preencherPeriodo(atalho) {
        const [inicio,fim] = periodo(atalho);
        el('data-inicio').value = inicio;
        el('data-fim').value = fim;
        destacarPeriodo();
    }

    function preparar() {
        atualizarFiltros();
        if (!el('data-inicio').value && !el('data-fim').value) preencherPeriodo('mes');
        if (relatorio && relatorio.escopo !== escopo()) limpar();
        destacarPeriodo();
    }

    function limpar() {
        versao++;
        relatorio = undefined;
        corpo.replaceChildren();
        if (resumoWhatsApp.open) resumoWhatsApp.close();
        resultado.classList.add('oculto');
        status.textContent = '';
        el('relatorios-gerar').disabled = false;
    }

    function contexto(f) {
        return [
            dados.data(f.inicio) + ' a ' + dados.data(f.fim),
            ...(f.pessoa !== 'todos' ? [window.obterNomeColaborador(f.pessoa,'Colaborador')] : []),
            ...(f.setor !== 'todos' ? [window.suiriSegmentos?.rotulo(f.setor) || f.setor] : []),
            ...(f.categoria !== 'todos' ? [window.suiriCategorias?.nome(f.categoria) || f.categoria] : [])
        ].join(' · ');
    }

    function comparacao(m) {
        if (m.anterior == null) return '';
        const diferenca = m.valor - m.anterior;
        const diferencaVisivel = m.tipo === 'percentual' ? Math.round(diferenca*10)/10
            : m.tipo === 'brl' ? Math.round(diferenca*100)/100 : Math.round(diferenca);
        if (!diferencaVisivel) return 'Sem variação';
        const valor = m.tipo === 'percentual' ? dados.formato(Math.abs(diferencaVisivel)) + ' p.p.' : dados.formato(Math.abs(diferencaVisivel),m.tipo);
        return (diferenca > 0 ? '+' : '−') + valor + ' vs. anterior';
    }

    function desenharIndicadores(metricas) {
        return `<dl class="relatorios-indicadores">${metricas.map(m=>`<div>
                    <dt>${esc(m.rotulo)}</dt><dd>${esc(dados.formato(m.valor,m.tipo))}</dd>
                    ${m.anterior != null ? '<dd class="relatorios-comparacao">' + esc(comparacao(m)) + '</dd>' : ''}
                </div>`).join('')}</dl>`;
    }

    function desenharGrafico(g) {
        const maximo = g.grupos.reduce((limite,grupo) => grupo.valores.reduce((maior,v)=>Math.max(maior,Math.abs(v)),limite),0);
        const legenda = g.series.length > 1
            ? '<ul class="relatorios-legenda">' + g.series.map((s,i)=>'<li><span class="relatorios-cor-' + i + '" aria-hidden="true"></span>' + esc(s) + '</li>').join('') + '</ul>' : '';
        const linhas = g.grupos.map(grupo=>`
            <li class="relatorios-faixa">
                <span class="relatorios-faixa-rotulo">${esc(grupo.rotulo)}</span>
                <div>${grupo.valores.map((v,i)=>`
                    <div class="relatorios-serie">
                        <span class="relatorios-trilho" aria-hidden="true"><span class="relatorios-cor-${i}${v<0 ? ' relatorios-negativo' : ''}" style="width:${maximo ? 100 * Math.abs(v)/maximo : 0}%"></span></span>
                        <span><span class="relatorios-leitor">${esc(g.series[i])} </span>${esc(dados.formato(v,g.tipo))}</span>
                    </div>`).join('')}</div>
            </li>`).join('');
        return `<figure class="relatorios-grafico"><figcaption>${esc(g.titulo)}</figcaption>
            ${g.nota ? '<p>' + esc(g.nota) + '</p>' : ''}
            ${maximo ? legenda + '<ul class="relatorios-faixas">' + linhas + '</ul>' : '<p class="relatorios-vazio">Nenhum valor no recorte.</p>'}
        </figure>`;
    }

    function linhasTabela(tabela,inicio,fim,acoes) {
        return tabela.linhas.slice(inicio,fim).map((linha,i)=>`<tr>${linha.map((valor,coluna)=>
            '<td>' + esc(dados.formato(valor,tabela.colunas[coluna][1])) + '</td>').join('')}
            ${acoes ? `<td><button type="button" class="btn-secundario" data-relatorio-excluir="${esc(acoes[inicio+i])}" aria-label="Excluir fechamento de ${esc(dados.data(linha[0]))}">Excluir</button></td>` : ''}</tr>`).join('');
    }

    function desenharTabela(tabela,secao,indice,acoes) {
        if (!tabela.linhas.length) return `<section class="relatorios-detalhe"><h5>${esc(tabela.titulo)}</h5><p class="relatorios-vazio">Nenhum registro neste recorte.</p></section>`;
        const restantes = tabela.linhas.length - porPagina;
        return `<section class="relatorios-detalhe" data-relatorio-tabela="${secao}-${indice}">
            <h5>${esc(tabela.titulo)} <small>${tabela.linhas.length.toLocaleString('pt-BR')}</small></h5>
            <div tabindex="0" role="region" aria-label="${esc(tabela.titulo)}" class="relatorios-tabela-scroll">
                <table class="relatorio-tabela"><thead><tr>${tabela.colunas.map(([rotulo])=>'<th scope="col">'+esc(rotulo)+'</th>').join('')}
                    ${acoes ? '<th scope="col">Ação</th>' : ''}</tr></thead><tbody>${linhasTabela(tabela,0,porPagina,acoes)}</tbody></table>
            </div>
            ${restantes>0 ? '<button type="button" class="btn-secundario" data-relatorio-mais>Mostrar mais ('+restantes+')</button>' : ''}
        </section>`;
    }

    const acoesCaixa = secao => perfilAtual?.is_admin && secao.tipo === 'fechamento_caixa' ? relatorio.caixas : null;

    function desenhar() {
        resultado.dataset.formato = formato.value;
        corpo.innerHTML = relatorio.secoes.map((s,i)=>`
            <section class="relatorios-secao">
                <h4>${esc(s.titulo)}</h4>
                ${desenharIndicadores(s.metricas)}
                ${s.nota ? '<p class="relatorios-nota">' + esc(s.nota) + '</p>' : ''}
                <div class="relatorios-graficos">${s.graficos.map(desenharGrafico).join('')}</div>
                <div class="relatorios-detalhes">${s.tabelas.map((t,j)=>desenharTabela(t,i,j,acoesCaixa(s))).join('')}</div>
            </section>`).join('');
        const acerto = relatorio.secoes.find(s=>s.acerto)?.acerto;
        el('btn-whatsapp-fechamento').classList.toggle('oculto', !acerto?.telefone);
        el('relatorios-whatsapp').textContent = ['financeiro','consumo'].includes(relatorio.f.tipo)
            ? 'Enviar consumo pelo WhatsApp' : 'Compartilhar no WhatsApp';
    }

    function atual() {
        return relatorio && relatorio.escopo && relatorio.escopo === escopo() && podeAcessar() ? relatorio : null;
    }

    function lerFiltros() {
        const tipo = el('tipo-relatorio').value;
        const global = dados.escopoGlobal(tipo);
        return {
            tipo, inicio:el('data-inicio').value, fim:el('data-fim').value,
            pessoa:global ? 'todos' : el('filtro-func-relatorio').value || 'todos',
            setor:global ? 'todos' : el('filtro-setor-relatorio').value || 'todos',
            categoria:tipo === 'pedidos' ? el('filtro-categoria-relatorio').value || 'todos' : 'todos',
            comparar:el('relatorios-comparar').checked, agora:Date.now(), hoje:window.dataLocal()
        };
    }

    window.gerarRelatorio = async function() {
        preparar();
        limpar();
        const f = lerFiltros();
        if (!podeAcessar() || !dados.podeVer(f.tipo)) {
            status.textContent = 'Seu perfil não tem acesso a este relatório.';
            return;
        }
        if (![f.inicio,f.fim].every(d=>/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(dados.dia(d))) || f.inicio>f.fim) {
            status.textContent = 'Informe um período válido. A data inicial deve ser igual ou anterior à final.';
            return;
        }
        const pedido = versao;
        const sessao = escopo();
        const vigente = () => pedido === versao && sessao === escopo() && podeAcessar();
        const botao = el('relatorios-gerar');
        status.textContent = 'Consultando os registros…';
        botao.disabled = true;
        try {
            const anterior = f.comparar ? dados.periodoAnterior(f) : null;
            const pessoasSetor = await dados.pessoasDoSetor(f.setor);
            if (!vigente()) return;
            const [atualDados,passado] = await Promise.all([
                dados.consultar(f,pessoasSetor), anterior ? dados.consultar({...f,...anterior},pessoasSetor,false) : null
            ]);
            if (!vigente()) return;
            relatorio = {
                f, anterior, escopo:sessao, titulo:dados.rotulos[f.tipo], contexto:contexto(f),
                empresa:dadosEmpresaAtual?.nome_fantasia || dadosEmpresaAtual?.nome_empresa || 'Suíri Empresa',
                cnpj:dadosEmpresaAtual?.cnpj, secoes:dados.montarRelatorio(f,atualDados,passado),
                caixas:atualDados.caixas.map(c=>c.id)
            };
            el('relatorios-resultado-titulo').textContent = relatorio.titulo;
            el('relatorios-resultado-contexto').textContent = relatorio.contexto +
                (anterior ? ' · Comparação: ' + dados.data(anterior.inicio) + ' a ' + dados.data(anterior.fim) : '');
            desenhar();
            resultado.classList.remove('oculto');
            const registros = relatorio.secoes.reduce((total,s)=>total + s.tabelas.reduce((n,t)=>n+t.linhas.length,0),0);
            status.textContent = registros ? 'Relatório atualizado.' : 'Nenhum registro encontrado no período. Confira os filtros ou altere as datas.';
        } catch (erro) {
            if (vigente()) {
                status.textContent = 'Não foi possível consultar o relatório. Tente novamente.';
                window.mostrarToast(status.textContent,'erro');
            }
        } finally {
            if (pedido === versao) botao.disabled = false;
        }
    };

    function montarResumoWhatsApp(res) {
        const consumo = res.secoes.length === 1 ? res.secoes[0].consumo : null;
        const cabecalho = [
            '*' + (consumo ? 'Relatório de consumo' : res.titulo) + '*',
            res.empresa,
            'Período: ' + res.contexto
        ];
        if (consumo) {
            const brl = valor=>dados.formato(valor,'brl');
            const linhas = consumo.tabela.linhas.map(([data, pessoa, item, bruto, desconto, final])=>{
                const autor = res.f.pessoa === 'todos' ? ' · ' + pessoa : '';
                const percentual = desconto == null ? '' : ' (' + dados.formato(desconto,'percentual') + ')';
                return '- ' + dados.data(data) + ' · ' + (item || 'Consumo') + autor +
                    '\n  Sem desconto: ' + brl(bruto) + ' | Com desconto: ' + brl(final) + percentual;
            });
            return [...cabecalho, '', ...(linhas.length ? linhas : ['Nenhum consumo registrado no período.']), '',
                'Total sem desconto: ' + brl(consumo.totalSemDesconto),
                'Total com desconto: ' + brl(consumo.totalComDesconto),
                ...(consumo.faltamPrecos ? ['Totais referentes aos valores disponíveis nos registros.'] : [])
            ].join('\n');
        }
        return [...cabecalho, ...res.secoes.flatMap(secao=>[
            '', '*' + secao.titulo + '*',
            ...secao.metricas.map(m=>m.rotulo + ': ' + dados.formato(m.valor,m.tipo))
        ])].join('\n');
    }

    async function compartilharWhatsApp(res) {
        const text = montarResumoWhatsApp(res);
        if (window.suiriAndroid?.compartilharWhatsApp) {
            const abriu = await window.suiriAndroid.compartilharWhatsApp(text);
            if (abriu || atual() !== res) return;
        }
        const url = 'https://wa.me/?text=' + encodeURIComponent(text);
        if (url.length <= 8000) {
            window.open(url,'_blank','noopener,noreferrer');
            return;
        }
        if (navigator.canShare?.({text})) {
            try {
                await navigator.share({text});
                return;
            } catch (erro) {
                if (erro.name === 'AbortError' || atual() !== res) return;
            }
        }
        textoResumoWhatsApp.value = text;
        resumoWhatsApp.showModal();
    }

    async function exportar(tipo) {
        const res = atual();
        if (!res || exportando) return;
        exportando = true;
        const botoes = [...resultado.querySelectorAll('.relatorios-acoes button')];
        botoes.forEach(b=>b.disabled=true);
        try {
            if (tipo === 'whatsapp') {
                await compartilharWhatsApp(res);
            } else {
                const modo = formato.value;
                const nome = ['Suiri',res.f.tipo.replaceAll('_','-'),modo,res.f.inicio,res.f.fim].join('-');
                await window.suiriRelatoriosExportacao[tipo](res,modo,nome,()=>atual()===res);
            }
        } catch (erro) {
            if (atual()===res) window.mostrarToast(erro.message || 'Não foi possível exportar o relatório.','erro');
        } finally {
            exportando = false;
            botoes.forEach(b=>b.disabled=false);
        }
    }

    window.imprimirPDF = () => exportar('pdf');
    window.enviarResumoFechamentoWhatsApp = function() {
        const res = atual();
        const acerto = res?.secoes.find(s=>s.acerto)?.acerto;
        const numero = String(acerto?.telefone || '').replace(/\D/g,'');
        if (!numero) return;
        const destino = numero.length > 11 && numero.startsWith('55') ? numero : '55'+numero;
        const nome = window.obterNomeColaborador(res.f.pessoa,'Colaborador');
        const brl = valor=>dados.formato(valor,'brl');
        const texto = [
            'Olá, '+nome+'! Segue o resumo de acerto de '+res.empresa+' para '+dados.data(res.f.inicio)+' a '+dados.data(res.f.fim)+'.',
            'Valor de referência: '+brl(acerto.bruto), 'Vales em aberto: '+brl(acerto.pendentes),
            'Consumo registrado: '+brl(acerto.consumo), 'Líquido estimado: '+brl(acerto.liquido)
        ].join('\n');
        window.open('https://wa.me/'+destino+'?text='+encodeURIComponent(texto),'_blank');
    };

    filtro.addEventListener('submit',event=>{event.preventDefault();window.gerarRelatorio();});
    const filtroAlterado = ()=>{limpar();destacarPeriodo();atualizarFiltros();};
    filtro.addEventListener('input',filtroAlterado);
    filtro.addEventListener('change',filtroAlterado);
    botoesPeriodo.forEach(botao=>botao.addEventListener('click',()=>{limpar();preencherPeriodo(botao.dataset.relatorioPeriodo);}));
    formato.addEventListener('change',()=>{resultado.dataset.formato=formato.value;});
    el('relatorios-excel').addEventListener('click',()=>exportar('excel'));
    el('btn-imprimir-pdf').addEventListener('click',window.imprimirPDF);
    el('relatorios-imprimir').addEventListener('click',()=>exportar('imprimir'));
    el('relatorios-whatsapp').addEventListener('click',()=>exportar('whatsapp'));
    el('btn-whatsapp-fechamento').addEventListener('click',window.enviarResumoFechamentoWhatsApp);
    el('relatorios-resumo-fechar').addEventListener('click',()=>resumoWhatsApp.close());
    resumoWhatsApp.addEventListener('close',()=>{
        textoResumoWhatsApp.value = '';
        statusResumoWhatsApp.textContent = '';
    });
    el('relatorios-resumo-copiar').addEventListener('click',async ()=>{
        const texto = textoResumoWhatsApp.value;
        try {
            await navigator.clipboard.writeText(texto);
            if (resumoWhatsApp.open) statusResumoWhatsApp.textContent = 'Resumo copiado.';
        } catch {
            if (!resumoWhatsApp.open) return;
            textoResumoWhatsApp.focus();
            textoResumoWhatsApp.select();
            statusResumoWhatsApp.textContent = 'Use a opção Copiar no texto selecionado.';
        }
    });
    el('relatorios-resumo-abrir').addEventListener('click',()=>window.open('https://web.whatsapp.com/','_blank','noopener,noreferrer'));
    corpo.addEventListener('click',event=>{
        if (!atual()) return;
        const excluir = event.target.closest('[data-relatorio-excluir]');
        if (excluir) {
            if (perfilAtual?.is_admin) window.excluirFechamentoCaixaPorId(excluir.dataset.relatorioExcluir);
            return;
        }
        const botao = event.target.closest('[data-relatorio-mais]');
        if (!botao) return;
        const painel = botao.closest('[data-relatorio-tabela]');
        const [s,t] = painel.dataset.relatorioTabela.split('-').map(Number);
        const secao = relatorio.secoes[s];
        const tabela = secao.tabelas[t];
        const body = painel.querySelector('tbody');
        const inicio = body.rows.length;
        body.insertAdjacentHTML('beforeend',linhasTabela(tabela,inicio,inicio+porPagina,acoesCaixa(secao)));
        const faltam = tabela.linhas.length - body.rows.length;
        if (faltam) botao.textContent = 'Mostrar mais ('+faltam+')';
        else {
            botao.remove();
            painel.querySelector('.relatorios-tabela-scroll').focus();
        }
    });
    window.suiriRelatoriosVisual = {indicadores:desenharIndicadores, grafico:desenharGrafico};
    window.suiriPrepararRelatorios = preparar;
    window.suiriLimparRelatorios = limpar;
})();
