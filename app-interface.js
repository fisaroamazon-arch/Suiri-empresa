(() => {
    const el = id => document.getElementById(id);
    const trocar = el('suiri-trocar-usuario');
    const remoto = () => window.suiriConfig?.quiosqueServidor === true &&
        ['producao','homologacao'].includes(window.suiriConfig.ambiente);
    async function autenticar(auth, conta, endereco, digitada) {
        if (!remoto()) return auth.signInWithPassword({email:endereco,password:digitada});
        const {data,error} = await cliente.functions.invoke('suiri-quiosque', {body:{destino:conta.id,senha:digitada}});
        if (error || !data?.access_token || !data.refresh_token) return {error:true};
        return auth.setSession({access_token:data.access_token,refresh_token:data.refresh_token});
    }
    trocar.insertAdjacentHTML('afterend', `<dialog id="suiri-quiosque" aria-labelledby="suiri-quiosque-titulo">
        <div class="suiri-dialog-cabecalho"><h2 id="suiri-quiosque-titulo">Trocar usuário</h2>
            <button type="button" id="fechar-quiosque" aria-label="Fechar" autofocus>×</button></div>
        <section id="suiri-quiosque-equipe" aria-label="Equipe da empresa">
            <div id="suiri-quiosque-atual"></div>
            <label id="suiri-quiosque-busca-grupo" for="suiri-quiosque-busca" hidden>Buscar na equipe
                <input id="suiri-quiosque-busca" type="search" placeholder="Nome ou setor" autocomplete="off">
            </label>
            <div id="suiri-contas-aparelho"></div>
            <p id="suiri-quiosque-sem-resultados" hidden>Ninguém encontrado para esta busca.</p>
        </section>
        <form id="suiri-quiosque-form" class="suiri-form" hidden>
            <div class="suiri-quiosque-selecionado">
                <span id="suiri-quiosque-foto" class="suiri-quiosque-avatar" aria-hidden="true"></span>
                <strong id="suiri-quiosque-nome"></strong>
            </div>
            <label id="suiri-quiosque-email-grupo" hidden>E-mail da conta
                <input id="suiri-quiosque-email" type="email" autocomplete="username" autocapitalize="none">
            </label>
            <small data-rotulo-global>Use a senha do Suíri. Nunca digite a senha do Google aqui.</small>
            <label for="suiri-quiosque-senha">Senha</label>
            <div class="suiri-quiosque-campo-senha">
                <input id="suiri-quiosque-senha" type="password" autocomplete="current-password" required>
                <button type="button" id="suiri-quiosque-mostrar-senha" class="btn-secundario" aria-controls="suiri-quiosque-senha" aria-pressed="false">Mostrar senha</button>
            </div>
            <label id="suiri-turno-opcao" class="suiri-opcao-turno" hidden>
                <input type="checkbox" id="suiri-turno-lembrar" autocomplete="off">
                <span>Permitir troca sem senha durante meu turno neste aparelho
                <small>Qualquer pessoa neste quiosque poderá abrir meu perfil até a saída do ponto. Administradores e sócios sempre usam senha.</small></span>
            </label>
            <button class="btn-principal" type="submit">Entrar</button>
            <button class="btn-secundario" type="button" id="suiri-quiosque-voltar">Voltar à equipe</button>
        </form>
        <p id="suiri-quiosque-status" role="status"></p>
        <button type="button" id="suiri-quiosque-repetir" class="btn-secundario" hidden>Tentar novamente</button>
        <button type="button" id="suiri-outra-conta" class="btn-secundario">Entrar com outro e-mail</button>
    </dialog>`);
    const dialogo = el('suiri-quiosque');
    // Keep the credentials prompt outside the app while the session changes.
    document.body.append(dialogo);
    const lista = el('suiri-contas-aparelho');
    const painelEquipe = el('suiri-quiosque-equipe');
    const contaAtual = el('suiri-quiosque-atual');
    const busca = el('suiri-quiosque-busca');
    const grupoBusca = el('suiri-quiosque-busca-grupo');
    const semResultados = el('suiri-quiosque-sem-resultados');
    const form = el('suiri-quiosque-form');
    const email = el('suiri-quiosque-email');
    const grupoEmail = el('suiri-quiosque-email-grupo');
    const senha = el('suiri-quiosque-senha');
    const mostrarSenha = el('suiri-quiosque-mostrar-senha');
    const status = el('suiri-quiosque-status');
    const repetir = el('suiri-quiosque-repetir');
    const outraConta = el('suiri-outra-conta');
    let cartoes = [];
    let botaoEscolhido;
    let escolhida;
    let abertura = 0;
    let trocando = false;
    let chave;

    // Só a aba que recebeu a senha mantém a chave. O pacote cifrado fica no
    // servidor, associado à sessão e ao ponto e só pode ser retirado uma vez.
    const rapido = ['producao','homologacao'].includes(window.suiriConfig?.ambiente)
        && !!window.crypto?.subtle && !!window.crypto?.randomUUID;
    const prefixo = 'suiri-turno-v1:';
    const chaveLocal = (empresa,id) => prefixo+empresa+':'+id;
    const ler = chave => { try { return JSON.parse(sessionStorage.getItem(chave)); } catch { return null; } };
    function escrever(chave,valor) {
        try {
            if(valor) sessionStorage.setItem(chave,JSON.stringify(valor));
            else sessionStorage.removeItem(chave);
            return true;
        } catch { return false; }
    }
    const bytes = s => Uint8Array.from(atob(s), c=>c.charCodeAt(0));
    const base64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
    const senhaMarcada = id => prefixo+'senha:'+id;
    const campo = el('suiri-turno-lembrar');
    const aviso = el('suiri-turno-opcao');
    aviso.hidden = !rapido;
    const entrar = el('btn-entrar');
    if (rapido && entrar) {
        const opcao = aviso.cloneNode(true);
        opcao.id='suiri-turno-login';
        opcao.querySelector('input').id='suiri-turno-inicial';
        entrar.before(opcao);
    }
    const rpc = async (api,acao,destino,empresa,turno,ticket=null,carga=null) => {
        const r=await api.rpc('suiri_troca_turno_v1',{acao,destino,empresa_id_alvo:empresa,turno,ticket,carga});
        return r.error ? null : r.data;
    };
    function permitir(id,aceito,turno=null) {
        if(rapido && id) escrever(senhaMarcada(id),aceito ? {turno} : null);
    }
    function limpar(id,empresa) {
        if(!id)return;
        permitir(id,false);
        escrever(chaveLocal(empresa,id),null);
    }
    window.suiriTurno = {
        login(id) {
            const opt=el('suiri-turno-inicial');
            permitir(id,!!opt?.checked);
            if(opt) opt.checked=false;
        },
        encerrar:limpar,
        prender(id,turno) {
            const opt=ler(senhaMarcada(id));
            if(opt && turno) permitir(id,!opt.turno || opt.turno===turno,turno);
        },
        sair() {
            try { for(const k of Object.keys(sessionStorage)) if(k.startsWith(prefixo)) sessionStorage.removeItem(k); } catch {}
        }
    };
    async function guardar(empresa,id) {
        const opt=ler(senhaMarcada(id));
        const ponto=typeof registroPontoAtual==='undefined'?null:registroPontoAtual;
        const local=chaveLocal(empresa,id);
        escrever(local,null);
        if(!rapido || !opt || !ponto?.id || ponto.perfil_id!==id || ponto.empresa_id!==empresa ||
            !ponto.horario_entrada || ponto.horario_saida || (opt.turno && opt.turno!==ponto.id) ||
            perfilAtual?.is_admin || perfilAtual?.is_socio || perfilAtual?.suiri_livre_ponto===false) return;
        const turno=ponto.id;
        const sessao=(await cliente.auth.getSession()).data?.session;
        if(!sessao?.refresh_token || sessao.user?.id!==id) return;
        const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']);
        const iv=crypto.getRandomValues(new Uint8Array(12)), enc=new TextEncoder();
        const pacote=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(local+':'+turno)},key,enc.encode(sessao.refresh_token));
        const resposta=await rpc(cliente,'guardar',id,empresa,turno,null,base64(pacote));
        if(resposta?.bilhete && usuarioAtual?.id===id && empresaAtualId===empresa && ler(senhaMarcada(id))) {
            escrever(local,{bilhete:resposta.bilhete,turno,iv:base64(iv),chave:base64(await crypto.subtle.exportKey('raw',key))});
        }
    }
    async function disponivel(empresa,conta) {
        if(!rapido) return false;
        const local=chaveLocal(empresa,conta.id), r=ler(local);
        if(!r?.bilhete || !r.turno)return false;
        try {
            if((await rpc(cliente,'consultar',conta.id,empresa,r.turno,r.bilhete))?.ativo) return true;
            escrever(local,null);
        } catch {}
        return false;
    }
    async function retomar(api,empresa,conta) {
        const local=chaveLocal(empresa,conta.id), r=ler(local);
        escrever(local,null);
        if(!r?.bilhete || !r.turno)return null;
        const dados=await rpc(cliente,'usar',conta.id,empresa,r.turno,r.bilhete);
        if(!dados?.pacote)return null;
        const key=await crypto.subtle.importKey('raw',bytes(r.chave),'AES-GCM',false,['decrypt']);
        const claro=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(r.iv),
            additionalData:new TextEncoder().encode(local+':'+r.turno)},key,bytes(dados.pacote));
        const result=await api.auth.refreshSession({refresh_token:new TextDecoder().decode(claro)});
        if(result.error || result.data?.user?.id!==conta.id)return null;
        return {...result,turno:r.turno};
    }

    function contas(empresa) {
        try {
            const salvas = JSON.parse(localStorage.getItem('suiri-quiosque:' + empresa) || '[]');
            return Array.isArray(salvas)
                ? salvas.filter(conta => typeof conta?.id === 'string' && typeof conta.email === 'string' && conta.email)
                : [];
        } catch {
            return [];
        }
    }

    function salvarContas(empresa, salvas) {
        try {
            localStorage.setItem('suiri-quiosque:' + empresa, JSON.stringify(salvas.map(({id, email}) => ({id, email}))));
        } catch { /* A sessão continua mesmo sem armazenamento local. */ }
    }

    function foto(elemento, conta, url = window.urlAvatarSuiri ? window.urlAvatarSuiri(conta.foto) : conta.foto) {
        const inicial = Array.from(conta.nome.trim())[0]?.toLocaleUpperCase('pt-BR') || '?';
        elemento.replaceChildren();
        if (url && /^https:\/\//i.test(url)) {
            const img = document.createElement('img');
            img.src = url;
            img.alt = '';
            img.setAttribute('decoding', 'async');
            if (elemento.hasAttribute('data-foto-equipe')) img.setAttribute('loading', 'lazy');
            img.addEventListener('error', () => { if (img.parentNode === elemento) elemento.textContent = inicial; });
            elemento.append(img);
        } else elemento.textContent = inicial;
    }

    window.atualizarFotoQuiosqueSuiri = (url, nome) => {
        foto(el('suiri-foto-usuario'), {nome: nome || 'Usuário'}, url || null);
    };

    const normalizarBusca = texto => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');

    function filtrarEquipe() {
        const termos = normalizarBusca(busca.value.trim()).split(/\s+/).filter(Boolean);
        let encontrados = 0;
        for (const {botao, pesquisa} of cartoes) {
            botao.hidden = !termos.every(termo => pesquisa.includes(termo));
            if (!botao.hidden) encontrados++;
        }
        semResultados.hidden = !cartoes.length || encontrados > 0;
    }

    function alterarVisibilidadeSenha(visivel) {
        senha.type = visivel ? 'text' : 'password';
        mostrarSenha.textContent = visivel ? 'Ocultar senha' : 'Mostrar senha';
        mostrarSenha.setAttribute('aria-pressed', String(visivel));
    }

    function voltarEquipe(focar = false) {
        const anterior = botaoEscolhido;
        escolhida = null;
        botaoEscolhido = null;
        form.reset();
        alterarVisibilidadeSenha(false);
        form.hidden = true;
        painelEquipe.hidden = false;
        outraConta.hidden = false;
        status.textContent = '';
        if (focar) (anterior?.isConnected && !anterior.hidden ? anterior
            : grupoBusca.hidden ? el('fechar-quiosque') : busca).focus();
    }

    function renderizarEquipe(perfis, empresa, autorizadas) {
        const salvas = new Map(contas(empresa).map(conta => [conta.id, conta.email]));
        const equipe = [...new Map(perfis.map(perfil => [perfil.id, perfil])).values()]
            .filter(perfil => perfil.id)
            .map(perfil => ({
                id: perfil.id,
                nome: perfil.nome || 'Colaborador',
                foto: perfil.avatar_url,
                setor: window.suiriSegmentos?.rotulo(perfil.setor, '') ?? perfil.setor ?? '',
                email: remoto() ? null : salvas.get(perfil.id)
            }))
            .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
        const fotos = [];
        cartoes = [];
        lista.replaceChildren();
        contaAtual.replaceChildren();
        for (const conta of equipe) {
            const atual = conta.id === usuarioAtual?.id;
            const cartao = document.createElement(atual ? 'div' : 'button');
            cartao.className = atual ? 'suiri-quiosque-conta-atual' : 'suiri-quiosque-conta';
            const avatar = document.createElement('span');
            avatar.className = 'suiri-quiosque-avatar';
            avatar.setAttribute('aria-hidden', 'true');
            if (!atual) avatar.setAttribute('data-foto-equipe', '');
            foto(avatar, conta);
            const identidade = document.createElement('span');
            const nome = document.createElement('strong');
            nome.textContent = conta.nome;
            identidade.append(nome);
            if (atual || conta.setor) {
                const detalhe = document.createElement('small');
                detalhe.textContent = atual ? 'Conta atual' : conta.setor;
                identidade.append(detalhe);
            }
            cartao.append(avatar, identidade);
            fotos.push({avatar, conta});
            if (atual) {
                contaAtual.append(cartao);
                continue;
            }
            const acesso = document.createElement('small');
            acesso.className = 'suiri-quiosque-acesso';
            conta.rapida = autorizadas.has(conta.id);
            acesso.textContent = conta.rapida ? 'Turno aberto · Sem senha' : (remoto() || conta.email) ? 'Pede senha' : 'Pede e-mail e senha';
            identidade.append(acesso);
            cartao.type = 'button';
            cartao.onclick = () => {
                if (trocando) return;
                escolhida = conta;
                botaoEscolhido = cartao;
                form.reset();
                alterarVisibilidadeSenha(false);
                grupoEmail.hidden = remoto() || !!conta.email;
                email.disabled = remoto() || !!conta.email;
                email.required = !remoto() && !conta.email;
                status.textContent = '';
                repetir.hidden = true;
                el('suiri-quiosque-nome').textContent = conta.nome;
                foto(el('suiri-quiosque-foto'), conta);
                if(conta.rapida) {
                    void executarTroca(cartao,true);
                    return;
                }
                painelEquipe.hidden = true;
                outraConta.hidden = true;
                form.hidden = false;
                if (remoto()) senha.autocomplete = 'off';
                ((remoto() || conta.email) ? senha : email).focus();
            };
            lista.append(cartao);
            cartoes.push({botao:cartao, pesquisa:normalizarBusca(`${conta.nome} ${conta.setor}`)});
        }
        grupoBusca.hidden = !cartoes.length;
        filtrarEquipe();
        return fotos;
    }

    async function carregarEquipe() {
        const empresa = empresaAtualId;
        const usuario = usuarioAtual?.id;
        if (!empresa || !usuario || !dialogo.open || escolhida || trocando) return;
        const consulta = ++abertura;
        const aindaAberto = () => consulta === abertura && dialogo.open
            && empresaAtualId === empresa && usuarioAtual?.id === usuario;
        repetir.hidden = true;
        status.textContent = navigator.onLine ? 'Carregando a equipe…' : 'Conecte-se à internet para trocar de usuário.';
        if (!navigator.onLine) return;

        try {
            const {data, error} = await cliente.rpc('suiri_equipe_basica');
            if (!aindaAberto() || escolhida) return;
            if (error || !Array.isArray(data)) throw new Error('Diretório indisponível');
            const ids = new Set(data.map(perfil => perfil.id));
            salvarContas(empresa, remoto() ? [] : contas(empresa).filter(conta => ids.has(conta.id)));
            const autorizadas = new Set();
            await Promise.all(data.filter(p=>p.id!==usuario).map(async p=>{
                if(await disponivel(empresa,p))autorizadas.add(p.id);
            }));
            if(!aindaAberto() || escolhida)return;
            const avatares = renderizarEquipe(data, empresa, autorizadas);
            status.textContent = cartoes.length ? '' : 'Nenhuma outra conta disponível na equipe.';
            await window.prepararAvataresSuiri?.(data);
            if (!aindaAberto()) return;
            for (const {avatar, conta} of avatares) foto(avatar, conta);
            if (escolhida) foto(el('suiri-quiosque-foto'), escolhida);
        } catch {
            if (aindaAberto() && !escolhida) {
                status.textContent = 'Não foi possível carregar a equipe.';
                repetir.hidden = !navigator.onLine;
            }
        }
    }

    const demoLocal = window.suiriConfig?.ambiente === 'demo';
    if (demoLocal) {
        trocar.querySelector('small').textContent = 'Trocar sem senha';
        trocar.setAttribute('aria-label', 'Trocar perfil de demonstração sem senha');
    }
    trocar.onclick = () => {
        if (!empresaAtualId || !usuarioAtual?.id || dialogo.open) return;
        if (demoLocal) {
            // A troca da demonstração é confirmada pela mesma tela nativa de Gestão/Equipe.
            location.href = '/trocar-perfil-demo';
            return;
        }
        cartoes = [];
        lista.replaceChildren();
        contaAtual.replaceChildren();
        busca.value = '';
        grupoBusca.hidden = semResultados.hidden = true;
        voltarEquipe();
        dialogo.showModal();
        return carregarEquipe();
    };

    el('fechar-quiosque').onclick = () => { if (!trocando) dialogo.close(); };
    el('suiri-quiosque-voltar').onclick = () => { if (!trocando) voltarEquipe(true); };
    dialogo.addEventListener('cancel', e => {
        if (trocando || escolhida) e.preventDefault();
        if (!trocando && escolhida) voltarEquipe(true);
    });
    outraConta.onclick = () => { if (!trocando) window.confirmarSaidaContaSuiri(); };
    busca.addEventListener('input', filtrarEquipe);
    mostrarSenha.onclick = () => alterarVisibilidadeSenha(senha.type === 'password');
    repetir.onclick = carregarEquipe;
    window.addEventListener('online', carregarEquipe);
    dialogo.addEventListener('close', () => { abertura++; voltarEquipe(); });
    form.onsubmit = async evento => {
        evento.preventDefault();
        return executarTroca(evento.submitter,false);
    };
    async function executarTroca(botao,semSenha) {
        if (!escolhida || trocando) return;
        if (!navigator.onLine) {
            if(semSenha) voltarEquipe(true);
            status.textContent = 'Conecte-se à internet para entrar com esta conta.';
            return;
        }
        const conta = escolhida;
        const empresa = empresaAtualId;
        const usuario = usuarioAtual?.id;
        const origemAtiva = () => dialogo.open && empresaAtualId === empresa && usuarioAtual?.id === usuario;
        const endereco = conta.email || email.value.trim();
        if (window.suiriConfig?.ambiente==='revisao' && !/^(gestao|equipe)-[a-f0-9]{16}@revisao\.example\.com$/i.test(endereco)){
            status.textContent='Informe o e-mail do perfil de teste.';
            return;
        }
        const digitada = senha.value;
        await suiriExecutar(botao, async () => {
            trocando = true;
            status.textContent = semSenha ? 'Conferindo o turno…' : 'Verificando a senha…';
            try {
                const autenticador = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
                    auth:{storageKey:'suiri-quiosque-auth', persistSession:false, autoRefreshToken:false, detectSessionInUrl:false}
                });
                const tentativa = semSenha ? await retomar(autenticador,empresa,conta)
                    : await autenticar(autenticador.auth,conta,endereco,digitada);
                const {data,error} = tentativa || {};
                if (!origemAtiva()) return;
                if (error || !data?.session || data.user?.id !== conta.id) {
                    status.textContent = 'Não foi possível entrar na conta selecionada. Confira os dados e a conexão.';
                    return;
                }
                const {data: vinculo, error: erroVinculo} = await autenticador.rpc('suiri_acesso_empresa_v1');
                if (!origemAtiva()) return;
                if (erroVinculo || vinculo?.usuario_id !== conta.id || vinculo.empresa_id !== String(empresa)) {
                    status.textContent = 'Não foi possível confirmar um vínculo ativo desta conta com a empresa.';
                    return;
                }
                await window.inicializacaoSuiri;
                if (!origemAtiva()) return;
                try { await guardar(empresa,usuario); } catch { escrever(chaveLocal(empresa,usuario),null); }
                if(semSenha && !(await rpc(autenticador,'confirmar',conta.id,empresa,tentativa.turno))?.ativo) return;
                if(!origemAtiva())return;
                window.suiriOfflineLocal?.limpar();
                window.suiriConfirmandoTroca = true;
                document.body.classList.add('suiri-sessao-transicao');
                let acesso;
                try {
                    acesso = await cliente.auth.setSession({
                        access_token:data.session.access_token, refresh_token:data.session.refresh_token
                    });
                } catch {
                    acesso = null;
                }
                if (!acesso?.error && acesso?.data?.user?.id === conta.id) {
                    permitir(usuario,false);
                    escrever(chaveLocal(empresa,conta.id),null);
                    permitir(conta.id,semSenha || campo.checked,tentativa.turno);
                    if (!remoto()) salvarContas(empresa, [...contas(empresa).filter(item => item.id !== conta.id), {id:conta.id, email:endereco}]);
                    window.recarregarSessaoSuiri();
                    return;
                }

                // A troca pode falhar depois de o Auth ter substituído a sessão.
                // A interface anterior só volta se a identidade original ainda for a mesma.
                const sessao = await cliente.auth.getSession().catch(() => null);
                if (sessao?.error || sessao?.data?.session?.user?.id !== usuario) {
                    window.recarregarSessaoSuiri();
                    return;
                }
                window.suiriConfirmandoTroca = false;
                document.body.classList.remove('suiri-sessao-transicao');
                status.textContent = 'Não foi possível trocar de usuário. Tente novamente.';
            } catch {
                if (origemAtiva()) status.textContent = 'Não foi possível entrar. Confira a conexão e tente novamente.';
            } finally {
                senha.value = '';
                alterarVisibilidadeSenha(false);
                trocando = false;
                if (semSenha && origemAtiva() && !window.suiriConfirmandoTroca) {
                    escrever(chaveLocal(empresa,usuario),null);
                    conta.rapida=false;
                    botao.querySelector('.suiri-quiosque-acesso').textContent=(remoto() || conta.email)?'Pede senha':'Pede e-mail e senha';
                    botao.disabled=false;
                    botao.click();
                    status.textContent='Acesso rápido indisponível. Entre com sua senha.';
                } else if (dialogo.open) senha.focus();
            }
        });
    };

    window.pararInterfaceSuiri = (desativarPush = true) => {
        if (dialogo.open) dialogo.close();
        if (desativarPush) window.suiriFecharJanelaPagamento?.();
        window.suiriRealtime?.parar();
        chave = null;
        window.pararNotificacoesSuiri?.(desativarPush);
    };

    const iniciar = window.iniciarAppSeguro;
    window.iniciarAppSeguro = async () => {
        await iniciar();
        if (!usuarioAtual || !empresaAtualId || el('tela-app').classList.contains('oculto')) return;
        const conta = {id:usuarioAtual.id, email:usuarioAtual.email};
        if (remoto()) salvarContas(empresaAtualId, []);
        else if (conta.email) {
            salvarContas(empresaAtualId, [
                ...contas(empresaAtualId).filter(item => item.id !== conta.id), conta
            ]);
        }
        const empresa = empresaAtualId;
        const identidade = empresa + ':' + conta.id;
        if (chave === identidade) return;
        if (chave !== null) window.pararInterfaceSuiri(false);
        chave = identidade;
        window.iniciarNotificacoesSuiri?.();
        window.suiriRealtime?.iniciar();
    };
})();

