(() => {
    const el = id => document.getElementById(id);
    const nomeEmpresa = el('suiri-nome-empresa');
    const nomeMenu = el('suiri-menu-titulo');
    const iniciaisEmpresa = el('suiri-iniciais-empresa');
    const logo = el('suiri-logo-empresa');
    const previa = el('suiri-logo-empresa-previa');
    const atalho = el('suiri-alterar-logo-empresa');
    const arquivo = el('suiri-logo-empresa-arquivo');
    const remover = el('suiri-remover-logo-empresa');
    const status = el('suiri-logo-empresa-status');
    const limite = 90000;
    const formato = /^data:image\/(webp|png);base64,[A-Za-z0-9+/]+={0,2}$/;
    let sessao = null;
    let imagem = null;
    let salvando = false;
    let revisao = 0;

    function sessaoAtual() {
        return usuarioAtual?.id && empresaAtualId != null ? usuarioAtual.id + ':' + empresaAtualId : null;
    }

    function mostrarImagem(imagemAtual) {
        imagem = typeof imagemAtual === 'string' && imagemAtual.length <= limite && formato.test(imagemAtual)
            ? imagemAtual : null;
        for (const destino of [logo, previa]) {
            if (imagem) destino.src = imagem;
            else destino.removeAttribute('src');
            destino.hidden = !imagem;
        }
        iniciaisEmpresa.hidden = !!imagem;
        remover.hidden = !imagem;
    }

    async function atualizar(nome) {
        const atual = sessaoAtual();
        if (atual !== sessao) {
            sessao = atual;
            salvando = false;
            arquivo.disabled = remover.disabled = false;
            status.textContent = '';
            mostrarImagem(null);
        }
        nomeEmpresa.textContent = nome;
        nomeMenu.textContent = nome;
        const partes = nome.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) || [];
        iniciaisEmpresa.textContent = partes.slice(0, 2).map(parte => Array.from(parte)[0]).join('').toLocaleUpperCase('pt-BR');
        atalho.hidden = !atual || !perfilAtual?.is_admin;
        if (!atual || salvando) return;
        const consulta = ++revisao;
        try {
            const {data, error} = await cliente.rpc('suiri_logo_empresa_v1');
            if (error || consulta !== revisao || atual !== sessaoAtual()) return;
            mostrarImagem(data);
        } catch {
            // O nome e as iniciais continuam disponíveis quando a imagem não carrega.
        }
    }

    async function gerarMiniatura(foto) {
        if (foto.size > 10 * 1024 * 1024) throw new Error('Escolha uma imagem de até 10 MB.');
        if (foto.type && !/^image\/(png|jpeg|webp)$/.test(foto.type)) {
            throw new Error('Escolha uma imagem PNG, JPG ou WebP.');
        }
        const url = URL.createObjectURL(foto);
        try {
            const original = new Image();
            original.src = url;
            await original.decode();
            const canvas = document.createElement('canvas');
            const contexto = canvas.getContext('2d');
            if (!contexto || !original.naturalWidth || !original.naturalHeight) {
                throw new Error('Não foi possível abrir esta imagem.');
            }
            for (const tamanho of [256, 160, 112]) {
                const escala = Math.min(1, tamanho / Math.max(original.naturalWidth, original.naturalHeight));
                canvas.width = Math.max(1, Math.round(original.naturalWidth * escala));
                canvas.height = Math.max(1, Math.round(original.naturalHeight * escala));
                contexto.drawImage(original, 0, 0, canvas.width, canvas.height);
                const data = canvas.toDataURL('image/webp', 0.86);
                if (data.length <= limite && formato.test(data)) return data;
            }
            throw new Error('Não foi possível reduzir a imagem para o tamanho do logo.');
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    async function salvar(foto) {
        const atual = sessaoAtual();
        if (!atual || !perfilAtual?.is_admin || salvando) return;
        const empresa = String(empresaAtualId);
        const operacao = ++revisao;
        const aindaAtual = () => operacao === revisao && atual === sessaoAtual();
        salvando = arquivo.disabled = remover.disabled = true;
        status.textContent = foto ? 'Preparando a imagem…' : 'Removendo o logo…';
        try {
            const data = foto ? await gerarMiniatura(foto) : null;
            if (!aindaAtual()) return;
            status.textContent = foto ? 'Salvando o logo…' : status.textContent;
            const resposta = await cliente.rpc('suiri_salvar_logo_empresa_v1', {p_imagem: data, p_empresa: empresa});
            if (!aindaAtual()) return;
            if (resposta.error || resposta.data !== true) {
                throw new Error(resposta.error?.code === 'PGRST202'
                    ? 'O envio do logo precisa de uma atualização do banco.'
                    : 'Não foi possível salvar o logo. Confira a conexão e tente novamente.');
            }
            mostrarImagem(data);
            status.textContent = foto ? 'Logo atualizado.' : 'Logo removido.';
        } catch (erro) {
            if (aindaAtual()) status.textContent = erro.message || 'Não foi possível carregar a imagem.';
        } finally {
            if (aindaAtual()) salvando = arquivo.disabled = remover.disabled = false;
        }
    }

    atalho.addEventListener('click', () => {
        if (!perfilAtual?.is_admin) return;
        const menu = el('suiri-menu-lateral');
        if (menu.open) menu.close();
        window.abrirModalPerfilEmpresa();
        arquivo.focus();
    });
    arquivo.addEventListener('change', () => {
        const foto = arquivo.files[0];
        arquivo.value = '';
        if (foto) void salvar(foto);
    });
    remover.addEventListener('click', () => void salvar(null));
    logo.addEventListener('error', () => mostrarImagem(null));

    window.suiriMarcaEmpresa = {
        atualizar,
        prepararEditor() {
            if (!salvando) status.textContent = '';
            mostrarImagem(imagem);
        }
    };
})();
