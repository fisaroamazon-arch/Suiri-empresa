/* Interface comum de seleção do Suíri. O select nativo continua como fonte de verdade:
   nomes, valores, formulários, validação, opções dinâmicas e eventos permanecem intactos. */
(() => {
    'use strict';
    if (!window.HTMLDialogElement?.prototype.showModal || !window.MutationObserver) return;
    const criar=(tag,classe,texto)=>{const e=document.createElement(tag);if(classe)e.className=classe;if(texto!=null)e.textContent=texto;return e;};
    const tituloPorId={
        'tema-interface':'Modo de cor','suiri-tema':'Modo de cor',
        'select-inspecionar-colab':'Selecionar funcionário','suiri-config-colaborador':'Selecionar funcionário',
        'select-funcionario':'Destinatário da missão','select-func-vale':'Funcionário do vale','select-func-compra':'Funcionário do consumo',
        'filtro-historico-colab':'Filtrar funcionário','filtro-func-relatorio':'Filtrar funcionário',
        'select-categoria':'Rotina da missão','select-prioridade':'Prioridade da missão','select-setor-tarefa':'Setor da missão',
        'select-intervalo-reinicio':'Intervalo de recorrência','select-setor-aviso':'Destinatários do aviso',
        'select-categoria-pedido':'Categoria do produto','select-conta-categoria-gestao':'Categoria da conta',
        'select-conta-tipo-gestao':'Tipo da conta','select-inspecao-tipo-contrato':'Tipo de contrato',
        'select-status-presenca-inspecao':'Situação de presença','select-ajuste-ponto-status':'Situação do ponto',
        'admin-select-novo-setor':'Setor','suiri-cargo-personalizado':'Nome do cargo','tipo-relatorio':'Tipo de relatório',
        'relatorios-formato':'Formato do relatório','filtro-setor-relatorio':'Setor','filtro-categoria-relatorio':'Categoria',
        'filtro-categoria-gestao-compras':'Categoria de compras','filtro-visualizacao-contas-gestao':'Situação das contas',
        'suiri-central-periodo':'Período','suiri-modelo-empresa':'Segmento da empresa','onboarding-modelo-empresa':'Segmento da empresa',
        'contato-categoria-fornecedor':'Categoria do fornecedor','comercial-situacao':'Situação das vendas',
        'filtro-comercial-pessoa':'Cliente','contato-filtro':'Tipo de cadastro'
    };
    const normalizar=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
    const textoOpcao=o=>o?.label||o?.textContent?.trim()||'';
    const impedida=o=>o.disabled||o.closest('optgroup')?.disabled;
    const invisivel=o=>o.hidden||o.closest('optgroup')?.hidden;
    const contexto=()=>JSON.stringify([
        typeof usuarioAtual==='undefined'?null:usuarioAtual?.id||null,
        typeof empresaAtualId==='undefined'?null:empresaAtualId||null
    ]);
    function titulo(s){
        const aria=s.getAttribute('aria-label');
        if(tituloPorId[s.id])return tituloPorId[s.id];
        if(aria?.trim())return aria.trim();
        const ids=s.getAttribute('aria-labelledby')?.split(/\s+/)||[];
        const rotulo=ids.map(id=>document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(' ');
        if(rotulo)return rotulo;
        const label=s.labels?.[0];
        if(label){
            const copia=label.cloneNode(true);
            copia.querySelectorAll('select,.suiri-select-trigger,input,button').forEach(e=>e.remove());
            const texto=copia.textContent.trim().replace(/\s+/g,' ');
            if(texto)return texto;
        }
        return 'Selecionar opção';
    }
    const podeMostrar=s=>s.isConnected&&!s.hidden&&!s.classList.contains('oculto')&&!s.classList.contains('suiri-sem-acesso')&&s.style.display!=='none';
    function disponivel(s){
        return podeMostrar(s)&&!s.matches(':disabled')&&!s.closest('[hidden],.oculto,.suiri-sem-acesso,[inert],dialog:not([open])')&&
            !s.closest('details:not([open])');
    }

    const modal=criar('dialog','suiri-seletor-modal');
    modal.id='suiri-seletor-modal';
    modal.setAttribute('aria-labelledby','suiri-seletor-titulo');
    modal.innerHTML='<div class="suiri-seletor-cabecalho"><h2 id="suiri-seletor-titulo"></h2><button type="button" class="suiri-seletor-fechar" aria-label="Fechar seleção">×</button></div>'+
        '<p class="suiri-seletor-instrucao" id="suiri-seletor-instrucao"></p>'+
        '<label class="suiri-seletor-busca" hidden><span class="sr-only">Buscar opção</span><input type="search" placeholder="Buscar opção…" autocomplete="off"></label>'+
        '<div class="suiri-seletor-lista" aria-label="Opções disponíveis"></div><p class="suiri-seletor-contagem" role="status"></p>'+
        '<div class="suiri-seletor-acoes"><button type="button" class="suiri-seletor-cancelar">Cancelar</button><button type="button" class="suiri-seletor-aplicar" hidden>Aplicar seleção</button></div>';
    document.body.append(modal);
    const cab=modal.querySelector('h2'), instrucao=modal.querySelector('.suiri-seletor-instrucao'),
        buscar=modal.querySelector('input'), lista=modal.querySelector('.suiri-seletor-lista'),
        contagem=modal.querySelector('.suiri-seletor-contagem'), aplicar=modal.querySelector('.suiri-seletor-aplicar');
    let ativo=null, agendado=false;
    const registros=new Map();
    const atualizarTexto=(n,t)=>{if(n.textContent!==t)n.textContent=t;};
    const estiloLayout=['flex','flex-grow','flex-shrink','flex-basis','width','max-width','min-width','margin','margin-top','margin-bottom','margin-left','margin-right','align-self','grid-column','grid-row'];
    function sincronizar(s,r){
        if(!s.isConnected){r.botao.remove();registros.delete(s);return;}
        if(r.botao.parentNode!==s.parentNode||s.nextElementSibling!==r.botao)s.after(r.botao);
        const escolhidas=Array.from(s.options).filter(o=>o.selected), multi=s.multiple;
        const nome=titulo(s);
        const selecionado=multi?(escolhidas.length?(escolhidas.length===1?textoOpcao(escolhidas[0]):escolhidas.length+' selecionados'):'Selecionar opções'):
            (textoOpcao(escolhidas[0])||'Selecionar opção');
        atualizarTexto(r.valor,selecionado);
        const aria=nome+(s.required?' (obrigatório)':'')+': '+selecionado;
        if(r.botao.getAttribute('aria-label')!==aria)r.botao.setAttribute('aria-label',aria);
        r.botao.disabled=s.matches(':disabled');
        r.botao.hidden=!podeMostrar(s);
        if(s.validity.valid)r.botao.removeAttribute('aria-invalid');
        const estilo=s.getAttribute('style')||'';
        if(r.estilo!==estilo){
            r.estilo=estilo;
            for(const prop of estiloLayout){
                const v=s.style.getPropertyValue(prop);
                if(v)r.botao.style.setProperty(prop,v);else r.botao.style.removeProperty(prop);
            }
        }
    }
    function preparar(s){
        if(registros.has(s)||s.matches('[data-suiri-nativo]')||modal.contains(s)||!s.isConnected)return;
        const botao=criar('button','suiri-select-trigger'), valor=criar('span','suiri-select-valor');
        const icone=criar('span','suiri-select-seta');icone.setAttribute('aria-hidden','true');
        botao.type='button';botao.setAttribute('aria-haspopup','dialog');botao.setAttribute('aria-controls',modal.id);
        botao.setAttribute('aria-expanded','false');
        botao.append(valor,icone);
        const r={botao,valor,estilo:null};registros.set(s,r);
        s.after(botao);s.classList.add('suiri-select-nativo');s.tabIndex=-1;s.setAttribute('aria-hidden','true');
        botao.addEventListener('click',()=>abrir(s));
        s.addEventListener('focus',()=>{if(disponivel(s))botao.focus({preventScroll:true});});
        s.addEventListener('invalid',e=>{if(!disponivel(s))return;e.preventDefault();botao.setAttribute('aria-invalid','true');botao.focus();abrir(s,true);});
        sincronizar(s,r);
    }
    function opcoesAtuais(s){return Array.from(s.options).filter(o=>!invisivel(o));}
    function selecaoOriginal(s){return Array.from(s.options).filter(o=>o.selected);}
    function identidadeValida(){return ativo&&ativo.ctx===contexto()&&disponivel(ativo.s)&&ativo.multi===ativo.s.multiple;}
    function restaurar(a){a?.r.botao.setAttribute('aria-expanded','false');if(a&&disponivel(a.s))a.r.botao.focus({preventScroll:true});}
    function encerrar(restaurarFoco=true){
        const a=ativo;ativo=null;
        if(modal.open)modal.close();
        lista.replaceChildren();buscar.value='';contagem.textContent='';
        if(restaurarFoco)restaurar(a);else a?.r.botao.setAttribute('aria-expanded','false');
    }
    function abrir(s,invalido=false){
        if(!disponivel(s))return;
        if(ativo)encerrar(false);
        const r=registros.get(s);if(!r)return;
        sincronizar(s,r);
        const nome=titulo(s), itens=opcoesAtuais(s);
        ativo={s,r,ctx:contexto(),multi:s.multiple,orig:selecaoOriginal(s),rascunho:new Set(selecaoOriginal(s)),limite:80,invalidado:invalido};
        cab.textContent=nome;
        instrucao.textContent=invalido?'Escolha uma opção válida para continuar.':s.multiple?'Marque as opções desejadas e aplique.':'Toque na opção desejada.';
        buscar.value='';buscar.closest('label').hidden=itens.length<7&&!/funcionário|cliente|destinatário/i.test(nome);
        aplicar.hidden=!s.multiple;
        r.botao.setAttribute('aria-expanded','true');
        renderizar();
        try{modal.showModal();}catch{encerrar(false);return;}
        // Não abre o teclado do aparelho automaticamente; a busca recebe foco apenas quando tocada.
        modal.querySelector('.suiri-seletor-fechar').focus({preventScroll:true});
    }
    function confirmar(escolha){
        if(!identidadeValida()){encerrar(false);return;}
        if(ativosMudaram(ativo)){encerrar();return;}
        const {s,multi,rascunho}=ativo;
        const atuais=Array.from(s.options),antes=selecaoOriginal(s);
        if(multi){
            for(const o of atuais){if(!impedida(o)&&!invisivel(o))o.selected=rascunho.has(o);}
        }else{
            if(!atuais.includes(escolha)||impedida(escolha)||invisivel(escolha)){renderizar();return;}
            s.selectedIndex=atuais.indexOf(escolha);
        }
        const depois=selecaoOriginal(s), mudou=antes.length!==depois.length||antes.some((o,i)=>o!==depois[i]);
        encerrar();
        const r=registros.get(s);if(r)sincronizar(s,r);
        if(mudou){
            s.dispatchEvent(new Event('input',{bubbles:true}));
            s.dispatchEvent(new Event('change',{bubbles:true}));
        }
    }
    function ativosMudaram(a){
        const atuais=selecaoOriginal(a.s);
        return atuais.length!==a.orig.length||atuais.some((o,i)=>o!==a.orig[i]);
    }
    function rotular(row,op,a){
        let texto=textoOpcao(op),descricao='';
        // Os nomes de funcionários já chegam como "Nome (Cargo · Setor)".
        if(/funcionário|destinatário/i.test(titulo(a.s))){
            const i=texto.indexOf(' (');
            if(i>0&&texto.endsWith(')')){descricao=texto.slice(i+2,-1);texto=texto.slice(0,i);}
        }
        const bloco=criar('span','suiri-seletor-rotulo');
        bloco.append(criar('span','suiri-seletor-nome',texto||'Sem seleção'));
        if(descricao)bloco.append(criar('small','suiri-seletor-descricao',descricao));
        row.append(bloco);
    }
    function renderizar(){
        if(!ativo)return;
        const a=ativo, q=normalizar(buscar.value.trim()), opcoes=opcoesAtuais(a.s).filter(o=>normalizar(textoOpcao(o)+' '+(o.closest('optgroup')?.label||'')).includes(q));
        const escolhidas=a.multi?a.rascunho:new Set(selecaoOriginal(a.s));
        lista.replaceChildren();
        let grupoAnterior=null;
        if(!opcoes.length)lista.append(criar('p','suiri-seletor-vazio','Nenhuma opção encontrada.'));
        for(const op of opcoes.slice(0,a.limite)){
            const grupo=op.closest('optgroup');
            if(grupo!==grupoAnterior&&grupo)lista.append(criar('p','suiri-seletor-grupo',grupo.label));
            grupoAnterior=grupo;
            const marcada=escolhidas.has(op), disabled=Boolean(impedida(op));
            if(a.multi){
                const row=criar('label','suiri-seletor-opcao');
                const check=criar('input');check.type='checkbox';check.checked=marcada;check.disabled=disabled;
                row.classList.toggle('selecionada',marcada);
                row.append(check);rotular(row,op,a);
                check.addEventListener('change',()=>{
                    if(!ativo||ativo!==a)return;
                    check.checked?a.rascunho.add(op):a.rascunho.delete(op);
                    row.classList.toggle('selecionada',check.checked);atualizarRodape(a,opcoes.length);
                });
                lista.append(row);
            }else{
                const row=criar('button','suiri-seletor-opcao');row.type='button';row.disabled=disabled;
                row.classList.toggle('selecionada',marcada);row.setAttribute('aria-pressed',String(marcada));
                rotular(row,op,a);
                if(marcada){const marca=criar('span','suiri-seletor-marca','✓');marca.setAttribute('aria-hidden','true');row.append(marca);}
                row.addEventListener('click',()=>confirmar(op));lista.append(row);
            }
        }
        if(opcoes.length>a.limite){const mais=criar('button','suiri-seletor-mais','Mostrar mais opções');mais.type='button';mais.addEventListener('click',()=>{a.limite+=80;renderizar();});lista.append(mais);}
        atualizarRodape(a,opcoes.length);
    }
    function atualizarRodape(a,total){
        contagem.textContent=a.multi?a.rascunho.size+' selecionado(s)':'';
        aplicar.disabled=a.s.required&&!a.rascunho.size;
        if(total>a.limite)contagem.textContent+=(a.multi?' · ':'')+'Mostrando '+a.limite+' de '+total+' opções';
    }
    buscar.addEventListener('input',()=>{if(ativo){ativo.limite=80;renderizar();}});
    aplicar.addEventListener('click',()=>confirmar());
    modal.querySelector('.suiri-seletor-cancelar').addEventListener('click',()=>encerrar());
    modal.querySelector('.suiri-seletor-fechar').addEventListener('click',()=>encerrar());
    modal.addEventListener('cancel',e=>{if(ativo){e.preventDefault();encerrar();}});
    modal.addEventListener('close',()=>{if(ativo&&!modal.open)encerrar();});
    modal.addEventListener('click',e=>{if(e.target===modal){const b=modal.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)encerrar();}});
    // Labels com "for" e rótulos envolventes também acionam o componente.
    document.addEventListener('click',e=>{
        if(e.target.closest?.('button,input,textarea,a,select,summary'))return;
        const s=e.target.closest?.('label')?.control;
        if(registros.has(s)&&disponivel(s)){e.preventDefault();abrir(s);}
    });
    function resumo(n){
        if(n.parentElement?.tagName!=='DETAILS')return;
        if(!n.hasAttribute('data-suiri-expansao'))n.dataset.suiriExpansao=n.parentElement.classList.contains('linha-tempo-expansivel')?'cartao':'botao';
        n.setAttribute('aria-expanded',String(n.parentElement.open));
    }
    function descobrir(no){
        if(no.nodeType!==1||modal.contains(no))return;
        if(no.matches('select'))preparar(no);
        if(no.matches('summary'))resumo(no);
        no.querySelectorAll('select').forEach(preparar);
        no.querySelectorAll('summary').forEach(resumo);
    }
    function agendar(){
        if(agendado)return;
        agendado=true;setTimeout(()=>{agendado=false;for(const [s,r] of registros)sincronizar(s,r);if(ativo&&(!identidadeValida()||ativosMudaram(ativo)))encerrar(false);},0);
    }
    const observer=new MutationObserver(records=>{
        let atualizar=false, atualizarModal=false;
        for(const rec of records){
            const n=rec.target.nodeType===1?rec.target:rec.target.parentElement;
            if(!n||modal.contains(n)||n.closest?.('.suiri-select-trigger'))continue;
            if(rec.type==='childList'){
                rec.addedNodes.forEach(descobrir);
                if(rec.addedNodes.length||rec.removedNodes.length)atualizar=true;
            }else if(rec.type==='characterData'&&n.closest('select')){atualizar=true;
            }else if(['SELECT','OPTION','OPTGROUP','FIELDSET','DETAILS','DIALOG','LABEL'].includes(n.tagName)||rec.attributeName==='hidden'||rec.attributeName==='class'||rec.attributeName==='style'){
                if(n.tagName==='DETAILS'&&rec.attributeName==='open')n.querySelector(':scope > summary')&&resumo(n.querySelector(':scope > summary'));
                atualizar=true;
            }
            if(ativo&&(n===ativo.s||ativo.s.contains(n)))atualizarModal=true;
        }
        if(ativo&&atualizarModal){if(!identidadeValida()||ativosMudaram(ativo))encerrar(false);else renderizar();}
        if(atualizar)agendar();
    });
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','hidden','disabled','style','open','selected','multiple','label','aria-label','aria-labelledby','required','inert']});
    descobrir(document.body);
    document.addEventListener('input',agendar);document.addEventListener('change',agendar);
    document.addEventListener('reset',()=>setTimeout(agendar,0));document.addEventListener('focusin',agendar);
    // Atribuições JS a .value ou .selectedIndex não emitem eventos nativos.
    // Uma verificação leve também mantém a apresentação em sincronia após essas alterações.
    setInterval(()=>{if(!document.hidden)agendar();},500);
    window.suiriSeletores={atualizar:()=>{descobrir(document.body);agendar();},fechar:()=>encerrar(false)};
})();
