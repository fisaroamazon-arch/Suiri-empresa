(() => {
    'use strict';

    const el = id => document.getElementById(id);
    const dados = window.suiriRelatoriosDados;
    const visao=window.suiriVisao;
    let periodoAtivo='mes', identidadePeriodo='';
    const filtro = el('relatorios-filtros');
    const status = el('relatorios-status');
    const resultado = el('relatorio-pdf-container');
    const corpo = el('area-resultados-relatorio');
    const formato = el('relatorios-formato');
    const layoutPdf = el('relatorios-pdf-layout');
    if (layoutPdf) layoutPdf.value = window.matchMedia?.('(max-width: 760px), (pointer: coarse)')?.matches
        ? 'celular' : 'computador';
    const resumoWhatsApp = el('relatorios-resumo-whatsapp');
    const textoResumoWhatsApp = el('relatorios-resumo-texto');
    const statusResumoWhatsApp = el('relatorios-resumo-status');
    const atalhoPeriodo=el('relatorios-periodo-atalho');
    const atalhos=filtro.querySelectorAll('[data-periodo-rel]');
    const ajustar=el('relatorios-ajustar');
    const exportarBotao=el('relatorios-compartilhar');
    const intervalo=el('relatorios-intervalo');
    const voltar=el('relatorios-voltar');
    function exibir(botao,aberto){
        el(botao.getAttribute('aria-controls')).hidden=!aberto;
        botao.setAttribute('aria-expanded',String(aberto));
    }
    function mostrarConsulta(aberta){
        exibir(ajustar,aberta);
        exibir(exportarBotao,false);
        voltar.hidden=!relatorio;
        ajustar.textContent=aberta?'Ocultar filtros':'Ajustar filtros';
    }
    function focar(id){
        if(el('conteudo-relatorios').classList.contains('oculto')) return;
        const alvo=el(id);
        alvo.focus({preventScroll:true});
        alvo.scrollIntoView?.({block:'start'});
    }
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

    function periodo(atalho) {return visao.periodo(atalho,window.dataLocal());}

    function destacarPeriodo(){
        atalhoPeriodo.value=periodoAtivo;
        for (const botao of atalhos) botao.setAttribute('aria-pressed',String(botao.dataset.periodoRel===periodoAtivo));
        const outro=![...atalhos].some(b=>b.dataset.periodoRel===periodoAtivo);
        atalhoPeriodo.parentElement.classList.toggle('periodo-extra',outro);
        const inicio=el('data-inicio').value, fim=el('data-fim').value;
        const datas=inicio===fim?dados.data(inicio):dados.data(inicio)+' a '+dados.data(fim);
        intervalo.textContent=(outro?atalhoPeriodo.selectedOptions[0].label+' · ':'')+datas;
        const aberto=periodoAtivo==='personalizado' || !inicio || !fim;
        exibir(intervalo,aberto);
    }

    function preencherPeriodo(atalho) {
        periodoAtivo=atalho;
        const [inicio,fim] = periodo(atalho);
        el('data-inicio').value = inicio;
        el('data-fim').value = fim;
        destacarPeriodo();
    }

    function preparar() {
        atualizarFiltros();
        if(identidadePeriodo!==escopo()){
            identidadePeriodo=escopo();
            const p=visao.ler('relatorios');
            if(p?.modo==='personalizado'&&visao.validDia(p.inicio)&&visao.validDia(p.fim)&&p.inicio<=p.fim){periodoAtivo=p.modo;el('data-inicio').value=p.inicio;el('data-fim').value=p.fim;}
            else preencherPeriodo(periodo(p?.modo)?p.modo:'mes');
            el('relatorios-comparar').checked=p?.comparar!==false;
            for(const id of ['filtro-func-relatorio','filtro-setor-relatorio','filtro-categoria-relatorio'])visao.gravarSelecao(el(id),'todos');
        }else if(!el('data-inicio').value&&!el('data-fim').value)preencherPeriodo('mes');
        filtrosAvancados?.atualizar();
        if (relatorio && relatorio.escopo !== escopo()) limpar();
        destacarPeriodo();
    }

    function limpar() {
        versao++;
        relatorio = undefined;
        corpo.replaceChildren();
        if (resumoWhatsApp.open) resumoWhatsApp.close();
        resultado.classList.add('oculto');
        mostrarConsulta(true);
        status.textContent = '';
        el('relatorios-gerar').disabled = false;
    }

    function salvarPeriodo(){if(podeAcessar()&&visao.validDia(el('data-inicio').value)&&visao.validDia(el('data-fim').value)&&el('data-inicio').value<=el('data-fim').value)visao.salvar('relatorios',{modo:periodoAtivo,inicio:el('data-inicio').value,fim:el('data-fim').value,comparar:el('relatorios-comparar').checked});}
    const descrever=(val,fn)=>Array.isArray(val)?val.map(fn).join(', '):fn(val);
    function contexto(f) {
        return [
            dados.data(f.inicio) + ' a ' + dados.data(f.fim),
            ...(f.pessoa !== 'todos' ? [descrever(f.pessoa,id=>window.obterNomeColaborador(id,'Colaborador'))] : []),
            ...(f.setor !== 'todos' ? [descrever(f.setor,id=>window.suiriSegmentos?.rotulo(id)||id)] : []),
            ...(f.categoria !== 'todos' ? [descrever(f.categoria,id=>window.suiriCategorias?.nome(id)||id)] : [])
        ].join(' · ');
    }

    function comparacao(m) {
        if (m.anterior == null) return '';
        const diferenca = m.valor - m.anterior;
        const diferencaVisivel = m.tipo === 'percentual' ? Math.round(diferenca*10)/10
            : m.tipo === 'brl' ? Math.round(diferenca*100)/100 : Math.round(diferenca);
        if (!diferencaVisivel) return 'Sem variação';
        const valor = m.tipo === 'percentual' ? dados.formato(Math.abs(diferencaVisivel)) + ' p.p.' : dados.formato(Math.abs(diferencaVisivel),m.tipo);
        const pct=visao.variacao(m.valor,m.anterior);
        return (diferenca > 0 ? '+' : '−') + valor + ' vs. anterior' + (pct!=null&&m.tipo!=='percentual'?' ('+(pct>0?'+':'')+pct.toLocaleString('pt-BR')+'%)':'');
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

    const tabelaData=(t,linha,i)=>{if(t.datas?.[i])return t.datas[i];const ix=t.colunas.findIndex(c=>c[1]==='data');return ix>=0?String(linha[ix]||'').slice(0,10):'';};
    function desenharTabela(tabela,secao,indice,acoes) {
        if(!tabela.linhas.length)return `<section class="relatorios-detalhe"><h5>${esc(tabela.titulo)}</h5><p class="relatorios-vazio">Nenhum registro neste recorte.</p></section>`;
        return `<details class="relatorios-detalhe suiri-relatorio-preguicoso" data-relatorio-tabela="${secao}-${indice}"><summary>${esc(tabela.titulo)} · ${tabela.linhas.length.toLocaleString('pt-BR')} ${tabela.linhas.length===1?'registro':'registros'}</summary><div class="suiri-relatorio-grupos"></div></details>`;
    }
    function carregarTabela(painel){
        if(painel.dataset.carregado||!atual())return;
        painel.dataset.carregado='1';
        const [s,t]=painel.dataset.relatorioTabela.split('-').map(Number),secao=relatorio.secoes[s],tab=secao.tabelas[t];
        const intervalo=visao.granularidade(relatorio.f.inicio,relatorio.f.fim);
        const linhas=tab.linhas.map((l,i)=>({l,i}));
        for(const [k,rows]of visao.grupos(linhas,x=>tabelaData(tab,x.l,x.i),intervalo)){
            const d=document.createElement('details');d.className='suiri-historico-grupo';
            const resumo=document.createElement('summary');resumo.textContent=(k?visao.rotuloGrupo(k,intervalo):'Registros do período')+' · '+rows.length;d.append(resumo);
            const container=document.createElement('div');container.className='relatorios-tabela-scroll';d.append(container);let n=0;let mais;
            function lote(){if(!atual()||!d.isConnected)return;if(!n)container.innerHTML=`<table class="relatorio-tabela"><thead><tr>${tab.colunas.map(([r])=>'<th scope="col">'+esc(r)+'</th>').join('')}${acoesCaixa(secao)?'<th scope="col">Ação</th>':''}</tr></thead><tbody></tbody></table>`;
                const batch=rows.slice(n,n+porPagina);container.querySelector('tbody').insertAdjacentHTML('beforeend',batch.map(({item:x})=>linhasTabela(tab,x.i,x.i+1,acoesCaixa(secao))).join(''));n+=batch.length;
                if(n<rows.length){if(!mais){mais=document.createElement('button');mais.type='button';mais.className='btn-secundario';mais.addEventListener('click',lote);d.append(mais);}mais.textContent='Mostrar mais ('+(rows.length-n)+')';}else mais?.remove();}
            d.addEventListener('toggle',()=>{if(d.open&&!n)lote();});painel.querySelector('.suiri-relatorio-grupos').append(d);
        }
    }

    const acoesCaixa = secao => perfilAtual?.is_admin && secao.tipo === 'fechamento_caixa' ? relatorio.caixas : null;

    function desenhar() {
        resultado.dataset.formato = formato.value;
        corpo.innerHTML = relatorio.secoes.map((s,i)=>`
            <section class="relatorios-secao">
                ${s.titulo===relatorio.titulo?'':'<h4>'+esc(s.titulo)+'</h4>'}
                ${desenharIndicadores(s.metricas)}
                ${s.nota ? '<p class="relatorios-nota">' + esc(s.nota) + '</p>' : ''}
                <div class="relatorios-graficos">${s.graficos.map(desenharGrafico).join('')}</div>
                <div class="relatorios-detalhes">${s.tabelas.map((t,j)=>desenharTabela(t,i,j,acoesCaixa(s))).join('')}</div>
            </section>`).join('');
        corpo.querySelectorAll('.suiri-relatorio-preguicoso').forEach(p=>p.addEventListener('toggle',()=>{if(p.open)carregarTabela(p);}));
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
            pessoa:global ? 'todos' : visao.selecao(el('filtro-func-relatorio')),
            setor:global ? 'todos' : visao.selecao(el('filtro-setor-relatorio')),
            categoria:tipo === 'pedidos' ? visao.selecao(el('filtro-categoria-relatorio')) : 'todos',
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
        salvarPeriodo();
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
            const periodoResultado=el('relatorios-resultado-contexto');
            periodoResultado.textContent=relatorio.contexto;
            if (anterior) {
                const referencia=document.createElement('small');
                referencia.textContent='Comparado com '+dados.data(anterior.inicio)+' a '+dados.data(anterior.fim);
                periodoResultado.append(referencia);
            }
            desenhar();
            resultado.classList.remove('oculto');
            const registros = relatorio.secoes.reduce((total,s)=>total + s.tabelas.reduce((n,t)=>n+t.linhas.length,0),0);
            status.textContent = registros ? '' : 'Nenhum registro encontrado no período. Confira os filtros ou altere as datas.';
            mostrarConsulta(false);
            focar(registros?'relatorios-resultado-titulo':'relatorios-status');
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
                const autor = (res.f.pessoa === 'todos'||Array.isArray(res.f.pessoa)) ? ' · ' + pessoa : '';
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
                const vigente = ()=>atual()===res;
                if (tipo === 'pdf') {
                    const destino = layoutPdf?.value === 'celular' ? 'celular' : 'computador';
                    await window.suiriRelatoriosExportacao.pdf(res,modo,nome+'-'+destino,vigente,destino);
                } else {
                    await window.suiriRelatoriosExportacao[tipo](res,modo,nome,vigente);
                }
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
    const filtroAlterado = e=>{if(e?.target?.id==='relatorios-periodo-atalho')return;if(['data-inicio','data-fim'].includes(e?.target?.id))periodoAtivo='personalizado';limpar();destacarPeriodo();atualizarFiltros();filtrosAvancados?.atualizar();salvarPeriodo();};
    filtro.addEventListener('input',filtroAlterado);
    filtro.addEventListener('change',filtroAlterado);
    atalhoPeriodo.addEventListener('change',()=>{
        limpar();
        if(atalhoPeriodo.value==='personalizado'){
            periodoAtivo='personalizado';
            destacarPeriodo();
        } else preencherPeriodo(atalhoPeriodo.value);
        salvarPeriodo();
    });
    for(const botao of atalhos) botao.addEventListener('click',()=>{
        atalhoPeriodo.value=botao.dataset.periodoRel;
        atalhoPeriodo.dispatchEvent(new Event('change',{bubbles:true}));
    });
    intervalo.addEventListener('click',()=>exibir(intervalo,el('relatorios-datas').hidden));
    ajustar.addEventListener('click',()=>{
        const abrir=el('relatorios-opcoes').hidden;
        mostrarConsulta(abrir);
        focar(abrir?'relatorios-titulo':'relatorios-resultado-titulo');
    });
    voltar.addEventListener('click',()=>{mostrarConsulta(false);focar('relatorios-resultado-titulo');});
    exportarBotao.addEventListener('click',()=>{
        const aberto=el('relatorios-saida').hidden;
        exibir(exportarBotao,aberto);
        if(aberto) el('relatorios-saida').scrollIntoView?.({block:'nearest'});
    });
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
    const filtrosAvancados=visao.montarFiltros({host:el('relatorios-filtros-avancados'),campos:[
        {el:el('filtro-func-relatorio'),label:'Colaborador',multi:true,padrao:'todos',ocultar:el('campo-func-relatorio'),disponivel:()=>!el('campo-func-relatorio').hidden},
        {el:el('filtro-setor-relatorio'),label:'Setor',multi:true,padrao:'todos',ocultar:el('campo-setor-relatorio'),disponivel:()=>!el('campo-setor-relatorio').hidden},
        {el:el('filtro-categoria-relatorio'),label:'Categoria',multi:true,padrao:'todos',ocultar:el('campo-categoria-relatorio'),disponivel:()=>!el('campo-categoria-relatorio').hidden},
        {el:el('relatorios-comparar'),label:'Comparar período anterior',padrao:true,ocultar:el('relatorios-comparar').closest('label')}
    ],permitido:podeAcessar,aplicar:()=>filtroAlterado()});
    window.suiriRelatoriosVisual = {indicadores:desenharIndicadores, grafico:desenharGrafico};
    window.suiriPrepararRelatorios = preparar;
    window.suiriLimparRelatorios = limpar;
})();
