(() => {
    const exemplos = [
        { nome: 'Folga extra de um turno', tipo: 'folga', pontos: 800 },
        { nome: 'Refeição no restaurante', tipo: 'consumo', pontos: 250 },
        { nome: 'Vale de consumo para usar na empresa', tipo: 'consumo', pontos: 400 },
        { nome: 'Escolher um turno da próxima escala', tipo: 'beneficio', pontos: 300 },
        { nome: 'Vale-presente', tipo: 'outro', pontos: 600 }
    ];

    window.suiriCriarEditorRecompensas = function() {
        const editor = document.createElement('form');
        editor.className = 'suiri-form';
        editor.innerHTML = `
            <fieldset data-regras disabled>
                <label>Experiência da equipe
                    <select name="modo">
                        <option value="ranking">Só ranking</option>
                        <option value="progresso">Ranking, XP e níveis</option>
                        <option value="recompensas">Ranking, XP e catálogo de recompensas</option>
                    </select>
                </label>
            </fieldset>
            <fieldset data-premiacao hidden disabled>
                <legend>Recompensas planejadas</legend>
                <p>Configure o catálogo. Saldo, pedidos de resgate e pagamentos entram em uma etapa posterior.</p>
                <label>Conversão em dinheiro
                    <select name="dinheiro">
                        <option value="desligado">Desativada</option>
                        <option value="folha">Com a folha de pagamento</option>
                        <option value="solicitacao">Acumular e pedir resgate</option>
                    </select>
                </label>
                <label>Valor em reais a cada 100 pontos
                    <input type="number" min="0.01" max="99999.99" step="0.01" name="valor">
                </label>
                <div data-catalogo></div>
                <button type="button" class="btn-secundario" data-adicionar>Nova recompensa</button>
            </fieldset>
            <button type="submit" class="btn-principal" disabled>Salvar configuração</button>
            <button type="button" class="btn-secundario" data-recarregar hidden>Recarregar configuração</button>
            <p role="status"></p>`;

        const campos = editor.elements;
        const regras = editor.querySelector('[data-regras]');
        const premiacao = editor.querySelector('[data-premiacao]');
        const catalogo = editor.querySelector('[data-catalogo]');
        const status = editor.querySelector('[role="status"]');
        const salvar = editor.querySelector('button[type="submit"]');
        const recarregar = editor.querySelector('[data-recarregar]');
        const adicionar = editor.querySelector('[data-adicionar]');
        let sessao = null;
        let chamada = 0;
        let versao = null;
        let ocupado = false;

        function sessaoAtual() {
            if (!perfilAtual?.is_admin || !usuarioAtual?.id || empresaAtualId == null) return null;
            return JSON.stringify([empresaAtualId, usuarioAtual.id]);
        }

        function atualizarCampos() {
            regras.disabled = ocupado || versao === null;
            premiacao.hidden = campos.modo.value !== 'recompensas';
            premiacao.disabled = regras.disabled || premiacao.hidden;
            campos.valor.disabled = campos.dinheiro.value === 'desligado';
            campos.valor.required = !campos.valor.disabled;
            adicionar.disabled = catalogo.children.length >= 100;
            salvar.disabled = regras.disabled;
        }

        function inserirPremio(premio) {
            const linha = document.createElement('details');
            linha.className = 'suiri-recompensa';
            linha.innerHTML = `
                <summary></summary>
                <div class="suiri-form">
                    <label>Nome da recompensa<input maxlength="80" data-nome required></label>
                    <div class="suiri-grid">
                        <label>Tipo
                            <select data-tipo>
                                <option value="folga">Folga</option>
                                <option value="consumo">Consumo interno</option>
                                <option value="beneficio">Benefício</option>
                                <option value="outro">Outra recompensa</option>
                            </select>
                        </label>
                        <label>Custo em pontos<input type="number" min="1" max="999999" step="1" data-pontos required></label>
                    </div>
                    <button type="button" class="btn-secundario" data-remover>Remover recompensa</button>
                </div>`;
            const nome = linha.querySelector('[data-nome]');
            const pontos = linha.querySelector('[data-pontos]');
            const resumo = linha.querySelector('summary');
            nome.value = premio.nome;
            linha.querySelector('[data-tipo]').value = premio.tipo;
            pontos.value = premio.pontos;
            function atualizarResumo() {
                resumo.textContent = nome.value.trim() || 'Nova recompensa';
                if (pontos.value) resumo.textContent += ` · ${pontos.value} pontos`;
            }
            linha.addEventListener('input', atualizarResumo);
            linha.addEventListener('invalid', () => { linha.open = true; }, true);
            atualizarResumo();
            catalogo.append(linha);
            return linha;
        }

        function preencher(dados) {
            const config = dados.configuracao;
            versao = dados.versao;
            campos.modo.value = config?.modo || 'progresso';
            campos.dinheiro.value = config?.dinheiro || 'desligado';
            campos.valor.value = config?.centavos_por_100 ? (config.centavos_por_100 / 100).toFixed(2) : '';
            catalogo.replaceChildren();
            (config?.catalogo || exemplos).forEach(inserirPremio);
            recarregar.hidden = true;
        }

        function atualizarSessao() {
            const atual = sessaoAtual();
            if (atual === sessao) return;
            sessao = atual;
            chamada++;
            versao = null;
            ocupado = false;
            editor.reset();
            catalogo.replaceChildren();
            recarregar.hidden = true;
            status.textContent = '';
            atualizarCampos();
        }

        async function abrir() {
            atualizarSessao();
            if (!sessao || ocupado || versao !== null) return;
            const consulta = ++chamada;
            ocupado = true;
            atualizarCampos();
            status.textContent = 'Consultando configuração…';
            try {
                const {data, error} = await cliente.rpc('suiri_recompensas_v1');
                if (consulta !== chamada || sessaoAtual() !== sessao) return;
                if (error || data?.empresa_id !== String(empresaAtualId)) throw error || new Error();
                preencher(data);
                status.textContent = '';
            } catch (erro) {
                if (consulta !== chamada || sessaoAtual() !== sessao) return;
                status.textContent = erro.code === 'PGRST202' || erro.code === '42883'
                    ? 'Este editor depende da atualização do banco.'
                    : 'Não foi possível carregar a configuração.';
                recarregar.hidden = false;
            } finally {
                if (consulta === chamada) {
                    ocupado = false;
                    atualizarCampos();
                }
            }
        }

        campos.modo.addEventListener('change', atualizarCampos);
        campos.dinheiro.addEventListener('change', atualizarCampos);
        adicionar.addEventListener('click', () => {
            const linha = inserirPremio({nome: '', tipo: 'outro', pontos: ''});
            linha.open = true;
            linha.querySelector('[data-nome]').focus();
            atualizarCampos();
        });
        catalogo.addEventListener('click', evento => {
            const botao = evento.target.closest('[data-remover]');
            if (!botao) return;
            botao.closest('.suiri-recompensa').remove();
            atualizarCampos();
            adicionar.focus();
        });
        recarregar.addEventListener('click', () => {
            versao = null;
            abrir();
        });
        editor.addEventListener('submit', async evento => {
            evento.preventDefault();
            if (salvar.disabled || !sessao || sessaoAtual() !== sessao) return;
            const premios = Array.from(catalogo.children, linha => ({
                nome: linha.querySelector('[data-nome]').value.trim(),
                tipo: linha.querySelector('[data-tipo]').value,
                pontos: linha.querySelector('[data-pontos]').valueAsNumber
            }));
            if (premios.some(item => !item.nome || !Number.isInteger(item.pontos) || item.pontos < 1)) {
                status.textContent = 'Preencha os nomes e os pontos de cada recompensa, ou remova os itens incompletos.';
                return;
            }
            const configuracao = {
                modo: campos.modo.value,
                dinheiro: campos.dinheiro.value,
                centavos_por_100: Math.round((campos.valor.valueAsNumber || 0) * 100),
                catalogo: premios
            };
            const consulta = ++chamada;
            ocupado = true;
            atualizarCampos();
            status.textContent = 'Salvando configuração…';
            try {
                const {data, error} = await cliente.rpc('suiri_salvar_recompensas_v1', {
                    p_versao: versao, p_configuracao: configuracao
                });
                if (consulta !== chamada || sessaoAtual() !== sessao) return;
                if (error || data?.empresa_id !== String(empresaAtualId)) throw error || new Error();
                preencher(data);
                status.textContent = 'Configuração salva.';
            } catch (erro) {
                if (consulta !== chamada || sessaoAtual() !== sessao) return;
                if (erro.code === '40001') {
                    versao = null;
                    recarregar.hidden = false;
                    status.textContent = 'Outro administrador alterou a configuração. Recarregue para ver a versão atual.';
                } else {
                    status.textContent = 'Não foi possível salvar. Confira o valor e os dados das recompensas.';
                }
            } finally {
                if (consulta === chamada) {
                    ocupado = false;
                    atualizarCampos();
                }
            }
        });

        return {editor, abrir, atualizarSessao};
    };
})();
