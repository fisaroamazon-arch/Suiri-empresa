// A aparência é pessoal. A escolha feita fora da sessão pertence apenas à tela de entrada.
(() => {
    'use strict';
    const demoLocal = window.suiriConfig?.ambiente === 'demo';
    const campo = 'suiri_empresa_aparencia_v1';
    const prefixo = 'suiri:empresa:aparencia:v1:';
    const padrao = {visual:'leve', tema:'sistema', movimento:'ativo'};
    const chave = id => prefixo + (id || 'entrada');
    const memoria = new Map();
    let exibir;
    let atual;

    function validar(valor) {
        if (!valor || !['leve','elegante-1','elegante-2'].includes(valor.visual)
            || !['sistema','claro','escuro'].includes(valor.tema)
            || !['ativo','reduzido'].includes(valor.movimento)) return null;
        return {visual:valor.visual, tema:valor.tema, movimento:valor.movimento};
    }

    function ler(id) {
        const nome = chave(id);
        if (memoria.has(nome)) return memoria.get(nome);
        try {
            const registro = JSON.parse(localStorage.getItem(nome));
            const valor = validar(registro?.valor);
            if (valor) return {valor, pendente:!!id && registro.pendente === true};
        } catch {}
    }

    function guardar(estado) {
        const nome = chave(estado.id);
        const registro = {valor:estado.valor, pendente:estado.pendente};
        try {
            localStorage.setItem(nome, JSON.stringify(registro));
            memoria.delete(nome);
            return true;
        } catch {
            memoria.set(nome, registro);
            return false;
        }
    }

    // A versão 4.4.33 não identificava o dono da escolha. Preservá-la para
    // uma sessão já aberta na atualização, sem atribuí-la ao próximo login.
    function legado() {
        try {
            return validar({
                visual:localStorage.getItem('suiri_visual') || padrao.visual,
                tema:localStorage.getItem('suiri_tema') || localStorage.getItem('suiri:aparencia') || padrao.tema,
                movimento:localStorage.getItem('suiri_movimento') || padrao.movimento
            });
        } catch { return null; }
    }

    function preparar(usuario) {
        if (ler(null)) return;
        const valor = legado() || padrao;
        if (usuario?.id && !ler(usuario.id) && !validar(usuario.user_metadata?.[campo])) {
            guardar({id:usuario.id, valor, pendente:false});
        }
        guardar({id:null, valor, pendente:false});
    }

    function renovar() {
        const {id, valor, pendente, ocupado, local} = atual;
        let aviso = id ? 'Preferências desta conta.' : 'Só na tela de entrada deste aparelho.';
        if (pendente) aviso = ocupado ? 'Salvando na conta…' : 'Salvo no aparelho. Sincronização pendente.';
        if (local === false && (!id || pendente)) aviso = 'Preferências mantidas apenas nesta sessão.';
        if (demoLocal && id && local !== false) aviso = 'Preferências locais deste perfil de demonstração.';
        exibir?.(valor, aviso);
    }

    const ativa = estado => estado === atual && estado.id && usuarioAtual?.id === estado.id
        && !window.suiriConfirmandoTroca;

    async function sincronizar(estado) {
        if (demoLocal || !ativa(estado) || estado.ocupado || !navigator.onLine) return;
        const {valor, pendente} = estado;
        estado.ocupado = true;
        const controle = new AbortController();
        const limite = setTimeout(() => controle.abort(), 8000);
        try {
            // Congelar a sessão desta requisição evita que uma gravação atrasada
            // use a conta que acaba de entrar pelo quiosque ou por outra aba.
            const {data, error} = await cliente.auth.getSession();
            const sessao = data?.session;
            if (error || !ativa(estado) || estado.valor !== valor
                || sessao?.user?.id !== estado.id || !sessao.access_token) return;
            if (pendente) renovar();
            const resposta = await fetch(SUPABASE_URL + '/auth/v1/user', {
                method:pendente ? 'PUT' : 'GET',
                headers:{apikey:SUPABASE_KEY, Authorization:'Bearer ' + sessao.access_token,
                    'Content-Type':'application/json'},
                body:pendente ? JSON.stringify({data:{[campo]:valor}}) : undefined,
                signal:controle.signal, cache:'no-store'
            });
            if (!resposta.ok) return;
            const usuario = await resposta.json();
            if (!ativa(estado) || estado.valor !== valor || usuario?.id !== estado.id) return;
            const remoto = validar(usuario.user_metadata?.[campo]);
            if (!remoto || (pendente && JSON.stringify(remoto) !== JSON.stringify(valor))) return;
            estado.valor = remoto;
            estado.pendente = false;
            estado.local = guardar(estado);
        } catch {
            // A cópia por usuário continua disponível sem rede.
        } finally {
            clearTimeout(limite);
            estado.ocupado = false;
            if (ativa(estado)) {
                renovar();
                if (estado.pendente && estado.valor !== valor) agendar(estado);
            }
        }
    }

    function agendar(estado) {
        clearTimeout(estado.timer);
        if (estado.id && navigator.onLine) estado.timer = setTimeout(() => sincronizar(estado), 220);
    }

    function entrar(usuario) {
        const id = usuario?.id || null;
        if (atual?.id === id) return;
        clearTimeout(atual?.timer);
        const registro = ler(id);
        const remoto = validar(usuario?.user_metadata?.[campo]);
        const valor = registro?.valor || remoto || (!id && legado()) || padrao;
        atual = {id, valor, pendente:!!registro?.pendente, ocupado:false};
        if (id && !registro && remoto) atual.local = guardar(atual);
        renovar();
        if (id) sincronizar(atual);
    }

    function alterar(campos) {
        if (atual.id && !ativa(atual)) return;
        const valor = validar({...atual.valor,...campos});
        if (!valor) return;
        atual.valor = valor;
        atual.pendente = !!atual.id && !demoLocal;
        atual.local = guardar(atual);
        renovar();
        agendar(atual);
    }

    window.addEventListener('storage', evento => {
        if (!atual || (evento.key !== chave(atual.id) && evento.key !== null)) return;
        const registro = ler(atual.id);
        atual.valor = registro?.valor || padrao;
        atual.pendente = !!registro?.pendente;
        renovar();
    });

    window.addEventListener('online', () => { if (atual?.id) sincronizar(atual); });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && atual?.pendente) sincronizar(atual);
    });

    window.suiriAparencia = {
        conectar(renderizar) { exibir = renderizar; if (atual) renovar(); else entrar(null); },
        preparar, entrar, alterar, renovar,
        sair() { entrar(null); }
    };
})();
