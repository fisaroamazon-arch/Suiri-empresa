/* 4.4.40 — preferências por identidade e componentes comuns de visualização.
   Nenhum dado de relatório ou de pessoas é persistido aqui. */
(() => {
    'use strict';
    const el=id=>document.getElementById(id);
    const contexto=()=>typeof usuarioAtual==='undefined'||!usuarioAtual?.id||!empresaAtualId?'':JSON.stringify([usuarioAtual.id,empresaAtualId]);
    const chave=area=>contexto()?'suiri:visao:v1:'+contexto()+':'+area:'';
    function ler(area){try{const k=chave(area);return k?JSON.parse(localStorage.getItem(k)||'null'):null;}catch{return null;}}
    function salvar(area,valor){try{const k=chave(area);if(k)localStorage.setItem(k,JSON.stringify(valor));}catch{}}
    const validDia=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
    const somar=(iso,n)=>new Date(Date.parse(iso+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
    function periodo(modo,hoje){
        if(!validDia(hoje))return null;
        if(modo==='hoje')return [hoje,hoje];
        if(modo==='semana')return [somar(hoje,-((new Date(hoje+'T12:00:00Z').getUTCDay()+6)%7)),hoje];
        if(modo==='mes')return [hoje.slice(0,7)+'-01',hoje];
        if(modo==='ano')return [hoje.slice(0,4)+'-01-01',hoje];
        if(modo==='anterior'){const m=hoje.slice(0,7)+'-01';const fim=somar(m,-1);return [fim.slice(0,7)+'-01',fim];}
        if(['7','30','90'].includes(String(modo)))return [somar(hoje,1-Number(modo)),hoje];
        return null;
    }
    function agruparData(data,intervalo='dia'){
        if(!validDia(data))return '';
        if(intervalo==='mes')return data.slice(0,7);
        if(intervalo==='semana')return periodo('semana',data)[0];
        return data;
    }
    function rotuloGrupo(chave,intervalo){
        if(!chave)return 'Sem data identificada';
        if(intervalo==='mes')return chave.slice(5,7)+'/'+chave.slice(0,4);
        const fmt=s=>s.split('-').reverse().join('/');
        return intervalo==='semana'?fmt(chave)+' a '+fmt(somar(chave,6)):fmt(chave);
    }
    function grupos(items,extrair,intervalo){
        const resultado=new Map();
        items.forEach((item,indice)=>{const k=agruparData(extrair(item),intervalo);if(!resultado.has(k))resultado.set(k,[]);resultado.get(k).push({item,indice});});
        return [...resultado].sort((a,b)=>b[0].localeCompare(a[0]));
    }
    const granularidade=(inicio,fim)=>{const n=(Date.parse(fim)-Date.parse(inicio))/86400000+1;return n>93?'mes':n>31?'semana':'dia';};
    const criar=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=txt;return n;};
    const botao=(txt,fn,cls='btn-secundario')=>{const b=criar('button',cls,txt);b.type='button';b.addEventListener('click',fn);return b;};
    function selecao(s){const values=Array.from(s.options).filter(o=>o.selected&&!o.disabled&&!o.hidden).map(o=>o.value);return values.length===0||values.includes('todos')?'todos':values.length===1?values[0]:values;}
    function gravarSelecao(s,v){const lista=Array.isArray(v)?v:[v];if(!s.multiple){s.value=lista[0]??'';if(s.selectedIndex<0&&s.options.length)s.selectedIndex=0;return;}for(const o of s.options)o.selected=lista.includes(o.value);if(!Array.from(s.options).some(o=>o.selected)&&s.options.length)s.selectedIndex=0;}
    /* Único painel reutilizável. Os campos de origem preservam IDs e handlers.
       Opções editadas não alteram a consulta até Aplicar. */
    const modais=new Set();
    function montarFiltros({host,campos,titulo='Filtros avançados',aplicar,permitido=()=>true}){
        if(!host||!window.HTMLDialogElement?.prototype.showModal)return null;
        const raiz=criar('div','suiri-filtros-universais');const resumo=criar('div','suiri-filtros-resumo');
        const modal=criar('dialog','suiri-filtro-dialog');modal.setAttribute('aria-label',titulo);
        const cab=criar('header','suiri-seletor-cabecalho');cab.append(criar('h2','',titulo),botao('Fechar',()=>modal.close()));
        const conteudo=criar('div','suiri-filtro-conteudo');const acoes=criar('footer','suiri-seletor-acoes');
        let draft=[],ctx='',vigia;
        const atualizar=()=>{resumo.replaceChildren();for(const c of campos){if(c.disponivel&&!c.disponivel())continue;let valores=c.el.tagName==='SELECT'?Array.from(c.el.options).filter(o=>o.selected&&!o.hidden&&o.value!==''&&o.value!=='todos'&&o.value!=='todas'):[];if(c.el.type==='checkbox'&&c.el.checked)resumo.append(criar('span','suiri-filtro-chip',c.label));else if(valores.length)resumo.append(criar('span','suiri-filtro-chip',c.label+': '+(valores.length>2?valores.length+' selecionados':valores.map(o=>o.label).join(', '))));}};
        function abrir(){
            ctx=contexto();if(!ctx||!permitido())return;conteudo.replaceChildren();draft=[];
            for(const c of campos){
                if(c.disponivel&&!c.disponivel())continue;
                const g=criar('fieldset','suiri-filtro-grupo');g.append(criar('legend','',c.label));const fonte=c.el;
                if(fonte.type==='checkbox'){const l=criar('label','suiri-filtro-check');const check=criar('input');check.type='checkbox';check.checked=fonte.checked;l.append(check,criar('span','',c.label));g.append(l);draft.push({c,check});}
                else{
                    const multi=!!c.multi;const ops=Array.from(fonte.options).filter(o=>!o.hidden&&!o.disabled);const escolhido=new Set(Array.from(fonte.options).filter(o=>o.selected).map(o=>o.value));
                    const lista=criar('div','suiri-filtro-opcoes');const rows=[];
                    for(const o of ops){
                        const l=criar(multi?'label':'button','suiri-filtro-check');const check=multi?criar('input'):l;
                        if(multi){check.type='checkbox';l.append(check,criar('span','',o.label));}
                        else{l.type='button';l.textContent=o.label;}
                        check.value=o.value;check.checked=escolhido.has(o.value);if(!multi)l.setAttribute('aria-pressed',String(check.checked));
                        rows.push({l,check,o});
                        if(multi)check.addEventListener('change',()=>{if(!check.checked)return;if(['todos','todas',''].includes(check.value))rows.forEach(r=>{if(r.check!==check)r.check.checked=false;});else rows.forEach(r=>{if(['todos','todas',''].includes(r.check.value))r.check.checked=false;});});
                        else check.addEventListener('click',()=>rows.forEach(r=>{r.check.checked=r.check===check;r.l.setAttribute('aria-pressed',String(r.check.checked));}));
                    }
                    let limite=80,termo='';
                    const normalizar=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
                    const mostrar=()=>{const filtradas=rows.filter(r=>normalizar(r.o.label).includes(termo));lista.replaceChildren(...filtradas.slice(0,limite).map(r=>r.l));if(!filtradas.length)lista.append(criar('p','status-texto','Nenhuma opção encontrada.'));if(filtradas.length>limite)lista.append(botao('Mostrar mais ('+(filtradas.length-limite)+')',()=>{limite+=80;mostrar();}));};
                    if(ops.length>7){const busca=criar('input');busca.type='search';busca.placeholder='Buscar '+c.label.toLowerCase();busca.setAttribute('aria-label',busca.placeholder);busca.addEventListener('input',()=>{termo=normalizar(busca.value);limite=80;mostrar();});g.append(busca);}
                    mostrar();
                    g.append(lista);draft.push({c,rows});
                }
                conteudo.append(g);
            }
            modal.showModal();clearInterval(vigia);vigia=setInterval(()=>{if(!modal.open||ctx!==contexto()||!permitido()){clearInterval(vigia);if(modal.open)modal.close();}},400);
        }
        function confirmar(limpar=false){
            if(ctx!==contexto()||!permitido()){modal.close();return;}
            if(!limpar&&draft.some(({c,rows})=>rows?.some(r=>r.check.checked&&!Array.from(c.el.options).some(o=>o.value===r.o.value&&!o.disabled&&!o.hidden)))){modal.close();window.mostrarToast?.('As opções mudaram. Abra os filtros novamente.','erro');return;}
            for(const {c,check,rows}of draft){
                if(c.disponivel&&!c.disponivel())continue;
                if(check)c.el.checked=limpar?!!c.padrao:check.checked;
                else{const valores=limpar?[c.padrao??c.el.options[0]?.value]:rows.filter(r=>r.check.checked).map(r=>r.o.value);gravarSelecao(c.el,valores.length?valores:[c.padrao??c.el.options[0]?.value]);}
            }
            modal.close();atualizar();aplicar?.();
        }
        acoes.append(botao('Limpar',()=>confirmar(true)),botao('Aplicar filtros',()=>confirmar(),'btn-principal'));
        modal.append(cab,conteudo,acoes);document.body.append(modal);modais.add(modal);
        raiz.append(botao('Filtros',abrir),resumo);host.append(raiz);
        for(const c of campos){if(c.multi)c.el.multiple=true;c.el.dataset.suiriNativo='';if(c.ocultar)c.ocultar.classList.add('suiri-filtro-origem');c.el.addEventListener('change',atualizar);c.el.addEventListener('input',atualizar);}
        modal.addEventListener('close',()=>{clearInterval(vigia);draft=[];conteudo.replaceChildren();});
        atualizar();return {atualizar,fechar:()=>{if(modal.open)modal.close();}};
    }
    function listaHistorico(host,items,extrair,render,intervalo='dia',tamanho=25){
        for(const [key,rows] of grupos(items,extrair,intervalo)){
            const details=criar('details','suiri-historico-grupo');details.append(criar('summary','',rotuloGrupo(key,intervalo)+' · '+rows.length+' registro(s)'));
            const corpo=criar('div','suiri-historico-itens');let indice=0;let mais;
            function carregar(){const lote=rows.slice(indice,indice+tamanho);for(const {item,indice:i}of lote)corpo.insertBefore(render(item,i),mais||null);indice+=lote.length;if(indice<rows.length){if(!mais){mais=botao('Mostrar mais',carregar);corpo.append(mais);}mais.textContent='Mostrar mais ('+(rows.length-indice)+')';}else mais?.remove();}
            details.addEventListener('toggle',()=>{if(details.open&&!indice)carregar();});details.append(corpo);host.append(details);
        }
    }
    function variacao(atual,anterior){if(!Number.isFinite(atual)||!Number.isFinite(anterior)||anterior===0)return null;return Math.round((atual-anterior)/Math.abs(anterior)*1000)/10;}
    window.suiriVisao={contexto,ler,salvar,validDia,periodo,agruparData,rotuloGrupo,grupos,granularidade,selecao,gravarSelecao,montarFiltros,listaHistorico,variacao,fecharTodos:()=>{for(const m of modais)if(m.open)m.close();}};
    const comercial=el('filtro-comercial-pessoa');
    if(comercial)montarFiltros({host:el('comercial-filtro-avancado'),campos:[{el:comercial,label:'Cliente',ocultar:comercial,padrao:''}],permitido:()=>window.podeSuiri?.('gestao'),aplicar:()=>comercial.dispatchEvent(new Event('input',{bubbles:true}))});
    for(const [id,label,perm]of [['filtro-categoria-gestao-compras','Categoria','compras'],['filtro-visualizacao-contas-gestao','Situação','contas'],['filtro-historico-colab','Funcionário','inspecao']]){
        const s=el(id);if(!s)continue;const parent=s.parentElement;const host=criar('div','suiri-filtro-atalho');parent.insertBefore(host,s);
        montarFiltros({host,campos:[{el:s,label,ocultar:s}],permitido:()=>window.podeSuiri?.(perm),aplicar:()=>s.dispatchEvent(new Event('change',{bubbles:true}))});
    }

})();
