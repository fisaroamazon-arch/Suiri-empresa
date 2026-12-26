// Todas as decisões de acesso e moderação são verificadas novamente pelo banco.
(() => {
    'use strict';
    const motivos = {assedio:'Assédio ou intimidação', discriminacao:'Discriminação',
        violencia:'Ameaça ou violência', privacidade:'Exposição de dados pessoais', spam:'Spam', outro:'Outro motivo'};
    const el = (tag, text) => {
        const item = document.createElement(tag);
        if (text !== undefined) item.textContent = text;
        return item;
    };
    const chave = () => usuarioAtual?.id && empresaAtualId ? usuarioAtual.id + ':' + empresaAtualId : null;
    const dlg = el('dialog');
    dlg.id = 'convivencia';
    dlg.setAttribute('aria-labelledby','convivencia-titulo');
    document.body.append(dlg);
    let sessao, revisao = 0, aceitar;
    const erro = el('p');
    erro.setAttribute('role','alert');
    const fechar = () => {
        revisao++;
        aceitar?.(false);
        aceitar = null;
        dlg.replaceChildren();
        if (dlg.open) dlg.close();
    };
    dlg.addEventListener('close', () => { if (!dlg.open) fechar(); });
    const conferir = () => {
        if (sessao !== chave()) { fechar(); throw Error('Sessão alterada'); }
    };
    const avisar = () => {
        const msg = 'Não foi possível confirmar a ação. Confira a conexão e tente novamente.';
        if (dlg.open) { erro.textContent = msg; erro.scrollIntoView({block:'nearest'}); }
        else window.mostrarToast(msg,'erro');
    };
    const rpc = async (p_acao, args = {}) => {
        const atual = chave();
        if (!atual) throw Error('Sessão indisponível');
        const {data,error} = await cliente.rpc('suiri_convivencia_v1',{p_acao,...args});
        if (atual !== chave() || error || !data) throw Error('Ação não confirmada');
        return data;
    };
    function botao(texto, acao, primario=false) {
        const b = el('button',texto);
        b.type = 'button';
        b.className = primario ? 'btn-principal' : 'btn-secundario';
        b.onclick = async () => {
            if (b.disabled) return;
            b.disabled = true;
            const seq = revisao;
            try { await acao(); }
            catch { if (seq===revisao) avisar(); }
            finally { b.disabled = false; }
        };
        return b;
    }
    function tela(titulo, ...conteudo) {
        sessao = chave();
        if (!sessao) return;
        revisao++;
        const cab = el('header'), h = el('h2', titulo);
        h.id='convivencia-titulo';
        const sair=botao('Fechar', fechar);
        sair.setAttribute('aria-label','Fechar janela');
        cab.append(h,sair);
        erro.textContent='';
        dlg.replaceChildren(cab,...conteudo,erro);
        if (!dlg.open) dlg.showModal();
        dlg.scrollTop=0;
        sair.focus();
    }
    function termos(aceito) {
        const regras = [
            'Use o mural e as mensagens para assuntos de trabalho. Respeite a equipe.',
            'São proibidos assédio, discriminação, ameaças, violência, conteúdo sexual, fraudes, spam e divulgação de dados pessoais sem autorização.',
            'Um filtro verifica o texto antes do envio. Se a mensagem for recusada, revise a redação. Denúncias continuam disponíveis mesmo quando o filtro não identifica uma ofensa.',
            'Denuncie a publicação ou a pessoa pelo menu de segurança. Quem administra a empresa pode analisar o conteúdo denunciado, ocultar avisos e suspender publicações. A pessoa denunciada não pode julgar o próprio caso.',
            'Bloquear impede mensagens diretas nos dois sentidos. Avisos coletivos e aprovações de trabalho continuam disponíveis.'
        ];
        tela('Termos de convivência',...regras.map(t=>el('p',t)),el('small',aceito?'Versão 1 • Aceite registrado':'Versão 1 • Para publicar ou enviar mensagens, leia e aceite as regras.'));
        if (aceito) return;
        dlg.append(botao('Li e aceito os termos',async()=>{
            conferir();
            const seq=revisao;
            const ok=await rpc('aceitar',{p_versao:1});
            if(seq!==revisao || !ok.aceito) return;
            aceitar?.(true);
            fechar();
        },true),botao('Agora não',fechar));
    }
    async function permitir() {
        if (dlg.open) return false;
        const id=chave();
        try {
            const estado=await rpc('estado');
            if(id!==chave() || dlg.open) return false;
            if(estado.aceito) return true;
            return await new Promise(resolve=>{aceitar=resolve; termos(false);}) && id===chave();
        } catch { avisar(); return false; }
    }
    async function contato(alvo) {
        if (!await permitir()) return false;
        try {
            const estado=await rpc('contato',{p_alvo:alvo});
            if (estado.permitido) return true;
            window.mostrarToast('O envio para esta pessoa está indisponível.','info');
        } catch { avisar(); }
        return false;
    }
    function denuncia(alvo, aviso=null) {
        const motivo = el('select'), relato = el('textarea');
        motivo.setAttribute('data-suiri-nativo','');
        motivo.setAttribute('aria-label','Motivo da denúncia');
        motivo.add(new Option('Escolha o motivo',''));
        for(const [valor,nome] of Object.entries(motivos)) motivo.add(new Option(nome,valor));
        relato.maxLength=400;
        relato.placeholder='Detalhes opcionais. Evite dados pessoais.';
        relato.setAttribute('aria-label','Detalhes da denúncia');
        tela(aviso?'Denunciar conteúdo':'Denunciar pessoa',
            el('p','A administração poderá ler seu relato e o conteúdo denunciado. A fila não exibe seu nome, mas o contexto pode identificar você.'),
            motivo,relato,botao('Enviar denúncia',async()=>{
                conferir();
                if(!motivo.value){erro.textContent='Escolha um motivo.';motivo.focus();return;}
                const seq=revisao;
                await rpc('denunciar',{p_alvo:alvo,p_aviso:aviso,p_motivo:motivo.value,p_detalhe:relato.value.trim()});
                if(seq===revisao) tela('Denúncia registrada',el('p','O relato foi registrado para análise. Para interromper mensagens diretas, use Bloquear pessoa.'),
                    botao('Ver opções de segurança',()=>pessoa(alvo)));
            },true));
    }
    function atualizar() {
        window.carregarAvisos?.();
        window.atualizarNotificacoesSuiri?.();
    }
    async function pessoa(alvo, aviso=null) {
        const seq=revisao, estado=await rpc('estado');
        if(seq!==revisao) return;
        const bloqueado=estado.bloqueados.includes(alvo);
        tela(mapaPerfis[alvo]?.nome || 'Pessoa da equipe',
            ...(aviso?[botao('Denunciar conteúdo',()=>denuncia(alvo,aviso))]:[]),
            botao('Denunciar pessoa',()=>denuncia(alvo)),
            el('p','O bloqueio impede mensagens diretas nos dois sentidos, inclusive a leitura das anteriores. Avisos coletivos continuam visíveis.'),
            botao(bloqueado?'Desbloquear pessoa':'Bloquear pessoa',async()=>{
                conferir();
                const seq=revisao;
                await rpc(bloqueado?'desbloquear':'bloquear',{p_alvo:alvo});
                if(seq!==revisao)return;
                atualizar();
                tela(bloqueado?'Pessoa desbloqueada':'Pessoa bloqueada',botao('Ver segurança',painel));
            },true));
    }
    async function fila() {
        const seq=revisao, casos=await rpc('fila');
        if(seq!==revisao) return;
        tela('Denúncias da equipe',el('p',casos.length?'Analise o caso antes de decidir. Suspender impede novos envios ao mural e por mensagem direta.':'Nenhuma denúncia pendente para você.'));
        for (const caso of casos) {
            const item=el('article');
            item.append(el('strong',caso.nome||'Perfil removido'),el('p',motivos[caso.motivo]),el('small',new Date(caso.criado_em).toLocaleString('pt-BR')));
            for(const texto of [caso.titulo,caso.mensagem,caso.detalhe]) if(texto)item.append(el('p',texto));
            for(const [acao,rotulo] of [['ocultar','Ocultar publicação'],['suspender','Suspender envios'],['manter','Encerrar sem ação']]){
                if((acao==='ocultar'&&!caso.removivel)||(acao==='suspender'&&!caso.alvo))continue;
                item.append(botao(rotulo,async()=>{
                    conferir();
                    if(!confirm(rotulo+' e encerrar a denúncia?'))return;
                    const seq=revisao;
                    await rpc(acao,{p_caso:caso.id});
                    if(seq===revisao){atualizar();await fila();}
                }));
            }
            dlg.append(item);
        }
    }
    async function painel(){
        const seq=revisao, estado=await rpc('estado');
        if(seq!==revisao)return;
        tela('Segurança e convivência',botao('Termos de convivência',()=>termos(estado.aceito)));
        if(estado.admin) dlg.append(botao('Analisar denúncias',fila));
        for(const alvo of estado.suspensos||[]) dlg.append(botao('Reativar envios de '+(mapaPerfis[alvo]?.nome||'membro'),async()=>{
            conferir();
            if(!confirm('Permitir novas publicações desta pessoa?'))return;
            const seq=revisao;
            await rpc('reativar',{p_alvo:alvo});
            if(seq===revisao) await painel();
        }));
        dlg.append(el('h3','Denunciar ou bloquear uma pessoa'));
        const busca=el('input'), lista=el('div');
        busca.type='search';
        busca.placeholder='Buscar na equipe';
        busca.setAttribute('aria-label',busca.placeholder);
        const ids=[...new Set([...estado.bloqueados,...Object.keys(mapaPerfis)])].filter(id=>id!==usuarioAtual.id);
        busca.oninput=()=>{
            lista.replaceChildren();
            for(const id of ids){
                const nome=mapaPerfis[id]?.nome||'Membro';
                if(nome.toLowerCase().includes(busca.value.toLowerCase()))lista.append(botao(nome+(estado.bloqueados.includes(id)?' • Bloqueado':''),()=>pessoa(id)));
            }
            if(!lista.childElementCount)lista.append(el('p','Nenhuma pessoa encontrada.'));
        };
        busca.oninput();
        dlg.append(busca,lista);
    }
    document.getElementById('abrir-convivencia').onclick=()=>painel().catch(avisar);
    new MutationObserver(()=>{
        if(dlg.open && (sessao!==chave()||document.getElementById('tela-app').classList.contains('oculto'))) fechar();
    }).observe(document.getElementById('tela-app'),{attributes:true,attributeFilter:['class']});
    window.suiriConvivencia={permitir,contato,fechar,adicionar(card,aviso){
        if(!aviso.criado_por || aviso.criado_por===usuarioAtual?.id)return;
        const id=chave();
        card.append(botao('Denunciar ou bloquear',()=>id===chave() && pessoa(aviso.criado_por,aviso.id)));
    }};
})();
