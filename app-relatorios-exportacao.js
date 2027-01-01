(() => {
    'use strict';

    const excelMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const papel = `
        .relatorios-documento { background:#fff; color:#14243a; font:11px/1.45 Arial,sans-serif; width:100%; }
        .relatorios-documento * { box-sizing:border-box; }
        .relatorios-documento header { border-bottom:2px solid #245a68; padding-bottom:12px; margin-bottom:16px; }
        .relatorios-documento h1 { font-size:18px; margin:0 0 4px; }
        .relatorios-documento h2 { font-size:15px; margin:16px 0 7px; }
        .relatorios-documento h3 { font-size:12px; margin:10px 0 5px; }
        .relatorios-documento p { margin:3px 0 7px; }
        .relatorios-documento table { width:100%; border-collapse:collapse; table-layout:auto; margin-bottom:9px; font:inherit; }
        .relatorios-documento caption { text-align:left; font-weight:700; margin-bottom:4px; }
        .relatorios-documento thead { display:table-header-group; }
        .relatorios-documento th,.relatorios-documento td { padding:5px 6px; border:1px solid #cbd6e2; text-align:left; overflow-wrap:anywhere; vertical-align:top; }
        .relatorios-documento th { background:#e7eff5; color:#172d44; }
        .relatorios-documento h1,.relatorios-documento h2,.relatorios-documento h3 { break-after:avoid; }
        .relatorios-documento tr,.relatorios-documento .relatorios-documento-grafico { break-inside:avoid; }
        .relatorios-documento .relatorios-documento-barras { display:flex; align-items:center; gap:6px; }
        .relatorios-documento .relatorios-documento-barra { display:block; height:6px; min-width:0; }
        .relatorios-documento { -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    `;
    const dados = () => window.suiriRelatoriosDados;
    const abreviacaoFormato = modo => modo === 'analitico' ? 'Analítico' : 'Resumido';

    function periodoComparado(relatorio) {
        return relatorio.anterior ? dados().data(relatorio.anterior.inicio) + ' a ' + dados().data(relatorio.anterior.fim) : '';
    }

    function geradoEm(relatorio) {
        return new Date(relatorio.f.agora).toLocaleString(window.suiriIdiomas?.locale||'pt-BR', {dateStyle:'short',timeStyle:'short',timeZone:window.suiriGlobal?.regiaoAtual?.fuso});
    }

    function tituloHtml(relatorio,modo) {
        const {titulo,empresa,cnpj,contexto} = relatorio;
        const comparado = periodoComparado(relatorio);
        return `<header><p><strong>${esc(empresa)}</strong>${cnpj ? ' · CNPJ ' + esc(cnpj) : ''}</p>
            <h1>${esc(titulo)}</h1><p>${esc(contexto)}</p>
            ${comparado ? '<p>Período comparado: ' + esc(comparado) + '</p>' : ''}
            <p>${abreviacaoFormato(modo)} · Gerado em ${esc(geradoEm(relatorio))}</p></header>`;
    }

    function tabelaHtml(titulo,cabecalhos,linhas) {
        if (!linhas.length) return `<h3>${esc(titulo)}</h3><p>Nenhum registro neste recorte.</p>`;
        return `<table><caption>${esc(titulo)}</caption>
            <thead><tr>${cabecalhos.map(col=>'<th scope="col">'+esc(col)+'</th>').join('')}</tr></thead>
            <tbody>${linhas.map(linha=>'<tr>'+linha.map(celula=>'<td>'+celula+'</td>').join('')+'</tr>').join('')}</tbody></table>`;
    }

    function graficoHtml(grafico) {
        const maximo = grafico.grupos.reduce((maior,g)=>Math.max(maior,...g.valores.map(Math.abs)),0);
        if (!maximo) return '';
        const cores = ['#147c80','#6444a3'];
        const linhas = grafico.grupos.map(grupo => [esc(grupo.rotulo),...grupo.valores.map((valor,i)=> {
            const largura = Math.round(100 * Math.abs(valor) / maximo);
            const barra = `<span class="relatorios-documento-barra" style="width:${largura}%; background:${cores[i]}"></span>`;
            return `<div class="relatorios-documento-barras" aria-hidden="true">${barra}</div><span>${esc(dados().formato(valor,grafico.tipo))}</span>`;
        })]);
        return `<section class="relatorios-documento-grafico">${tabelaHtml(grafico.titulo,['Período ou grupo',...grafico.series],linhas)}
            ${grafico.nota ? '<p>'+esc(grafico.nota)+'</p>' : ''}</section>`;
    }

    function registrosHtml(tabela, linhas = tabela.linhas) {
        return tabelaHtml(tabela.titulo,tabela.colunas.map(([r])=>r),
            linhas.map(l=>l.map((v,i)=>esc(dados().formato(v,tabela.colunas[i][1])))));
    }

    function html(relatorio, modo, incluirRegistros = modo === 'analitico') {
        return tituloHtml(relatorio,modo) + relatorio.secoes.map(secao=>{
            const compara = !!relatorio.anterior;
            const numeros = secao.metricas.map(m=>{
                const linha = [esc(m.rotulo),esc(dados().formato(m.valor,m.tipo))];
                if (compara) linha.push(esc(dados().formato(m.anterior,m.tipo)));
                return linha;
            });
            return `<section><h2>${esc(secao.titulo)}</h2>
                ${tabelaHtml('Indicadores',['Indicador','Período atual',...(compara ? ['Período anterior'] : [])],numeros)}
                ${secao.nota ? '<p>'+esc(secao.nota)+'</p>' : ''}
                ${secao.graficos.map(graficoHtml).join('')}
                ${incluirRegistros ? secao.tabelas.map(t=>registrosHtml(t)).join('') : ''}
            </section>`;
        }).join('');
    }

    function documento(relatorio,modo) {
        return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(relatorio.titulo)}</title>
            <style>@page{size:A4 ${modo === 'analitico' ? 'landscape' : 'portrait'};margin:10mm} body{margin:0} ${papel}</style></head>
            <body><article class="relatorios-documento">${html(relatorio,modo)}</article></body></html>`;
    }

    async function salvar(blob,nome,vigente) {
        if (!vigente()) return;
        if (window.suiriAndroid?.salvarArquivo) {
            if (!await window.suiriAndroid.salvarArquivo(blob,nome,blob.type)) {
                throw new Error('O Android não conseguiu salvar o arquivo em Downloads.');
            }
        } else {
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = nome;
            document.body.append(link);
            link.click();
            link.remove();
            setTimeout(()=>URL.revokeObjectURL(url),30000);
        }
        if (vigente()) window.mostrarToast('Arquivo gerado: '+nome);
    }

    // O prefixo "2x" indica unidades. Os preços já são totais da linha.
    function agruparConsumo(tabela) {
        const itens = new Map(), dias = new Map();
        const total = {qtd:0,bruto:0,final:0};
        for (const [data,,descricao,antes,,depois] of tabela.linhas) {
            const texto = String(descricao || '').trim().replace(/\s+/g,' ') || 'Sem descrição';
            const prefixo = /^([1-9]\d{0,3})\s*[x×]\s+(.+)$/i.exec(texto);
            const qtd = prefixo ? Number(prefixo[1]) : 1;
            const nome = prefixo ? prefixo[2] : texto;
            const chave = nome.normalize('NFC').toLocaleLowerCase('pt-BR');
            if (!itens.has(chave)) itens.set(chave,{nome,qtd:0,bruto:0,final:0});
            if (!dias.has(data)) dias.set(data,{data,qtd:0,bruto:0,final:0});
            for (const grupo of [itens.get(chave),dias.get(data),total]) {
                grupo.qtd += qtd;
                grupo.bruto = grupo.bruto==null || antes==null ? null : grupo.bruto+Math.round(antes*100);
                grupo.final = grupo.final==null || depois==null ? null : grupo.final+Math.round(depois*100);
            }
        }
        return {
            itens:[...itens.values()].sort((a,b)=>b.qtd-a.qtd || a.nome.localeCompare(b.nome,'pt-BR')),
            dias:[...dias.values()].sort((a,b)=>String(a.data).localeCompare(String(b.data))),
            total
        };
    }

    async function pdf(relatorio,modo,nome,vigente,destino='computador') {
        if (typeof html2pdf !== 'function') throw new Error('O gerador de PDF está indisponível.');
        const celular = destino === 'celular';
        const paisagem = !celular && modo === 'analitico' &&
            relatorio.secoes.some(s=>s.tabelas.some(t=>t.colunas.length>6 && t.linhas.length));
        // A mesma unidade em todos os layouts permite medir a fonte e as quebras em pontos.
        const origem = document.createElement('div');
        origem.style.height = '1px';
        const gerador = html2pdf().set({
            margin:0, html2canvas:{scale:1,scrollX:0,scrollY:0,logging:false},
            jsPDF:{unit:'pt',format:celular ? [306,650] : 'a4',orientation:paisagem ? 'landscape' : 'portrait',compress:true}
        }).from(origem);
        const arquivo = await gerador.toPdf().get('pdf');
        if (!vigente()) return;
        desenharPdf(arquivo,relatorio,modo,celular);
        await salvar(arquivo.output('blob'),nome+'.pdf',vigente);
    }

    function desenharPdf(pdf,relatorio,modo,celular) {
        const pagina = pdf.internal.pageSize;
        const margem = celular ? 16 : 32;
        const largura = pagina.getWidth()-2*margem;
        const fim = margem+largura;
        const topo = celular ? 43 : 58;
        const limite = pagina.getHeight()-(celular ? 34 : 43);
        const tinta = '#153432', verde = '#006957', suave = '#45615f', claro = '#e5f4ee';
        const cores = ['#4557ad',verde];
        const corpo = celular ? 12 : 11;
        const fmt = (v,t)=>dados().formato(v,t);
        const limpar = v=>String(v ?? '').replace(/[\u00a0\u202f]/g,' ').replace(/\u2212/g,'-');
        let y = topo;
        function fonte(pt,forte) {
            return pdf.setFont('helvetica',forte?'bold':'normal').setFontSize(pt);
        }
        function medir(v,pt,forte=false) {
            return fonte(pt,forte).getTextWidth(limpar(v));
        }
        function quebrar(v,w,pt,forte=false) {
            return fonte(pt,forte).splitTextToSize(limpar(v),w-2);
        }
        function texto(v,x,base,pt,forte=false,cor=tinta,direita=false) {
            fonte(pt,forte).setTextColor(cor).text(limpar(v),x,base,{align:direita?'right':'left'});
        }
        function faixa(x,y0,w,h,cor,raio=0) {
            pdf.setFillColor(cor);
            if (raio) pdf.roundedRect(x,y0,w,h,raio,raio,'F');
            else pdf.rect(x,y0,w,h,'F');
        }
        function novaPagina() {
            pdf.addPage();
            y = topo;
        }
        function reservar(h) {
            if (y>topo && y+Math.min(h,limite-topo)>limite) novaPagina();
        }
        function paragrafo(v,pt=corpo,forte=false,cor=tinta,depois=4) {
            if (!v) return;
            const linhas = quebrar(v,largura,pt,forte);
            reservar(linhas.length*(pt+3));
            for (const l of linhas) {
                reservar(pt+3);
                texto(l,margem,y+pt,pt,forte,cor);
                y += pt+3;
            }
            y += depois;
        }
        function titulo(v) {
            paragrafo(v,celular?15:16,true,tinta,5);
        }

        // Cabeçalhos repetidos e quebra por linha, inclusive em registros mais altos que a página.
        function grade({cabecalho,linhas,pesos,direita,pt=corpo,barras,paleta=cores,subtitulo,nota}) {
            const total = pesos.reduce((a,b)=>a+b,0);
            const larguras = pesos.map(p=>largura*p/total);
            const passo = pt+(celular?3:2);
            const extra = barras ? (celular?9:8) : (celular?8:4);
            function preparar(valores,forte) {
                const celulas = valores.map((v,i)=>quebrar(v,larguras[i]-10,pt,forte));
                return {celulas,n:Math.max(1,...celulas.map(c=>c.length))};
            }
            const cab = preparar(cabecalho,true);
            const alturaCab = cab.n*passo+(celular?8:6);
            const alturaTitulo = (subtitulo ? quebrar(subtitulo,largura,celular?15:16,true).length*(celular?18:19)+5 : 0)+(nota ? quebrar(nota,largura,11).length*14+5 : 0);
            function bloco(celulas,n,cabec,indice,ultimas) {
                const h = cabec ? alturaCab : n*passo+extra;
                if (cabec || indice%2===0) faixa(margem,y,largura,h,cabec?claro:'#f4f8f7');
                let x = margem;
                celulas.forEach((linhas,i)=>{
                    const w = larguras[i];
                    const dir = direita[i];
                    const cor = cabec ? (barras && i ? paleta[i-1] : verde) : tinta;
                    linhas.forEach((l,j)=>texto(l,x+(dir?w-5:5),y+pt+(celular?3:2)+j*passo,pt,cabec,cor,dir));
                    if (barras && i && !cabec && ultimas) {
                        const parte = barras[indice][i-1];
                        if (parte) faixa(x+5,y+h-(celular?6:5),(w-10)*Math.abs(parte),celular?4:3,parte<0?'#aa352d':paleta[i-1]);
                    }
                    x += w;
                });
                y += h;
            }
            function iniciar(continuacao) {
                if (subtitulo) titulo(subtitulo+(continuacao?' (cont.)':''));
                if (!continuacao) paragrafo(nota,11,false,suave,5);
                bloco(cab.celulas,cab.n,true);
            }
            if (barras) {
                const altura = linhas.reduce((h,l)=>h+passo*preparar(l,false).n+extra,alturaCab+alturaTitulo);
                if (altura<=limite-topo) reservar(altura);
            }
            for (const [indice,valores] of linhas.entries()) {
                const {celulas,n} = preparar(valores,false);
                const altura = n*passo+extra;
                const inteira = altura+alturaCab+alturaTitulo<=limite-topo;
                if (!indice) {
                    reservar(alturaCab+alturaTitulo+(inteira?altura:passo+extra));
                    iniciar(false);
                } else if (y+(inteira?altura:passo+extra)>limite) {
                    novaPagina();
                    iniciar(true);
                }
                for (let j=0;j<n;) {
                    const qtd = Math.min(n-j,Math.floor((limite-y-extra)/passo));
                    if (qtd<=0) {
                        novaPagina();
                        iniciar(true);
                        if (y+passo+extra>limite) throw new Error('Cabeçalho muito longo para esta página.');
                        continue;
                    }
                    bloco(celulas.map(c=>c.slice(j,j+qtd)),qtd,false,indice,j+qtd===n);
                    j += qtd;
                }
            }
            y += 10;
        }

        function acerto(s) {
            const a = s.acerto;
            const base = s.metricas.find(m=>m.rotulo==='Valor das diárias registradas');
            const valores = [[base?'Diárias registradas':'Salário-base mensal',a.bruto],
                ['Vales em aberto',a.pendentes],['Consumo com desconto',a.consumo],['A receber (estimativa)',a.liquido]];
            reservar(147);
            for (const [i,[nome,v]] of valores.entries()) {
                const forte = i===3;
                const valor = fmt(v,'brl');
                const pt = forte?16:13;
                const duplo = medir(nome,13,true)+medir(valor,pt,true)+30>largura;
                const h = (forte?42:(celular?30:26))+(duplo?21:0);
                reservar(h);
                if (forte) faixa(margem,y,largura,h,verde,7);
                else faixa(margem,y+h-2,largura,0.6,'#d7e7e2');
                texto(nome,margem+8,y+(forte?25:19),13,true,forte?'#ffffff':tinta);
                texto(valor,fim-8,y+(forte?26:19)+(duplo?21:0),pt,true,forte?'#ffffff':verde,true);
                y += h;
            }
            y += 10;
            paragrafo(s.nota,11,false,suave,10);
        }

        function indicadores(s) {
            if (s.acerto) {
                acerto(s);
                if (s.metricas.some(m=>m.anterior!=null)) return;
            }
            const outros = s.acerto ? s.metricas.filter(m=>['Vales quitados','Descontos do acerto'].includes(m.rotulo)) : s.metricas;
            const comparar = outros.some(m=>m.anterior!=null);
            const linhas = outros.map(m=>[m.rotulo,fmt(m.valor,m.tipo),
                ...(comparar?[m.anterior==null?'—':fmt(m.anterior,m.tipo)]:[])]);
            const nota = comparar && relatorio.anterior ? 'Anterior · '+periodoComparado(relatorio) : '';
            grade({cabecalho:comparar?['Indicador','Atual','Anterior']:['Indicador','Atual'],
                linhas,pesos:comparar?[43,29,28]:[62,38],direita:[false,true,true],pt:11.5,nota});
            if (!s.acerto) paragrafo(s.nota,11,false,suave,10);
        }

        const reais = centavos=>centavos==null?'—':fmt(centavos/100,'brl');
        const precos = g=>[reais(g.bruto),reais(g.bruto==null || g.final==null ? null : g.bruto-g.final),reais(g.final)];
        function itensCelular(itens,nota) {
            for (const [i,g] of itens.entries()) {
                const [antes,desconto,final] = precos(g);
                const w = largura-24-medir(final,12,true);
                const empilhar = w<100;
                const nomes = quebrar(g.qtd+'x '+g.nome,empilhar?largura-12:w,12,true);
                if (empilhar) nomes.push(final);
                const detalhe = quebrar('Original '+antes+'   ·   Desconto '+desconto,largura-12,11);
                const h = 9+nomes.length*15+detalhe.length*14;
                if (!i || y+h>limite) {
                    if (i) novaPagina();
                    else reservar(60+h);
                    titulo(i?'Consumo por item (cont.)':'Consumo por item');
                    paragrafo(nota,11,false,suave,7);
                }
                if (h>limite-topo-65) {
                    paragrafo(g.qtd+'x '+g.nome,12,true);
                    paragrafo('Original '+antes+' · Desconto '+desconto+' · Final '+final,11,false,verde,8);
                    continue;
                }
                if (!(i%2)) faixa(margem,y,largura,h,'#eff6f3');
                if (!empilhar) texto(final,fim-6,y+16,12,true,verde,true);
                for (const l of nomes) {
                    texto(l,margem+6,y+16,12,true);
                    y+=15;
                }
                for (const l of detalhe) {
                    texto(l,margem+6,y+15,11,false,suave);
                    y+=14;
                }
                y+=9;
            }
            y+=10;
        }
        function resumoConsumo(c) {
            const {itens,dias,total} = agruparConsumo(c.tabela);
            const nota = total.qtd+(total.qtd===1?' unidade':' unidades')+' · '+c.tabela.linhas.length+
                (c.tabela.linhas.length===1?' lançamento':' lançamentos')+' · Valor final à direita';
            const cabecalho = ['Qtd.','Original','Desconto','Final'];
            const direita = [false,true,true,true,true];
            if (c.faltamPrecos) paragrafo('O traço indica preço incompleto. Os totais do acerto consideram os valores disponíveis.',11,false,suave);
            if (celular) {
                reservar(160);
                itensCelular(itens,nota);
            }
            else grade({subtitulo:'Consumo por item',nota,cabecalho:['Item',...cabecalho],direita,pesos:[39,8,18,18,17],
                linhas:itens.map(g=>[g.nome,String(g.qtd),...precos(g)])});
            const [antes,desconto,final] = precos(total);
            reservar(65);
            paragrafo('Total com desconto   '+final,13,true,verde,3);
            paragrafo('Original '+antes+'   ·   Desconto '+desconto,11,false,suave,14);
            const linhas = dias.map(g=>[fmt(g.data,'data'),String(g.qtd),...precos(g)]);
            if (celular) {
                // A data completa aparece no rodapé. Preserve o ano em recortes que cruzam a virada.
                const anoUnico = relatorio.f.inicio.slice(0,4)===relatorio.f.fim.slice(0,4);
                const emReais = linhas.every(l=>l.slice(2).every(v=>v==='—' || limpar(v).startsWith('R$ ')));
                const compactas = linhas.map(([dia,qtd,original,desc,fim])=>[anoUnico?dia.replace(/\/\d{4}$/,''):dia,qtd,
                    ...(emReais?[original,desc,fim].map(v=>limpar(v).replace(/^R\$ /,'')):[desc,fim])]);
                if (emReais) compactas.push(['Total',String(total.qtd),...precos(total).map(v=>limpar(v).replace(/^R\$ /,''))]);
                if (compactas.length*22.5+50<=limite-topo) reservar(compactas.length*22.5+50);
                grade({subtitulo:emReais?'Consumo por dia (R$)':'Consumo por dia',
                    cabecalho:emReais?['Data',...cabecalho]:['Data','Qtd.','Desconto','Final'],linhas:compactas,
                    direita,pesos:emReais?[17,13,23,25,22]:[24,14,31,31],pt:11.5});
                if (dias.length>1 && total.final!=null && total.final>0 && total.bruto!=null && dias.every(d=>d.final>=0)) {
                    const pico = dias.reduce((a,b)=>b.final>a.final?b:a);
                    if (dias.filter(d=>d.final===pico.final).length===1) {
                        reservar(75);
                        titulo('Dia de maior consumo');
                        paragrafo(fmt(pico.data,'data')+'   ·   '+reais(pico.final),14,true,verde);
                        paragrafo(pico.qtd+(pico.qtd===1?' unidade':' unidades')+' com desconto de '+precos(pico)[1]+'.',11,false,suave,10);
                    }
                }
            } else {
                grade({subtitulo:'Consumo por dia',cabecalho:['Data',...cabecalho],direita,pesos:[26,11,21,21,21],pt:10.5,linhas});
            }
        }

        function grafico(g) {
            if (!g.grupos.length) {
                reservar(54);
                titulo(g.titulo);
                paragrafo('Nenhum registro neste período.',11,false,suave,12);
                return;
            }
            // Uma série toda zerada cabe em uma nota, sem uma barra vazia por intervalo.
            const indices = g.series.map((_,i)=>i);
            const ativos = indices.filter(i=>g.grupos.some(a=>a.valores[i]!==0));
            const mostrar = ativos.length ? ativos : indices;
            const zeros = indices.filter(i=>!mostrar.includes(i)).map(i=>g.series[i]+' em todos os intervalos: '+fmt(0,g.tipo)+'.');
            const maximo = g.grupos.reduce((m,a)=>Math.max(m,...a.valores.map(Math.abs)),0);
            const cabecalho = [g.grupos.every(a=>/^\d{2}\//.test(a.rotulo))?'Período':'Grupo',...mostrar.map(i=>g.series[i])];
            const meses = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
            const linhas = g.grupos.map(a=>{
                const rotulo = a.rotulo.replace(/^(0[1-9]|1[0-2])\/(\d{4})$/,(_,m,ano)=>meses[Number(m)-1]+' '+ano);
                return [rotulo,...mostrar.map(i=>fmt(a.valores[i],g.tipo))];
            });
            const barras = g.grupos.map(a=>mostrar.map(i=>maximo?a.valores[i]/maximo:0));
            grade({subtitulo:g.titulo,nota:[g.nota?.replace(/([^.!?])$/,'$1.'),...zeros].filter(Boolean).join(' '),
                cabecalho,linhas,pesos:mostrar.length===2?[36,32,32]:[45,55],direita:[false,true,true],barras,paleta:g.series.length===1?[verde]:mostrar.map(i=>cores[i]),pt:celular?11.5:10.5});
            y += 1;
        }

        function fichas(t,consumo) {
            const pt = 12, passo = 15;
            function iniciar(indice) {
                titulo(t.titulo);
                paragrafo('A partir do registro '+(indice+1)+' de '+t.linhas.length,11,false,suave,8);
            }
            for (const [i,registro] of t.linhas.entries()) {
                const valores = registro.map((v,j)=>fmt(v,t.colunas[j][1]));
                const linhas = [];
                function campo(v,forte=false,cor=tinta) {
                    for (const l of quebrar(v,largura-20,pt,forte)) linhas.push({l,forte,cor});
                }
                if (consumo) {
                    const [data,pessoa,item,antes,desconto,depois] = valores;
                    campo(data+' · '+pessoa,false,suave);
                    campo(item,true);
                    campo('Original '+antes+'  ·  Desconto '+desconto,false,suave);
                    campo('Com desconto  '+depois,true,verde);
                } else {
                    t.colunas.forEach(([nome],j)=>campo(nome+': '+valores[j],j===0,j===0?verde:tinta));
                }
                const h = linhas.length*passo+14;
                if (!i) {
                    reservar(46+h);
                    iniciar(i);
                } else if (y+h>limite) {
                    novaPagina();
                    iniciar(i);
                }
                for (let j=0;j<linhas.length;) {
                    const qtd = Math.min(linhas.length-j,Math.floor((limite-y-14)/passo));
                    if (qtd<=0) throw new Error('Não foi possível ajustar o registro à página.');
                    faixa(margem,y,largura,qtd*passo+14,'#eff6f3',7);
                    linhas.slice(j,j+qtd).forEach(({l,forte,cor},k)=>texto(l,margem+10,y+18+k*passo,pt,forte,cor));
                    y += qtd*passo+18;
                    j += qtd;
                    if (j<linhas.length) {
                        novaPagina();
                        titulo(t.titulo);
                        paragrafo('Registro '+(i+1)+' · continuação',11,false,suave);
                    }
                }
            }
        }

        function tabela(t,s) {
            if (!t.linhas.length) {
                paragrafo(t.titulo+' · Nenhum registro neste período.',11,false,suave,10);
                return;
            }
            const consumo = t===s.consumo?.tabela;
            if (celular) return fichas(t,consumo);
            const linhas = t.linhas.map(r=>r.map((v,i)=>fmt(v,t.colunas[i][1])));
            const pesos = consumo ? [13,16,31,14,12,14] : t.colunas.map(([nome,tipo])=>
                tipo==='data'?1.1:tipo?1:nomesLongos.has(nome)?1.9:1.25);
            const cabecalho = consumo ? ['Data','Colaborador','Item','Original','Desc. (%)','Final'] : t.colunas.map(c=>c[0]);
            grade({subtitulo:t.titulo,cabecalho,linhas,pesos,
                direita:t.colunas.map(c=>['brl','min','percentual'].includes(c[1])),pt:10.5});
        }
        const nomesLongos = new Set(['Item','Tarefa','Observação','Fornecedor ou descrição','Venda']);
        paragrafo(relatorio.empresa,12,true,verde,5);
        paragrafo(relatorio.titulo,celular?19:23,true,tinta,5);
        paragrafo(relatorio.contexto,corpo,true,tinta,5);
        if (relatorio.cnpj) paragrafo('CNPJ '+relatorio.cnpj,10.5,false,suave,4);
        paragrafo('Gerado em '+geradoEm(relatorio),10.5,false,suave,12);
        for (const s of relatorio.secoes) {
            if (s.titulo!==relatorio.titulo) {
                reservar(155);
                titulo(s.titulo);
            }
            indicadores(s);
            if (s.consumo?.tabela.linhas.length) resumoConsumo(s.consumo);
            if (modo==='analitico') {
                if (s.tabelas.some(t=>t.linhas.length)) reservar(celular?260:125);
                for (const t of s.tabelas) tabela(t,s);
            }
            if (celular && s.consumo && s.graficos.length) reservar(530);
            if (s.acerto && s.metricas.some(m=>m.anterior!=null)) {
                reservar(144);
                const linhas = s.metricas.filter(m=>m.anterior!=null).map(m=>[m.rotulo,fmt(m.valor,m.tipo),fmt(m.anterior,m.tipo)]);
                grade({nota:'Período anterior · '+periodoComparado(relatorio),cabecalho:['Indicador','Atual','Anterior'],
                    linhas,pesos:[43,29,28],direita:[false,true,true],pt:celular?11.5:11});
            }

            for (const g of s.graficos) grafico(g);
            y += 8;
        }

        const paginas = pdf.getNumberOfPages();
        const periodo = dados().data(relatorio.f.inicio)+' a '+dados().data(relatorio.f.fim);
        for (let i=1;i<=paginas;i++) {
            pdf.setPage(i);
            faixa(margem,topo-14,largura,1.2,'#96cbbb');
            texto('Suíri Empresa',margem,topo-21,12,true,verde);
            texto(abreviacaoFormato(modo),fim,topo-21,11,true,suave,true);
            faixa(margem,limite+6,largura,0.7,'#c6d9d4');
            texto(periodo,margem,limite+22,10,false,suave);
            texto(i+' / '+paginas,fim,limite+22,10,true,verde,true);
        }
    }

    async function imprimir(relatorio,modo,nome,vigente) {
        const arquivo = documento(relatorio,modo);
        if (window.suiriAndroid) {
            if (window.suiriAndroid.imprimirDocumento && await window.suiriAndroid.imprimirDocumento(arquivo,nome,modo === 'analitico')) return;
            return pdf(relatorio,modo,nome,vigente);
        }
        const quadro = document.createElement('iframe');
        quadro.className = 'relatorios-somente-exportacao';
        quadro.setAttribute('title','Relatório para impressão');
        quadro.addEventListener('load',()=>{
            if (!vigente()) return quadro.remove();
            quadro.contentWindow.addEventListener('afterprint',()=>quadro.remove(),{once:true});
            quadro.contentWindow.print();
        },{once:true});
        quadro.srcdoc = arquivo;
        document.body.append(quadro);
    }

    const xmlTopo = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const xlsxNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const relNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const pacoteRelNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const xml = valor => esc(String(valor ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,''));
    const nomeAba = nome => nome.replace(/[\/*?\[\]:\\]/g,' ').trim().slice(0,25);
    const tiposExcel = {brl:1, data:2, percentual:3, min:4};

    function celula(valor,tipo,cabecalho) {
        if (valor == null || valor === '') return '<c/>';
        if (tipo === 'data') return `<c s="2"><v>${dados().dia(valor)+25569}</v></c>`;
        if (typeof valor === 'number' && Number.isFinite(valor)) {
            const n = tipo === 'percentual' ? valor/100 : tipo === 'brl' ? Math.round(valor*100)/100 : valor;
            return `<c s="${tiposExcel[tipo] || 0}"><v>${n}</v></c>`;
        }
        return `<c t="inlineStr"${cabecalho ? ' s="5"' : ''}><is><t xml:space="preserve">${xml(valor)}</t></is></c>`;
    }

    function letraColuna(indice) {
        let letra = '';
        for (let atual=indice; atual>0; atual=Math.floor((atual-1)/26)) letra=String.fromCharCode(65+(atual-1)%26)+letra;
        return letra;
    }

    function folha({linhas,filtro}) {
        const colunas = linhas.reduce((max,linha)=>Math.max(max,linha.length),0);
        const larguras = Array.from({length:colunas},()=>14);
        for (const linha of linhas.slice(0,80)) {
            linha.forEach(([v],i)=>{larguras[i]=Math.max(larguras[i],Math.min(44,String(v ?? '').length+3));});
        }
        const painel = filtro ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
        const colunasXml = larguras.map((largura,i)=>`<col min="${i+1}" max="${i+1}" width="${largura}" customWidth="1"/>`).join('');
        return xmlTopo + `<worksheet xmlns="${xlsxNs}">${painel}<cols>${colunasXml}</cols><sheetData>${linhas.map((linha,i)=>
            '<row r="'+(i+1)+'">'+linha.map(([v,t])=>celula(v,t,filtro && i===0)).join('')+'</row>').join('')}</sheetData>
            ${filtro && linhas.length>1 ? `<autoFilter ref="A1:${letraColuna(colunas)}${linhas.length}"/>` : ''}</worksheet>`;
    }

    const texto = (...valores) => valores.map(v=>[v]);
    function montaAbas(relatorio,modo) {
        const resumo = [
            texto(relatorio.empresa),texto(relatorio.titulo),texto(relatorio.contexto),texto('Formato',abreviacaoFormato(modo)),
            texto('Gerado em',geradoEm(relatorio)),relatorio.cnpj ? texto('CNPJ',relatorio.cnpj) : [],texto('Comparação',periodoComparado(relatorio)),[],
            texto('Seção','Indicador','Período atual','Período anterior')
        ];
        const graficos = [];
        const abas = [{nome:'Resumo',linhas:resumo},{nome:'Gráficos - dados',linhas:graficos}];
        for (const s of relatorio.secoes) {
            resumo.push(...s.metricas.map(m=>[[s.titulo],[m.rotulo],[m.valor,m.tipo],[m.anterior,m.tipo]]));
            if (s.nota) resumo.push(texto(s.titulo,s.nota));
            for (const g of s.graficos) {
                graficos.push(texto(s.titulo,g.titulo,g.nota),texto('Período ou grupo',...g.series),
                    ...g.grupos.map(um=>[[um.rotulo],...um.valores.map(v=>[v,g.tipo])]),[]);
            }
            if (modo === 'analitico') {
                for (const t of s.tabelas) {
                    abas.push({nome:nomeAba(t.titulo)+' '+abas.length,filtro:true,
                        linhas:[texto(...t.colunas.map(([r])=>r)),...t.linhas.map(l=>l.map((v,i)=>[v,t.colunas[i][1]]))]});
                }
            }
        }
        return abas;
    }

    // A planilha usa partes XML em um ZIP sem dependências de rede. Os textos são células inline.
    const tabelaCRC = Uint32Array.from({length:256},(_,n)=>{
        for (let i=0;i<8;i++) n=(n>>>1) ^ ((n&1) ? 0xEDB88320 : 0);
        return n;
    });

    function crc32(bytes) {
        let crc = 0xffffffff;
        for (const b of bytes) crc = tabelaCRC[(crc^b)&255] ^ (crc>>>8);
        return (crc^0xffffffff)>>>0;
    }

    function zip(arquivos) {
        const partes = [], diretorio = [];
        const enc = new TextEncoder();
        let offset=0, tamanhoDiretorio=0;
        const dataDos = 33;
        for (const [caminho,conteudo] of Object.entries(arquivos)) {
            const nome=enc.encode(caminho), bytes=enc.encode(conteudo), crc=crc32(bytes);
            const local=new DataView(new ArrayBuffer(30));
            local.setUint32(0,0x04034b50,true);
            local.setUint16(4,20,true);
            local.setUint16(12,dataDos,true);
            local.setUint32(14,crc,true);
            local.setUint32(18,bytes.length,true);
            local.setUint32(22,bytes.length,true);
            local.setUint16(26,nome.length,true);
            const central=new DataView(new ArrayBuffer(46));
            central.setUint32(0,0x02014b50,true);
            central.setUint16(4,20,true);
            central.setUint16(6,20,true);
            central.setUint16(14,dataDos,true);
            central.setUint32(16,crc,true);
            central.setUint32(20,bytes.length,true);
            central.setUint32(24,bytes.length,true);
            central.setUint16(28,nome.length,true);
            central.setUint32(42,offset,true);
            partes.push(local.buffer,nome,bytes);
            diretorio.push(central.buffer,nome);
            offset+=30+nome.length+bytes.length;
            tamanhoDiretorio+=46+nome.length;
        }
        const fim = new DataView(new ArrayBuffer(22));
        fim.setUint32(0,0x06054b50,true);
        fim.setUint16(8,diretorio.length/2,true);
        fim.setUint16(10,diretorio.length/2,true);
        fim.setUint32(12,tamanhoDiretorio,true);
        fim.setUint32(16,offset,true);
        return new Blob([...partes,...diretorio,fim.buffer],{type:excelMime});
    }

    function planilha(relatorio,modo) {
        const abas = montaAbas(relatorio,modo);
        const relacoes = (alvo,id,tipo) => `<Relationship Id="rId${id}" Type="${relNs}/${tipo}" Target="${alvo}"/>`;
        const relDoc = conteudo => `${xmlTopo}<Relationships xmlns="${pacoteRelNs}">${conteudo}</Relationships>`;
        const override = (alvo,tipo) => `<Override PartName="/xl/${alvo}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${tipo}+xml"/>`;
        const arquivos = {
            '[Content_Types].xml': `${xmlTopo}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
                <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
                <Default Extension="xml" ContentType="application/xml"/>
                ${override('workbook.xml','sheet.main')}${override('styles.xml','styles')}
                ${abas.map((_,i)=>override(`worksheets/sheet${i+1}.xml`,'worksheet')).join('')}</Types>`,
            '_rels/.rels': relDoc(relacoes('xl/workbook.xml',1,'officeDocument')),
            'xl/workbook.xml': `${xmlTopo}<workbook xmlns="${xlsxNs}" xmlns:r="${relNs}"><sheets>
                ${abas.map((aba,i)=>`<sheet name="${xml(aba.nome)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`,
            'xl/_rels/workbook.xml.rels': relDoc(abas.map((_,i)=>relacoes(`worksheets/sheet${i+1}.xml`,i+1,'worksheet')).join('')
                +relacoes('styles.xml',abas.length+1,'styles')),
            'xl/styles.xml': `${xmlTopo}<styleSheet xmlns="${xlsxNs}">
                <numFmts count="4"><numFmt numFmtId="164" formatCode="&quot;${window.suiriGlobal?.simbolo||'R$'}&quot; #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/>
                <numFmt numFmtId="166" formatCode="0.0%"/><numFmt numFmtId="167" formatCode="0.0 &quot;min&quot;"/></numFmts>
                <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
                <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
                <fill><patternFill patternType="solid"><fgColor rgb="FFE7EFF5"/><bgColor indexed="64"/></patternFill></fill></fills>
                <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
                <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
                <cellXfs count="6">${[0,164,165,166,167].map(id=>`<xf numFmtId="${id}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join('')}
                <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"/></cellXfs>
                <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
        };
        abas.forEach((aba,i)=>arquivos[`xl/worksheets/sheet${i+1}.xml`] = folha(aba));
        return zip(arquivos);
    }

    async function excel(relatorio,modo,nome,vigente) {
        await salvar(planilha(relatorio,modo),nome+'.xlsx',vigente);
    }

    window.suiriRelatoriosExportacao = {pdf,excel,imprimir,agruparConsumo};
})();
