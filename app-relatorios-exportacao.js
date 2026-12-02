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
        return new Date(relatorio.f.agora).toLocaleString('pt-BR', {dateStyle:'short',timeStyle:'short'});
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

    async function pdf(relatorio,modo,nome,vigente) {
        if (typeof html2pdf !== 'function') throw new Error('O gerador de PDF está indisponível.');
        const tabelas = relatorio.secoes.flatMap(secao=>secao.tabelas);
        const paginarRegistros = modo === 'analitico' && tabelas.reduce((n,t)=>n+t.linhas.length,0) > 120;
        const corpo = html(relatorio,modo,modo === 'analitico' && !paginarRegistros);
        const suporte = document.createElement('div');
        suporte.className = 'relatorios-somente-exportacao';
        suporte.innerHTML = `<style>${papel}</style><article class="relatorios-documento">${corpo}</article>`;
        document.body.append(suporte);
        try {
            const largura = modo === 'analitico' ? '277mm' : '190mm';
            const origem = suporte.querySelector('article');
            origem.style.width = largura;
            const opcoes = {
                margin:10, filename:nome+'.pdf', image:{type:'jpeg',quality:0.96},
                html2canvas:{scale:1.5,logging:false},
                jsPDF:{unit:'mm',format:'a4',orientation:modo === 'analitico' ? 'landscape' : 'portrait'},
                pagebreak:{mode:['css','legacy'],avoid:['tr','.relatorios-documento-grafico']}
            };
            const pdf = html2pdf().set(opcoes).from(origem);
            if (paginarRegistros) {
                const arquivo = await pdf.toPdf().get('pdf');
                for (const secao of relatorio.secoes) {
                    for (const tabela of secao.tabelas) {
                        for (let i=0;i<tabela.linhas.length;i+=60) {
                            if (!vigente()) return;
                            origem.innerHTML = '<h2>'+esc(secao.titulo)+'</h2>'+registrosHtml(tabela,tabela.linhas.slice(i,i+60));
                            const canvas = await html2pdf().set(opcoes).from(origem).toCanvas().get('canvas');
                            adicionarPaginas(arquivo,canvas,opcoes.margin);
                        }
                    }
                }
                await salvar(arquivo.output('blob'),nome+'.pdf',vigente);
            } else {
                await salvar(await pdf.outputPdf('blob'),nome+'.pdf',vigente);
            }
        } finally {
            suporte.remove();
        }
    }

    function adicionarPaginas(pdf,canvas,margem) {
        const pagina = pdf.internal.pageSize;
        const largura = pagina.getWidth()-2*margem;
        const altura = pagina.getHeight()-2*margem;
        const pixelsPorPagina = Math.floor(canvas.width * altura / largura);
        if (!pixelsPorPagina || !canvas.height) throw new Error('Não foi possível renderizar uma página do relatório.');
        const parte = document.createElement('canvas');
        parte.width = canvas.width;
        for (let topo=0;topo<canvas.height;topo+=pixelsPorPagina) {
            parte.height = Math.min(pixelsPorPagina,canvas.height-topo);
            const ctx = parte.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0,0,parte.width,parte.height);
            ctx.drawImage(canvas,0,topo,canvas.width,parte.height,0,0,parte.width,parte.height);
            pdf.addPage();
            pdf.addImage(parte.toDataURL('image/jpeg',0.96),'JPEG',margem,margem,largura,parte.height*largura/parte.width);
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
            texto('Gerado em',geradoEm(relatorio)),texto('CNPJ',relatorio.cnpj),texto('Comparação',periodoComparado(relatorio)),[],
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
                <numFmts count="4"><numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/>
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

    window.suiriRelatoriosExportacao = {pdf,excel,imprimir};
})();
