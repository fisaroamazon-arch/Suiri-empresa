"""Exportação financeira com o html2pdf distribuído, usando somente dados sintéticos."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

html = Path('index.html').read_text()
inicio = html.index('<main id="conteudo-relatorios"')
fim = html.index('</dialog>', html.index('<dialog id="relatorios-resumo-whatsapp"')) + 9
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.environ['CHROME_BIN'], args=['--no-sandbox'])
    for largura, layout in [(390, 'celular'), (1280, 'computador')]:
        tab = b.new_page(viewport={'width': largura, 'height': 840})
        erros = []
        tab.on('pageerror', lambda e: erros.append(str(e)))
        tab.set_content('<html><body>'+html[inicio:fim]+'</body></html>')
        tab.evaluate("""() => Object.assign(window, {
            usuarioAtual:{id:'a'}, perfilAtual:{is_admin:true}, empresaAtualId:'e',
            esc: String, podeSuiri:()=>true, mostrarToast:()=>{},
            mapaPerfis:{a:{salario_base:100}}, obterNomeColaborador:()=> 'Teste'
        }) && true""")
        for arq in ['vendor/html2pdf.bundle.min.js', 'app-visao.js', 'app-relatorios-dados.js',
                    'app-relatorios-exportacao.js', 'app-relatorios.js']:
            tab.add_script_tag(path=arq)
        assert not erros, erros
        assert tab.input_value('#relatorios-pdf-layout') == layout
        for modo in ['resumido','analitico']:
            tamanho = tab.evaluate("""async ([modo,layout]) => {
                const f={inicio:'2026-01-01',fim:'2026-01-31',agora:0,pessoa:'a',tipo:'financeiro'};
                const secoes=suiriRelatoriosDados.montarRelatorio(f,{ponto:[],vales:[],consumos:[
                  {perfil_id:'a',data_compra:'2026-01-10',descricao_item:'2x Chá',valor_unitario:10,valor_final:8}
                ]});
                let n=0;
                window.suiriAndroid={salvarArquivo: async blob=>{
                    if ((await blob.slice(0,5).text())!=='%PDF-') throw Error('PDF inválido');
                    n=blob.size;
                    return true;
                }};
                await suiriRelatoriosExportacao.pdf({f,secoes,empresa:'Teste',contexto:'Teste',
                    titulo:secoes[0].titulo},modo,'teste',()=>true,layout);
                return n;
            }""", [modo,layout])
            assert tamanho>1000 and not erros, (tamanho,erros)
        tab.close()
    b.close()
