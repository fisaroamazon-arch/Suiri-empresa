(() => {
    const el = id => document.getElementById(id);
    const chave = 'suiri-convite-equipe';
    const formatoToken = /^[0-9a-f]{64}$/;
    const login = el('tela-login');
    const formulario = el('form-login');
    const mensagem = el('suiri-convite-info');
    const verificarEmail = el('suiri-convite-verificar');
    let token = null;

    function enderecoSite() {
        const url = new URL(window.suiriConfig?.siteAuth || window.suiriAndroid?.site || './', location.href);
        url.hash = '';
        url.search = '';
        return url;
    }

    function exibirRecepcao(conta) {
        el('abertura-suiri').classList.add('oculto');
        el('tela-app').classList.add('oculto');
        login.classList.remove('oculto');
        el('suiri-convite-receber').hidden = !token;
        el('suiri-convite-conta').hidden = !conta;
        verificarEmail.hidden = true;
        formulario.hidden = !!conta;
        for (const id of ['link-alternar-modo', 'link-esqueci-senha']) el(id).hidden = !!conta;
        el('vinculo-pendente').classList.add('oculto');
        el('msg-erro').classList.add('oculto');
        el('suiri-convite-usuario').textContent = conta ? 'Conta em uso: ' + (conta.email || '') : '';
    }

    async function consultarConvite() {
        const atual = token;
        if (!atual || !cliente) return;
        const {data, error} = await cliente.rpc('suiri_ver_convite_v1', {p_token: atual});
        if (atual !== token) return;
        mensagem.textContent = error
            ? 'Não foi possível verificar o convite. Confira a conexão e recarregue a página.'
            : data
                ? 'Você recebeu um convite para ' + data + '. Use o e-mail informado por quem convidou você.'
                : 'Este convite está indisponível. Se você já o aceitou, entre usando seu e-mail e senha.';
    }

    function iniciar() {
        // A confirmação de e-mail do Supabase também pode usar o fragmento. Preserve esse retorno.
        const link = location.hash.match(/^#convite=(.*)$/);
        if (link) history.replaceState(null, '', location.pathname + location.search);
        try {
            if (link) {
                if (formatoToken.test(link[1])) localStorage.setItem(chave, link[1]);
                else localStorage.removeItem(chave);
            }
            const guardado = localStorage.getItem(chave);
            token = formatoToken.test(guardado || '') ? guardado : null;
        } catch {
            token = formatoToken.test(link?.[1] || '') ? link[1] : null;
        }
        if (link && !token) {
            el('suiri-convite-receber').hidden = false;
            mensagem.textContent = 'Este link de convite é inválido. Peça um novo link à empresa.';
            return;
        }
        if (!token) return;
        exibirRecepcao(null);
        if (link && !modoCadastro) window.alternarModoCadastro();
        void consultarConvite();
    }

    function sairDoConvite() {
        token = null;
        try { localStorage.removeItem(chave); } catch { /* o link pode ser aberto em um navegador sem armazenamento */ }
        exibirRecepcao(null);
        if (modoCadastro) window.alternarModoCadastro();
    }

    async function cadastrar({email, senha, nome}) {
        const botao = el('btn-entrar');
        const atual = token;
        window.cadastroEmAndamento = true;
        botao.disabled = true;
        try {
            const {data, error} = await cliente.rpc('suiri_ver_convite_v1', {p_token: atual, p_email: email});
            if (token !== atual) return;
            if (error || !data) throw new Error('Confira se você usou o e-mail convidado e se o link ainda vale.');
            const resposta = await cliente.auth.signUp({
                email, password: senha, options: {emailRedirectTo: enderecoSite().href, data: {nome}}
            });
            if (resposta.error) throw resposta.error;
            if (!resposta.data?.user || resposta.data.user.identities?.length === 0) {
                throw new Error('Este e-mail já pode estar cadastrado. Entre com sua senha ou use a recuperação de conta.');
            }
            if (resposta.data.session) {
                usuarioAtual = resposta.data.user;
                await window.iniciarApp();
            } else {
                if (modoCadastro) window.alternarModoCadastro();
                el('senha').value = '';
                mensagem.textContent = 'Confirme seu e-mail. Em seguida, volte a este link e entre para aceitar o convite.';
            }
        } catch (erro) {
            if (token === atual) mensagem.textContent = erro.message || 'Não foi possível criar a conta.';
        } finally {
            botao.disabled = false;
            window.cadastroEmAndamento = false;
        }
    }

    el('suiri-convite-aceitar').addEventListener('click', async evento => {
        if (!usuarioAtual || !token) return;
        const botao = evento.currentTarget;
        const atual = token;
        const uid = usuarioAtual.id;
        botao.disabled = true;
        try {
            const {data, error} = await cliente.rpc('suiri_aceitar_convite_v1', {p_token: atual});
            if (token !== atual || usuarioAtual?.id !== uid) return;
            if (error?.details === 'SUIRI_EMAIL_CONVITE') {
                verificarEmail.hidden = false;
                mensagem.textContent = 'Confirme seu e-mail para aceitar o convite.';
                verificarEmail.focus();
                return;
            }
            if (error || !data?.empresa_id) throw error || new Error('Não foi possível aceitar o convite.');
            sairDoConvite();
            await window.iniciarApp();
        } catch (erro) {
            if (token === atual && usuarioAtual?.id === uid) mensagem.textContent = erro.message || 'Não foi possível aceitar o convite.';
        } finally { botao.disabled = false; }
    });
    verificarEmail.addEventListener('click', async () => {
        const atual = token;
        const uid = usuarioAtual?.id;
        const email = usuarioAtual?.email;
        const aindaAtual = () => token === atual && usuarioAtual?.id === uid;
        if (!atual || !email || !uid) return;
        verificarEmail.disabled = true;
        try {
            const convite = await cliente.rpc('suiri_ver_convite_v1', {p_token: atual, p_email: email});
            if (!aindaAtual()) return;
            if (convite.error || !convite.data) throw new Error('O convite precisa estar válido para o e-mail da sua conta.');
            const {error} = await cliente.auth.signInWithOtp({
                email, options: {shouldCreateUser: false, emailRedirectTo: enderecoSite().href}
            });
            if (error) throw new Error('Não foi possível enviar a confirmação. Aguarde um pouco e tente novamente.');
            if (aindaAtual()) mensagem.textContent = 'Abra o link enviado ao seu e-mail neste navegador. Depois volte ao convite e toque em Aceitar.';
        } catch (erro) {
            if (aindaAtual()) mensagem.textContent = erro.message;
        } finally { verificarEmail.disabled = false; }
    });
    el('suiri-convite-sair').addEventListener('click', async () => {
        sairDoConvite();
        if (usuarioAtual) await window.iniciarApp();
    });
    el('suiri-convite-trocar').addEventListener('click', async () => {
        // Mantém a seleção do convite ao trocar a conta no mesmo navegador.
        if (modoCadastro) window.alternarModoCadastro();
        await window.fazerLogoff();
    });

    const grupoConvites = el('suiri-config-convites');
    const gerenciar = document.createElement('section');
    gerenciar.className = 'suiri-convites-admin';
    gerenciar.hidden = true;
    gerenciar.innerHTML = `
        <form class="suiri-form">
            <label>E-mail do convidado<input type="email" name="email" maxlength="254" required></label>
            <p>O link vale por sete dias. Ao aceitar, a pessoa entra como funcionário.</p>
            <button type="submit" class="btn-principal">Gerar link de convite</button>
        </form>
        <div class="suiri-convite-link" hidden>
            <label>Link para compartilhar<input type="url" readonly></label>
            <button type="button" class="btn-secundario" data-copiar-convite>Copiar link</button>
        </div>
        <p role="status"></p>
        <ul aria-label="Convites pendentes"></ul>`;
    grupoConvites.querySelector('.suiri-config-corpo').append(gerenciar);
    const adminForm = gerenciar.querySelector('form');
    const linkBox = gerenciar.querySelector('.suiri-convite-link');
    const linkCampo = linkBox.querySelector('input');
    const status = gerenciar.querySelector('[role="status"]');
    const lista = gerenciar.querySelector('ul');
    const horario = new Intl.DateTimeFormat('pt-BR', {dateStyle: 'short', timeStyle: 'short'});
    let identidadeAdmin = null;

    function sessaoAdmin() {
        return perfilAtual?.is_admin && usuarioAtual && empresaAtualId != null ? usuarioAtual.id + ':' + empresaAtualId : null;
    }

    const pedidos = document.createElement('section');
    pedidos.id='suiri-pedidos-equipe';
    pedidos.className='suiri-convites-admin suiri-pedidos-equipe';
    pedidos.hidden=true;
    pedidos.innerHTML=`<h3>Solicitações de entrada</h3>
      <p role="status" aria-live="polite"></p>
      <button type="button" class="btn-secundario" data-atualizar-pedidos>Atualizar solicitações</button>
      <div data-lista-pedidos></div>`;
    el('equipe-secoes').after(pedidos);
    const pedidoStatus=pedidos.querySelector('[role=status]');
    const pedidoLista=pedidos.querySelector('[data-lista-pedidos]');
    const pedidoAtualizar=pedidos.querySelector('[data-atualizar-pedidos]');
    let pedidoConsulta=0, pedidoOcupado=false, pedidoCarregando=false, pedidoTimer=null;
    pedidoAtualizar.onclick=()=>void atualizarPedidos(sessaoAdmin());
    // Os dois campos usam a mesma resposta autenticada e nunca persistem o
    // código no aparelho, que pode ser compartilhado por várias empresas.
    const campoCodigo = () => {
        const area=document.createElement('section');
        area.className='suiri-codigo-empresa';
        area.hidden=true;
        area.innerHTML=`
            <label>Código da empresa<input type="text" readonly autocomplete="off" spellcheck="false"></label>
            <button type="button" class="btn-secundario">Copiar código</button>
            <small role="status" aria-live="polite"></small>`;
        const entrada=area.querySelector('input'), botao=area.querySelector('button'), aviso=area.querySelector('small');
        botao.onclick=async()=>{
            const id=sessaoAdmin(), valor=entrada.value;
            if(!id || id!==identidadeAdmin)return;
            if(!valor){void buscarCodigo(id);return}
            try{
                await navigator.clipboard.writeText(valor);
                if(id===sessaoAdmin() && entrada.value===valor)aviso.textContent='Código copiado.';
            }catch{
                if(id!==sessaoAdmin() || entrada.value!==valor)return;
                entrada.focus();entrada.select();entrada.setSelectionRange(0,valor.length);
                aviso.textContent='Toque e segure para copiar o código selecionado.';
            }
        };
        return {area,entrada,botao,aviso};
    };
    const principal=campoCodigo(), secundario=campoCodigo();
    el('conteudo-minha-empresa').querySelector('.cartao-geral h2').after(principal.area);
    gerenciar.prepend(secundario.area);
    let sequencia=0;
    function mostrarCodigo(valor='', estado=''){
        for(const {area,entrada,botao,aviso} of [principal,secundario]){
            area.hidden=!estado && !valor;
            entrada.value=valor;
            entrada.placeholder=estado==='carregando'?'Consultando…':'Indisponível';
            botao.disabled=estado==='carregando';
            botao.textContent=valor?'Copiar código':'Tentar novamente';
            aviso.textContent=valor?'A equipe usa este código para solicitar acesso.':estado==='erro'?'Não foi possível carregar o código.':'';
        }
    }
    async function buscarCodigo(id){
        const seq=++sequencia;
        mostrarCodigo('','carregando');
        try{
            const {data,error}=await cliente.rpc('suiri_entrada_equipe_v1',{acao:'codigo'});
            if(seq!==sequencia || id!==sessaoAdmin())return;
            if(error || !/^SUI-[0-9A-F]{4}-[0-9A-F]{6}$/.test(data?.codigo))throw Error();
            mostrarCodigo(data.codigo);
        }catch{if(seq===sequencia && id===sessaoAdmin())mostrarCodigo('','erro')}
    }
    async function atualizarPedidos(identidade) {
        if(!identidade || !window.suiriGlobal?.ativo || pedidoOcupado || pedidoCarregando)return;
        const seq=++pedidoConsulta;
        pedidoCarregando=true;
        pedidoAtualizar.disabled=true;
        try{
            const {data,error}=await cliente.rpc('suiri_entrada_equipe_v1',{acao:'listar'});
            if(seq!==pedidoConsulta || identidade!==sessaoAdmin())return;
            if(error || !Array.isArray(data?.pedidos))throw error||Error();
            if(/^SUI-[0-9A-F]{4}-[0-9A-F]{6}$/.test(data.codigo)){
                sequencia++;
                mostrarCodigo(data.codigo);
            }
            pedidoStatus.textContent=data.pedidos.length
                ? data.pedidos.length+' '+(data.pedidos.length===1?'solicitação pendente':'solicitações pendentes')
                : 'Nenhuma solicitação pendente.';
            pedidoLista.replaceChildren();
            for(const pessoa of data.pedidos){
                const linha=document.createElement('div'), nome=document.createElement('p');
                nome.textContent=(pessoa.nome ? pessoa.nome+' · ' : '')+pessoa.email;
                linha.append(nome);
                if(pessoa.criado){
                    const dataPedido=document.createElement('small');
                    dataPedido.textContent='Solicitado em '+horario.format(new Date(pessoa.criado));
                    linha.append(dataPedido);
                }
                const acoes=document.createElement('div');
                for(const acao of ['aprovar','recusar']){
                    const btn=document.createElement('button');
                    btn.type='button';
                    btn.className=acao==='aprovar'?'btn-principal':'btn-secundario';
                    btn.textContent=acao==='aprovar'?'Aprovar entrada':'Recusar pedido';
                    btn.onclick=async()=>{
                        if(identidade!==sessaoAdmin() || pedidoOcupado)return;
                        if(!window.confirm((acao==='aprovar'?'Aprovar a entrada de ':'Recusar o pedido de ')+pessoa.email+'?'))return;
                        pedidoOcupado=true;
                        pedidoConsulta++;
                        pedidoCarregando=false;
                        pedidoAtualizar.disabled=true;
                        for(const b of pedidoLista.querySelectorAll('button'))b.disabled=true;
                        let sucesso=false;
                        try{
                            const r=await cliente.rpc('suiri_entrada_equipe_v1',{acao,referencia:acao==='aprovar'?pessoa.pessoa:pessoa.email});
                            if(identidade!==sessaoAdmin())return;
                            if(r.error || !(acao==='aprovar'?r.data?.aprovado:r.data?.removido))throw Error();
                            sucesso=true;
                        }catch{
                            if(identidade===sessaoAdmin())pedidoStatus.textContent='Não foi possível processar o pedido. Atualize a lista e tente novamente.';
                        }finally{
                            if(identidade===sessaoAdmin()){
                                pedidoOcupado=false;
                                pedidoAtualizar.disabled=false;
                                for(const b of pedidoLista.querySelectorAll('button'))b.disabled=false;
                            }
                        }
                        if(sucesso && identidade===sessaoAdmin()){
                            await atualizarPedidos(identidade);
                            if(identidade!==sessaoAdmin())return;
                            pedidoStatus.textContent=(acao==='aprovar'?'Entrada aprovada. A pessoa já pode acessar a empresa. ':'Pedido recusado. ')+pedidoStatus.textContent;
                            if(acao==='aprovar')window.mostrarToast?.('Entrada aprovada. A pessoa já pode acessar a empresa.');
                        }
                    };
                    acoes.append(btn);
                }
                linha.append(acoes);
                pedidoLista.append(linha);
            }
        }catch{
            if(seq===pedidoConsulta && identidade===sessaoAdmin())pedidoStatus.textContent='Não foi possível carregar as solicitações. Toque em Atualizar solicitações.';
        }finally{
            if(seq===pedidoConsulta && identidade===sessaoAdmin()){
                pedidoCarregando=false;
                pedidoAtualizar.disabled=false;
            }
        }
    }
    function mostrarConvite(data){
        if(!formatoToken.test(data?.token||''))throw Error('Convite indisponível.');
        const url=enderecoSite();
        url.hash='convite='+data.token;
        linkCampo.value=url.href;
        linkBox.dataset.convite=data.id;
        linkBox.hidden=false;
        status.textContent='Convite pronto. Envie o link à pessoa convidada por um canal privado.';
    }
    async function listar() {
        const identidade = sessaoAdmin();
        if (!identidade) return;
        void atualizarPedidos(identidade).catch(()=>{});
        const {data, error} = await cliente.rpc('suiri_listar_convites_v1');
        if (identidade !== sessaoAdmin()) return;
        if (error) {
            status.textContent = error.code === 'PGRST202'
                ? 'A criação de convites precisa de uma atualização no banco.'
                : 'Não foi possível listar os convites.';
            return;
        }
        lista.replaceChildren(...(data || []).map(convite => {
            const linha = document.createElement('li');
            const rotulo = document.createElement('span');
            const botao = document.createElement('button');
            rotulo.textContent = convite.email + ' · até ' + horario.format(new Date(convite.expira_em));
            botao.className = 'btn-secundario';
            botao.type = 'button';
            botao.textContent = 'Revogar';
            botao.setAttribute('aria-label', 'Revogar convite para ' + convite.email);
            botao.addEventListener('click', async () => {
                if (identidade !== sessaoAdmin()) return;
                botao.disabled = true;
                try {
                    const {data, error} = await cliente.rpc('suiri_revogar_convite_v1', {p_id: convite.id});
                    if (identidade !== sessaoAdmin()) return;
                    if (error || !data) throw new Error('Não foi possível revogar esse convite.');
                    if (linkBox.dataset.convite === convite.id) limparLink();
                    status.textContent = 'Convite revogado.';
                    await listar();
                } catch (erro) {
                    if (identidade === sessaoAdmin()) status.textContent = erro.message;
                } finally { botao.disabled = false; }
            });
            linha.append(rotulo, botao);
            return linha;
        }));
    }

    function limparLink() {
        linkCampo.value = '';
        linkBox.hidden = true;
        delete linkBox.dataset.convite;
    }

    adminForm.addEventListener('submit', async evento => {
        evento.preventDefault();
        const identidade = sessaoAdmin();
        if (!identidade) return;
        const botao = adminForm.querySelector('button');
        if (botao.disabled) return;
        botao.disabled = true;
        limparLink();
        try {
            const {data, error} = await cliente.rpc('suiri_criar_convite_v1', {p_email: adminForm.elements.email.value});
            if (identidade !== sessaoAdmin()) return;
            if (error || !formatoToken.test(data?.token || '')) {
                throw new Error(error?.code === 'PGRST202' ? 'A criação de convites precisa de uma atualização no banco.'
                    : error?.message || 'Não foi possível criar o convite.');
            }
            mostrarConvite(data);
            adminForm.reset();
            await listar();
        } catch (erro) {
            if (identidade === sessaoAdmin()) status.textContent = erro.message;
        } finally { botao.disabled = false; }
    });

    gerenciar.querySelector('[data-copiar-convite]').addEventListener('click', async () => {
        if (!sessaoAdmin() || !linkCampo.value) return;
        try {
            await navigator.clipboard.writeText(linkCampo.value);
            status.textContent = 'Link copiado.';
        } catch {
            linkCampo.focus();
            linkCampo.select();
            status.textContent = 'Selecione e copie o link acima.';
        }
    });
    grupoConvites.addEventListener('toggle', () => { if (grupoConvites.open) void listar(); });

    window.addEventListener('focus',()=>void atualizarPedidos(sessaoAdmin()));
    window.addEventListener('online',()=>void atualizarPedidos(sessaoAdmin()));
    window.suiriConvites = {
        ativo: () => !!token,
        cadastrar, iniciar,
        interceptarSessao() {
            if (!token) return false;
            exibirRecepcao(usuarioAtual);
            return true;
        },
        atualizarAdmin() {
            const atual = sessaoAdmin();
            gerenciar.hidden = !atual;
            if (atual !== identidadeAdmin) {
                identidadeAdmin = atual;
                sequencia++;
                mostrarCodigo();
                if(atual && window.suiriGlobal?.ativo)void buscarCodigo(atual);
                pedidoConsulta++;
                pedidoOcupado=pedidoCarregando=false;
                clearInterval(pedidoTimer);
                pedidoLista.replaceChildren();
                pedidoStatus.textContent='';
                pedidoAtualizar.disabled=false;
                pedidos.hidden=!atual || !window.suiriGlobal?.ativo;
                if(atual && window.suiriGlobal?.ativo){
                    pedidoStatus.textContent='Consultando solicitações…';
                    void atualizarPedidos(atual);
                    pedidoTimer=setInterval(()=>{
                        if(atual!==sessaoAdmin()){window.suiriConvites.atualizarAdmin();return}
                        if(!document.hidden)void atualizarPedidos(atual);
                    },30000);
                }
                limparLink();
                adminForm.reset();
                status.textContent = '';
                lista.replaceChildren();
            }
        }
    };
})();

