// ==========================================
// SUPAY / SUIRI - APP-OPERACIONAL.JS (Suiri 2.0)
// ==========================================

// Função utilitária de resolução de nomes resiliente ao banco de dados
window.obterNomeColaborador = function(id, fallback = 'Equipe') {
    if (!id) return fallback;
    if (typeof mapaNomes !== 'undefined' && mapaNomes[id] && String(mapaNomes[id]).trim() !== '') {
        return mapaNomes[id];
    }
    if (typeof mapaPerfis !== 'undefined' && mapaPerfis[id] && mapaPerfis[id].nome && String(mapaPerfis[id].nome).trim() !== '') {
        return mapaPerfis[id].nome;
    }
    if (typeof usuarioAtual !== 'undefined' && usuarioAtual && usuarioAtual.id === id) {
        if (typeof perfilAtual !== 'undefined' && perfilAtual && perfilAtual.nome && String(perfilAtual.nome).trim() !== '') {
            return perfilAtual.nome;
        }
    }
    return fallback;
};

// Obter avatar do colaborador de forma resiliente
window.obterAvatarColaborador = function(id) {
    if (!id) return null;
    if (typeof mapaPerfis !== 'undefined' && mapaPerfis[id] && mapaPerfis[id].avatar_url) {
        return window.urlAvatarSuiri ? window.urlAvatarSuiri(mapaPerfis[id].avatar_url) : mapaPerfis[id].avatar_url;
    }
    if (typeof usuarioAtual !== 'undefined' && usuarioAtual && usuarioAtual.id === id) {
        return window.urlAvatarSuiri ? window.urlAvatarSuiri(perfilAtual?.avatar_url) : perfilAtual?.avatar_url || null;
    }
    return null;
};

// Formatação inteligente de duração: se >= 60 min, exibe em horas (ex: 1h 15min ou 2h)
window.formatarTempoDuracao = function(minutosTotais) {
    if (!minutosTotais || minutosTotais <= 0) return '';
    if (minutosTotais < 60) return `${minutosTotais} min`;
    const horas = Math.floor(minutosTotais / 60);
    const minRestantes = minutosTotais % 60;
    return minRestantes > 0 ? `${horas}h ${minRestantes}min` : `${horas}h`;
};

// ------------------ LIVRO DE PONTO COM RESILIÊNCIA OFFLINE ------------------
function configuracaoPontoEmpresa() {
    if (!empresaAtualId || String(dadosEmpresaAtual?.id) !== String(empresaAtualId)) {
        throw new Error('Não foi possível verificar as regras de ponto da empresa. Conecte-se e atualize os dados.');
    }
    return dadosEmpresaAtual;
}

window.atualizarIndicacaoLocalizacaoPonto = function() {
    const indicacao = document.getElementById('ponto-localizacao-indicacao');
    if (!indicacao) return;
    const ativa = !!empresaAtualId && String(dadosEmpresaAtual?.id) === String(empresaAtualId)
        && dadosEmpresaAtual.ponto_raio_m > 0;
    const verificar=document.getElementById('ponto-verificar-gps');
    const resultado=document.getElementById('ponto-resultado-gps');
    if(verificar) verificar.hidden=!navigator.geolocation;
    if(resultado){resultado.hidden=true;resultado.textContent='';}
    indicacao.classList.toggle('oculto', !ativa);
    if (ativa) indicacao.textContent = 'Este ponto requer localização precisa dentro da área da empresa.';
};

async function obterLocalizacaoPonto() {
    const {ponto_latitude: latitude, ponto_longitude: longitude, ponto_raio_m: raio} = configuracaoPontoEmpresa();
    if (raio==null && latitude==null && longitude==null) return {};
    if (!Number.isFinite(latitude) || Math.abs(latitude)>90 || !Number.isFinite(longitude) ||
        Math.abs(longitude)>180 || !Number.isInteger(raio) || raio<=0)
        throw new Error('A área de ponto está incompleta. Peça à administração que confira o local e o raio.');
    const posicao = await window.suiriObterLocalizacao();
    const radianos = graus => graus * Math.PI / 180;
    const dLat = radianos(posicao.latitude - latitude);
    const dLon = radianos(posicao.longitude - longitude);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(radianos(latitude))
        * Math.cos(radianos(posicao.latitude)) * Math.sin(dLon / 2) ** 2;
    const distancia = 12742000 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, a))));
    if (distancia > raio) throw new Error('Você está fora da área definida pela empresa.');
    if (distancia + posicao.precisao > raio) {
        throw new Error('A localização está imprecisa para esta área. Aproxime-se do centro da empresa, ative a localização precisa e tente novamente.');
    }
    return {ponto_geolocalizacao: posicao};
}

document.getElementById('ponto-verificar-gps')?.addEventListener('click',async ({currentTarget:botao})=>{
    const uid=usuarioAtual?.id, empresa=empresaAtualId, resultado=document.getElementById('ponto-resultado-gps');
    if (!uid || !empresa || botao.disabled) return;
    const atual=()=>usuarioAtual?.id===uid && empresaAtualId===empresa;
    const mostrar=msg=>{if(atual()){resultado.hidden=false;resultado.textContent=msg;}};
    botao.disabled=true;
    try {
        if (navigator.onLine && !await window.carregarDadosEmpresa()) throw new Error('Não foi possível confirmar a área de ponto agora.');
        if(!atual()) return;
        mostrar('Verificando sua posição sem registrar o ponto…');
        const {ponto_geolocalizacao:local}=await obterLocalizacaoPonto();
        if(!atual()) return;
        const leitura=local || await window.suiriObterLocalizacao();
        mostrar((local ? 'Dentro da área permitida.' : 'GPS disponível. Esta empresa não definiu uma área.') +
            ' Precisão estimada de '+Math.ceil(leitura.precisao)+' m. Nenhum ponto registrado.');
    }catch(e){mostrar(e.message || 'Não foi possível verificar o GPS.');}
    finally{botao.disabled=false;}
});

function confirmarOperacaoSuiri(titulo, acao, detalhe = '', itens = [], identificar = false) {
    const dialogo = document.getElementById('confirmar-operacao-suiri');
    if (dialogo.open) return Promise.resolve(false);
    const nome=identificar ? (perfilAtual?.nome || usuarioAtual?.user_metadata?.full_name || 'Colaborador') : '';
    const anterior=dialogo.querySelector('.suiri-identidade-saida');
    anterior?.remove();
    if (typeof dialogo.showModal !== 'function') {
        return Promise.resolve(window.confirm([nome, titulo, detalhe, ...itens].filter(Boolean).join('\n')));
    }

    dialogo.setAttribute('aria-labelledby','confirmar-operacao-titulo');
    if(identificar) {
        const bloco=document.createElement('div'), avatar=document.createElement('span'), pessoa=document.createElement('strong');
        bloco.className='suiri-identidade-saida';
        pessoa.id='suiri-saida-nome';
        pessoa.textContent=nome;
        avatar.setAttribute('aria-hidden','true');
        avatar.textContent=nome.trim().split(/\s+/).slice(0,2).map(n=>Array.from(n)[0]).join('').toLocaleUpperCase() || '?';
        bloco.append(avatar,pessoa);
        dialogo.prepend(bloco);
        dialogo.setAttribute('aria-labelledby','suiri-saida-nome confirmar-operacao-titulo');
        const perfil=perfilAtual, id=usuarioAtual?.id;
        const desenhar=()=>{
            if(!bloco.isConnected || perfil!==perfilAtual || usuarioAtual?.id!==id) return;
            const url=window.urlAvatarSuiri?.(perfil?.avatar_url);
            if(!url || !/^https:\/\//i.test(url)) return false;
            const foto=new Image();
            foto.alt='';foto.referrerPolicy='no-referrer';
            foto.onload=()=>{if(bloco.isConnected && usuarioAtual?.id===id)avatar.replaceChildren(foto)};
            foto.src=url;
            return true;
        };
        if(!desenhar() && perfil?.avatar_url) Promise.resolve(window.prepararAvataresSuiri?.([perfil])).then(desenhar).catch(()=>{});
        dialogo.addEventListener('close',()=>{
            bloco.remove();
            dialogo.setAttribute('aria-labelledby','confirmar-operacao-titulo');
        },{once:true});
    }
    dialogo.querySelector('h2').textContent = titulo;
    const descricao = dialogo.querySelector('p');
    descricao.hidden = !detalhe;
    descricao.textContent = detalhe;
    const lista = dialogo.querySelector('ul');
    lista.replaceChildren(...itens.map(texto => {
        const item = document.createElement('li');
        item.textContent = texto;
        return item;
    }));
    lista.hidden = !itens.length;
    const confirmar = dialogo.querySelector('[data-operacao-confirmar]');
    const cancelar = dialogo.querySelector('[data-operacao-cancelar]');
    confirmar.textContent = acao;
    return new Promise(resolve => {
        let aceitou = false;
        confirmar.onclick = () => { aceitou = true; dialogo.close(); };
        cancelar.onclick = () => dialogo.close();
        dialogo.addEventListener('close', () => resolve(aceitou), {once: true});
        dialogo.showModal();
    });
}

function descansoAberto(turno) {
    const ultimo = turno?.suiri_descansos?.at(-1);
    return ultimo?.inicio && !ultimo.fim ? ultimo : null;
}

window.atualizarVisibilidadePonto = function(saidaPendente = false) {
    const dispensado = perfilAtual?.suiri_livre_ponto === false;
    const aberto = registroPontoAtual?.id && registroPontoAtual.perfil_id === usuarioAtual?.id
        && String(registroPontoAtual.empresa_id) === String(empresaAtualId) && registroPontoAtual.horario_entrada
        && !registroPontoAtual.horario_saida;
    const cartao = document.getElementById('cartao-registro-ponto');
    cartao.classList.toggle('oculto', dispensado);
    if (dispensado) cartao.open = false;
    document.getElementById('btn-ponto-encerrar-anterior')?.classList.toggle('oculto', !(dispensado && aberto && !saidaPendente));
};

let leituraPonto = 0;
window.carregarStatusPonto = async function() {
    const leitura = ++leituraPonto;
    const uid = usuarioAtual?.id;
    const empresa = empresaAtualId;
    if (!uid || !empresa) return;
    const hoje = window.dataLocal();
    const [ponto, regra] = await Promise.all([
        cliente.from('livro_ponto').select('*').eq('perfil_id', uid).eq('data_registro', hoje).order('criado_em', { ascending: false }).limit(1),
        navigator.onLine && typeof perfilAtual?.suiri_livre_ponto === 'boolean'
            ? cliente.from('perfis').select('suiri_livre_ponto').eq('id', uid).eq('empresa_id', empresa).maybeSingle()
            : null
    ]);
    if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
    if (leitura !== leituraPonto) return;
    if (typeof regra?.data?.suiri_livre_ponto === 'boolean') perfilAtual.suiri_livre_ponto = regra.data.suiri_livre_ponto;
    window.atualizarVisibilidadePonto();
    const {data: dadosServidor, error: erroPonto} = ponto;
    let data = dadosServidor;
    if (!erroPonto && !data?.length && navigator.onLine) {
        const ontem = window.suiriCalendario?.somar(hoje,-1) ?? window.dataInstanteLocal(new Date(Date.now() - 86400000));
        const {data: turnoAnterior} = await cliente.from('livro_ponto').select('*').eq('perfil_id', uid)
            .eq('data_registro', ontem).eq('status_turno', 'presente').is('horario_saida', null)
            .order('criado_em', {ascending: false}).limit(1);
        if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
        if (turnoAnterior?.[0]?.horario_entrada) data = turnoAnterior;
    }
    if (leitura !== leituraPonto) return;
    return apresentarPonto(uid, empresa, hoje, data, erroPonto, leitura);
};

async function apresentarPonto(uid, empresa, hoje, data, erroPonto, leitura) {
    const filaPonto=window.obterFilaOffline();
    const entradaPendente=filaPonto.filter(i=>i.tipo==='ponto' && i.payload.data_registro===hoje).at(-1)?.payload;
    if(entradaPendente){
        data=[entradaPendente];
    } else if (erroPonto && registroPontoAtual?.data_registro === hoje && registroPontoAtual.perfil_id === uid
        && String(registroPontoAtual.empresa_id) === String(empresa)) data = [registroPontoAtual];
    else if(erroPonto) { window.mostrarToast('Não foi possível consultar seu ponto. Confira a conexão.', 'erro'); return; }

    const dataTurno = document.getElementById("data-turno");
    if (dataTurno) {
        dataTurno.dateTime = hoje;
        dataTurno.textContent = new Date(hoje + "T12:00:00Z").toLocaleDateString(window.suiriIdiomas?.locale||'pt-BR', {timeZone:'UTC',weekday:"short", day:"2-digit", month:"2-digit"});
    }
    const btnPontoEntrada = document.getElementById('btn-ponto-entrada');
    const btnPontoSaida = document.getElementById('btn-ponto-saida');
    const btnDescanso = document.getElementById('btn-ponto-descanso');
    const statusPonto = document.getElementById('status-ponto');
    if(!btnPontoEntrada || !btnPontoSaida || !statusPonto) return;

    btnPontoEntrada.classList.add('oculto');
    btnPontoSaida.classList.add('oculto');
    btnDescanso.classList.add('oculto');
    delete statusPonto.dataset.pausa;

    if (perfilAtual?.suiri_livre_ponto === false && !(data?.[0]?.id && data[0].horario_entrada && !data[0].horario_saida)) {
        registroPontoAtual = null;
        window.atualizarVisibilidadePonto();
        return;
    }

    const diaSemanaHoje = String(new Date(hoje+'T00:00:00Z').getUTCDay());
    const ehFixo = (perfilAtual?.tipo_contrato || 'fixo') === 'fixo';
    const folgasSemanais = Array.isArray(perfilAtual?.dias_folga_semana) ? perfilAtual.dias_folga_semana : [];
    const ehDiaDeFolgaSemanal = ehFixo && folgasSemanais.includes(diaSemanaHoje);

    if (data && data.length > 0) {
        registroPontoAtual = data[0];
        const saidaPendente = filaPonto.find(({tipo, payload}) => tipo === 'ponto_update' && (
            (payload.id && payload.id === registroPontoAtual.id) ||
            (payload.entrada_operacao && payload.entrada_operacao === registroPontoAtual.suiri_operacao_id)
        ));
        if (saidaPendente) window.suiriTurno?.encerrar(uid,empresa);
        else if (registroPontoAtual.horario_entrada && !registroPontoAtual.horario_saida)
            window.suiriTurno?.prender(uid,registroPontoAtual.id);
        window.atualizarVisibilidadePonto(!!saidaPendente);
        if (saidaPendente) {
            statusPonto.textContent = 'Saída salva no aparelho. Aguardando sincronização.';
        } else if (registroPontoAtual.status_turno === 'folga') {
            statusPonto.innerHTML = `<span style="color:var(--cor-sucesso); font-weight:700;">Dia de Descanso (Folga Semanal / Agendada)</span>`;
        } else if (registroPontoAtual.status_turno === 'falta') {
            statusPonto.innerHTML = `<span style="color:var(--cor-erro); font-weight:700;">Ausência Registrada (Falta)</span>`;
        } else if (registroPontoAtual.status_turno === 'atestado') {
            statusPonto.innerHTML = `<span style="color:var(--cor-alerta); font-weight:700;">Licença Médica (Atestado)</span>`;
        } else if (registroPontoAtual.status_turno === 'aguardando_aprovacao_diaria') {
            statusPonto.innerHTML = `<span style="color:var(--cor-alerta); font-weight:700;">Expediente Concluído (Diária aguardando aprovação da gerência)</span>`;
        } else if (registroPontoAtual.status_turno === 'diaria_aprovada') {
            statusPonto.innerHTML = `<span style="color:var(--cor-sucesso); font-weight:700;">Expediente Concluído (Diária Aprovada ✓)</span>`;
        } else {
            if (!registroPontoAtual.horario_saida) {
                const horaEntrada = (window.suiriGlobal?.instante(new Date(registroPontoAtual.horario_entrada),true) ?? new Date(registroPontoAtual.horario_entrada).toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit'}));
                statusPonto.textContent = entradaPendente ? `Entrada ${horaEntrada} · A sincronizar` : `Entrada às ${horaEntrada}`;
                btnPontoSaida.classList.remove('oculto');
                if (registroPontoAtual.id && registroPontoAtual.horario_entrada && registroPontoAtual.status_turno === 'presente'
                    && Array.isArray(registroPontoAtual.suiri_descansos)) {
                    const descanso = descansoAberto(registroPontoAtual);
                    btnDescanso.textContent = descanso ? 'Retomar turno' : 'Pausar turno';
                    btnDescanso.classList.remove('oculto');
                    if (descanso) {
                        const hora = (window.suiriGlobal?.instante(new Date(descanso.inicio),true) ?? new Date(descanso.inicio).toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'}));
                        statusPonto.dataset.pausa = 'sim';
                        statusPonto.textContent = `Em descanso · ${hora}`;
                    }
                }
            } else {
                statusPonto.innerHTML = `Expediente Concluído.`;
            }
        }
    } else if (ehDiaDeFolgaSemanal) {
        await cliente.from('livro_ponto').insert([{
            perfil_id: usuarioAtual.id,
            empresa_id: empresaAtualId,
            data_registro: hoje,
            status_turno: 'folga'
        }]);
        if (leitura !== leituraPonto || usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
        statusPonto.innerHTML = `<span style="color:var(--cor-sucesso); font-weight:700;">Dia de Descanso (Folga Semanal Fixa)</span>`;
        registroPontoAtual = { status_turno: 'folga' };
    } else {
        registroPontoAtual = null;
        statusPonto.textContent = 'Registrar entrada';
        btnPontoEntrada.classList.remove('oculto');
    }
};

const mensagensDoTurno = [
    'Comece pelo que mais importa. Um bom primeiro passo ajuda a organizar o restante do turno.',
    'Se a equipe estiver corrida, pergunte onde sua ajuda faz mais diferença.',
    'Combine as prioridades no início. Uma conversa breve evita retrabalho mais tarde.',
    'Terminar com cuidado também é uma forma de respeitar o tempo da equipe.',
    'Avise cedo quando algo impedir uma tarefa. Isso dá tempo para a equipe se reorganizar.',
    'Divida uma tarefa grande em passos pequenos. Fica mais fácil começar e pedir ajuda.',
    'Deixe o próximo turno bem informado. Diga o que foi feito e o que ainda precisa de atenção.',
    'Um espaço organizado ajuda todo mundo a encontrar o que precisa.',
    'Se surgir uma dúvida, vale confirmar antes de improvisar.',
    'Quando receber ajuda, diga o que funcionou. Esse retorno facilita o próximo turno.',
    'Cada pessoa vê uma parte do trabalho. Escutar quem está ao lado ajuda a enxergar o todo.',
    'Na correria, confira o essencial antes de passar à próxima tarefa.'
];

function mostrarMensagemDeEntrada(dataLocal, offline) {
    const dia = Date.parse(dataLocal + 'T00:00:00Z') / 86400000;
    const mensagem = mensagensDoTurno[dia % mensagensDoTurno.length] || mensagensDoTurno[0];
    const titulo = offline ? 'Entrada salva no aparelho' : 'Entrada registrada';
    const dialogo = document.getElementById('suiri-mensagem-entrada');
    if (typeof dialogo.showModal !== 'function') {
        window.mostrarToast(titulo + '. ' + (offline ? 'Aguardando sincronização. ' : '') + mensagem);
        return;
    }
    dialogo.querySelector('h2').textContent = titulo;
    const status = dialogo.querySelector('[data-mensagem-entrada-status]');
    status.hidden = !offline;
    status.textContent = offline ? 'Aguardando sincronização.' : '';
    dialogo.querySelector('blockquote').textContent = mensagem;
    if (!dialogo.open) dialogo.showModal();
}

const mensagemEntrada = document.getElementById('suiri-mensagem-entrada');
mensagemEntrada.querySelector('[data-mensagem-entrada-fechar]').addEventListener('click', () => mensagemEntrada.close());

async function registrarPonto(evento, saida) {
    const botao = evento.currentTarget;
    const uid = usuarioAtual?.id;
    const empresa = empresaAtualId;
    const registro = registroPontoAtual;
    if (!uid || !empresa || (saida && (registro?.perfil_id !== uid
        || String(registro.empresa_id) !== String(empresa)))) return;
    if (botao.disabled || (!saida && (perfilAtual?.suiri_livre_ponto === false ||
        (registro?.horario_entrada && !registro.horario_saida)))) return;

    if (!await confirmarOperacaoSuiri(
        saida ? 'Tem certeza que quer sair do turno?' : 'Tem certeza que quer entrar no turno?',
        saida ? 'Sair do turno' : 'Entrar no turno',
        saida && descansoAberto(registro) ? 'O momento de descanso também será encerrado.' : '',
        [], saida
    )) return;
    if (usuarioAtual?.id !== uid || empresaAtualId !== empresa || registroPontoAtual?.id !== registro?.id) return;
    await suiriExecutar(botao, async () => {
        const texto = botao.textContent;
        try {
            botao.textContent = 'Verificando empresa…';
            const atualizada = !navigator.onLine || await window.carregarDadosEmpresa();
            if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
            if(!atualizada) throw new Error('Não foi possível confirmar a área de ponto. Atualize a conexão e tente novamente.');
            if (dadosEmpresaAtual?.ponto_raio_m) botao.textContent = 'Obtendo localização…';
            const localizacao = await obterLocalizacaoPonto();
            if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;

            if (registroPontoAtual?.id !== registro?.id || (!saida && perfilAtual?.suiri_livre_ponto === false)) return;
            botao.textContent = 'Registrando ponto…';
            const agora = new Date().toISOString();
            let confirmado;
            if (!saida) {
                const payload = {
                    perfil_id: uid,
                    empresa_id: empresa,
                    data_registro: window.dataLocal(new Date(agora)),
                    status_turno: 'presente',
                    horario_entrada: agora,
                    ...localizacao
                };
                const res = await window.executarOuOffline('ponto', payload, () => cliente.from('livro_ponto').insert([payload]).select('*').single());
                if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
                if (res?.error) throw new Error('Não foi possível registrar a entrada: ' + res.error.message);
                confirmado = res?.data;
                window.somIniciarTarefa();
                mostrarMensagemDeEntrada(payload.data_registro, res.offline);
            } else {
                const ehFreelance = perfilAtual?.tipo_contrato === 'freelance';
                const payload = {
                    id: registro.id,
                    entrada_operacao: registro.suiri_operacao_id || null,
                    horario_saida: agora,
                    status_turno: ehFreelance ? 'aguardando_aprovacao_diaria' : 'presente',
                    ...localizacao
                };
                const res = await window.executarOuOffline('ponto_update', payload, () => window.enviarSaidaPonto(payload));
                if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
                if (res?.error) throw new Error('Não foi possível registrar a saída: ' + res.error.message);
                window.suiriTurno?.encerrar(uid,empresa);
                window.somConcluirTarefa();
                window.mostrarToast(res.offline ? 'Saída salva no aparelho. Aguardando sincronização.'
                    : ehFreelance ? 'Turno encerrado. Diária submetida à aprovação.' : 'Saída registrada.');
            }
            document.getElementById('cartao-registro-ponto').open = false;
            // A própria gravação já retorna o turno. Descarte leituras anteriores à confirmação.
            if (confirmado?.id && confirmado.perfil_id === uid && String(confirmado.empresa_id) === String(empresa)
                && confirmado.data_registro === window.dataLocal()) {
                await apresentarPonto(uid, empresa, confirmado.data_registro, [confirmado], null, ++leituraPonto);
            } else await window.carregarStatusPonto();
            if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
            if (saida && typeof window.carregarAvisos === 'function') window.carregarAvisos();
            if (typeof suiriTelaAtual !== 'undefined' && suiriTelaAtual === 'painel') window.carregarPainelAoVivo?.();
        } finally { botao.textContent = texto; }
    });
}

document.getElementById('btn-ponto-entrada')?.addEventListener('click', evento => registrarPonto(evento, false));
document.getElementById('btn-ponto-saida')?.addEventListener('click', evento => registrarPonto(evento, true));
document.getElementById('btn-ponto-encerrar-anterior')?.addEventListener('click', evento => registrarPonto(evento, true));

document.getElementById('btn-ponto-descanso')?.addEventListener('click', async evento => {
    const botao = evento.currentTarget;
    const uid = usuarioAtual?.id;
    const empresa = empresaAtualId;
    const turno = registroPontoAtual;
    if (!uid || !turno?.id || turno.perfil_id !== uid || String(turno.empresa_id) !== String(empresa)
        || turno.horario_saida || !Array.isArray(turno.suiri_descansos)) return;

    const iniciar = !descansoAberto(turno);
    const acao = iniciar ? 'Pausar turno' : 'Retomar turno';
    if (!await confirmarOperacaoSuiri(iniciar
        ? 'Tem certeza que quer iniciar o momento de descanso?'
        : 'Tem certeza que quer finalizar o momento de descanso?', acao)) return;

    if (usuarioAtual?.id !== uid || empresaAtualId !== empresa || registroPontoAtual?.id !== turno.id) return;
    await suiriExecutar(botao, async () => {
        if (!navigator.onLine) throw new Error('Conecte-se à internet para registrar o momento de descanso.');
        const {error} = await cliente.rpc('suiri_registrar_descanso_v1', {
            p_turno: turno.id, p_iniciar: iniciar, p_quantidade: turno.suiri_descansos.length
        });
        if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
        if (error?.code === '40001') await window.carregarStatusPonto();
        if (error) throw error;
        document.getElementById('cartao-registro-ponto').open = false;
        await window.carregarStatusPonto();
        window.mostrarToast(iniciar ? 'Momento de descanso iniciado.' : 'Momento de descanso finalizado.');
        if (typeof window.carregarPainelAoVivo === 'function') window.carregarPainelAoVivo();
    });
});

// ------------------ GESTÃO DE PRESENÇA NA INSPEÇÃO ------------------
window.lancarGestaoPresencaInspecao = async function() {
    if (!window.podeSuiri('ponto')) return;
    const colabId = document.getElementById('select-inspecionar-colab')?.value;
    const statusPresenca = document.getElementById('select-status-presenca-inspecao')?.value;
    
    let diasTotal = 1;
    if (statusPresenca === 'atestado') {
        diasTotal = parseInt(document.getElementById('input-dias-atestado-inspecao')?.value) || 1;
    } else if (statusPresenca === 'folga') {
        diasTotal = parseInt(document.getElementById('input-dias-folga-inspecao')?.value) || 1;
    }
    diasTotal = Math.max(1, diasTotal);

    if (!colabId) return window.mostrarToast("Selecione um funcionário no painel de inspeção.", "erro");

    const hoje = new Date();

    for (let i = 0; i < diasTotal; i++) {
        const d = new Date(hoje);
        d.setDate(hoje.getDate() + i);
        const dataStr = window.suiriCalendario?.somar(window.dataLocal(hoje),i) ?? window.dataLocal(d);

        await cliente.from('livro_ponto').delete().eq('perfil_id', colabId).eq('data_registro', dataStr);

        await cliente.from('livro_ponto').insert([{
            perfil_id: colabId,
            empresa_id: empresaAtualId,
            data_registro: dataStr,
            status_turno: statusPresenca
        }]);
    }

    const rotuloAcao = statusPresenca === 'folga' && diasTotal > 1 ? `${diasTotal} DIAS DE FOLGA` : statusPresenca.toUpperCase();
    window.mostrarToast(`Registro de ${rotuloAcao} lançado com sucesso!`);
    window.inspecionarColaborador(colabId);
    if (typeof window.carregarPainelAoVivo === 'function') window.carregarPainelAoVivo();
};

window.retornoAntecipadoAtestadoInspecao = async function() {
    if (!window.podeSuiri('ponto')) return;
    const colabId = document.getElementById('select-inspecionar-colab')?.value;
    if (!colabId) return window.mostrarToast("Selecione um funcionário.", "erro");

    if (!confirm("Confirmar retorno antecipado? Os registros futuros de folga e atestado deste colaborador serão removidos.")) return;

    const hojeStr = window.dataLocal();
    const { error } = await cliente.from('livro_ponto').delete()
        .eq('perfil_id', colabId)
        .in('status_turno', ['atestado', 'folga'])
        .gte('data_registro', hojeStr);

    if (error) {
        window.mostrarToast("Erro ao processar retorno: " + error.message, "erro");
    } else {
        window.mostrarToast("Retorno antecipado registrado com sucesso!");
        window.inspecionarColaborador(colabId);
        if (typeof window.carregarPainelAoVivo === 'function') window.carregarPainelAoVivo();
    }
};

// ------------------ HOMOLOGAÇÃO DE DIÁRIA FREELANCER ------------------
window.aprovarDiariaFreelancer = async function(pontoId, avisoId) {
    if (!window.podeSuiri('ponto')) return;
    const { error: erroPonto } = await cliente.from('livro_ponto').update({
        status_turno: 'diaria_aprovada'
    }).eq('id', pontoId);

    if (erroPonto) {
        return window.mostrarToast("Erro ao aprovar diária: " + erroPonto.message, "erro");
    }

    if (avisoId) {
        await cliente.from('avisos').delete().eq('id', avisoId);
    }

    if (window.somConcluirTarefa) window.somConcluirTarefa();
    window.mostrarToast("Diária do freelancer aprovada com sucesso!");
    window.carregarAvisos();
    if (typeof window.renderizarPainelPerfilCompleto === 'function') window.renderizarPainelPerfilCompleto();
};

window.reprovarDiariaFreelancer = async function(pontoId, avisoId) {
    if (!window.podeSuiri('ponto')) return;
    if (!confirm("Rejeitar o pagamento desta diária?")) return;

    if (pontoId) {
        await cliente.from('livro_ponto').update({ status_turno: 'falta' }).eq('id', pontoId);
    }
    if (avisoId) {
        await cliente.from('avisos').delete().eq('id', avisoId);
    }

    window.mostrarToast("Diária reprovada.");
    window.carregarAvisos();
    if (typeof window.renderizarPainelPerfilCompleto === 'function') window.renderizarPainelPerfilCompleto();
};

// ------------------ TAREFAS, RECORRÊNCIA, TEMPOS E SUBITENS ------------------
let mapaTempoMedioTarefas = new Map();

function itemObrigatorio(tarefa, item) {
    return tarefa.suiri_checklist_obrigatorio !== false && item.opcional !== true;
}

window.tempoAtivoTarefa = function(tarefa, agora = Date.now()) {
    const inicio = Date.parse(tarefa.suiri_pontos_inicio || tarefa.hora_inicio);
    const fim = Date.parse(tarefa.suiri_pontos_fim || tarefa.hora_fim || tarefa.suiri_pausa_inicio);
    if (!Number.isFinite(inicio)) return null;
    return Math.max(0, (Number.isFinite(fim) ? fim : agora) - inicio - (Number(tarefa.suiri_pausa_total_ms) || 0));
};

function duracaoTarefaSuiri(ms) {
    if (ms == null) return '';
    if (ms < 60000) return ms < 1000 ? 'menos de 1 s' : `${Math.floor(ms / 1000)} s`;
    const minutos = Math.floor(ms / 60000);
    const segundos = Math.floor(ms / 1000) % 60;
    return window.formatarTempoDuracao(minutos) + (minutos < 60 && segundos ? ` ${segundos} s` : '');
}

const horaRegistroMissao = new Intl.DateTimeFormat('pt-BR', {hour: '2-digit', minute: '2-digit', second: '2-digit'});

function dadosHistoricosSubitem(item, visiveis) {
    const descricao = [];
    const inicio = Date.parse(item.iniciado_em);
    if (Number.isFinite(inicio)) descricao.push(`Início às ${horaRegistroMissao.format(inicio)}`);
    if (item.concluido) {
        const fim = Date.parse(item.concluido_em);
        const autor = item.feito_por && (!visiveis || visiveis.has(item.feito_por)) && window.obterNomeColaborador(item.feito_por, '');
        descricao.push(Number.isFinite(fim) ? `Feita às ${horaRegistroMissao.format(fim)}` : 'Feita · horário sem registro');
        if (autor) descricao.push(`Por ${autor}`);
        if (item.duracao_segundos != null) descricao.push(`Duração de ${duracaoTarefaSuiri(item.duracao_segundos * 1000)}`);
        else if (item.concluido_em) descricao.push('Duração sem registro');
    }
    return descricao.join(' · ');
}

window.calcularTempoMedioHistorico = function(todasTarefas) {
    const historico = new Map();
    const execucoes = new Set();
    const inicioRegistrado = tarefa => Date.parse(Object.hasOwn(tarefa, 'suiri_pontos_inicio') ? tarefa.suiri_pontos_inicio : tarefa.hora_inicio);
    const recentes = [...(todasTarefas || [])].sort((a, b) => (inicioRegistrado(b) || 0) - (inicioRegistrado(a) || 0));
    for (const tarefa of recentes) {
        if (tarefa.id == null || tarefa.status !== 'concluida') continue;
        const fim = Date.parse(Object.hasOwn(tarefa, 'suiri_pontos_fim') ? tarefa.suiri_pontos_fim : tarefa.hora_fim);
        const inicio = inicioRegistrado(tarefa);
        const minutos = (fim - inicio - (Number(tarefa.suiri_pausa_total_ms) || 0)) / 60000;
        if (!Number.isFinite(minutos) || minutos < 1 || minutos > 600) continue;
        const quantidadeAjudantes = contarAjudantesTarefa(tarefa);
        const chave = JSON.stringify([tarefa.id, quantidadeAjudantes]);
        const execucao = JSON.stringify([tarefa.id, inicio]);
        if (execucoes.has(execucao)) continue;
        execucoes.add(execucao);
        const tempos = historico.get(chave) || [];
        if (tempos.length < 10) tempos.push(minutos);
        historico.set(chave, tempos);
    }
    mapaTempoMedioTarefas = historico;
};

function contarAjudantesTarefa(tarefa) {
    const ajudantes = Array.isArray(tarefa.ajudantes) ? tarefa.ajudantes : [];
    return new Set(ajudantes.filter(id => id && id !== tarefa.assumido_por)).size;
}

window.obterTempoEstimadoAjustado = function(tarefa) {
    const quantidadeAjudantes = contarAjudantesTarefa(tarefa);
    const chave = JSON.stringify([tarefa.id, quantidadeAjudantes]);
    const amostras = mapaTempoMedioTarefas.get(chave) || [];
    const temHistorico = amostras.length >= 3;
    const minutos = temHistorico
        ? Math.round(amostras.reduce((total, tempo) => total + tempo, 0) / amostras.length)
        : 15;
    return {minutos, temHistorico, totalExecucoes:amostras.length};
};

window.adicionarCampoSubitem = function(item, containerId = 'container-campos-subitens') {
    const container = document.getElementById(containerId);
    const linha = document.createElement('div');
    linha.className = 'missao-item-editor';
    linha.dataset.id = item?.id || crypto.randomUUID();
    linha.innerHTML = `
        <input type="text" class="input-subitem-dinamico" aria-label="Texto da subtarefa" placeholder="Subtarefa">
        <label><input type="checkbox" class="subitem-opcional"> Opcional</label>
        <button type="button" class="btn-secundario" aria-label="Remover subtarefa" onclick="this.parentElement.remove()">×</button>
    `;
    linha.querySelector('.input-subitem-dinamico').value = item?.texto || '';
    linha.querySelector('.subitem-opcional').checked = item?.opcional === true;
    container.appendChild(linha);
};

// O cadastro e as visualizações usam os mesmos códigos, inclusive para tarefas antigas.
const prioridadesMissao = new Map(Array.from(document.querySelectorAll('#select-prioridade option'),
    opcao => [opcao.value, opcao.textContent]));

function nivelPrioridadeMissao(tarefa) {
    const nivel = String(tarefa?.prioridade);
    return prioridadesMissao.has(nivel) ? nivel : '3';
}

function aplicarPrioridadeMissao(alvo, tarefa) {
    const nivel = nivelPrioridadeMissao(tarefa);
    const nome = prioridadesMissao.get(nivel);
    alvo.dataset.prioridade = nivel;
    alvo.querySelector('.missao-prioridade').textContent = nome;
    return nome;
}

function mostrarFormularioTarefa(tarefa, aberto) {
    const form = document.getElementById('form-nova-tarefa');
    const btn = document.getElementById('btn-toggle-form-tarefa');
    if (!form || !btn) return;
    form.classList.toggle('oculto', !aberto);
    btn.textContent = aberto ? 'Fechar formulário' : 'Delegar tarefa';
    btn.setAttribute('aria-expanded', String(aberto));
    btn.classList.toggle('oculto', !window.podeSuiri('tarefas'));
    if (!aberto) return;

    form.dataset.tarefaId = tarefa?.id || '';
    document.getElementById('titulo-form-tarefa').textContent = tarefa ? 'Editar tarefa' : 'Nova tarefa';
    document.getElementById('salvar-form-tarefa').textContent = tarefa ? 'Salvar alterações' : 'Criar tarefa';
    const campos = {
        'input-tarefa': tarefa?.titulo || '',
        'input-instrucao': tarefa?.instrucao || '',
        'select-categoria': tarefa?.categoria || 'abertura',
        'select-prioridade': nivelPrioridadeMissao(tarefa),
        'select-setor-tarefa': tarefa?.setor_destinado || (tarefa ? 'todos' : 'frente'),
        'select-funcionario': tarefa?.destinado_a || '',
        'input-inicio-previsto': tarefa?.suiri_inicio_previsto?.slice(0, 5) || '',
        'input-horario-limite-alerta': tarefa?.horario_limite_alerta?.slice(0, 5) || '',
        'select-intervalo-reinicio': tarefa?.suiri_intervalo_reinicio_dias ?? 1,
        'input-hora-reinicio': tarefa?.horario_reinicio?.slice(0, 5) || '01:00'
    };
    for (const [id, valor] of Object.entries(campos)) {
        const campo = document.getElementById(id);
        if (campo.tagName === 'SELECT' && valor && ![...campo.options].some(opcao => opcao.value === String(valor))) {
            const nome = id === 'select-setor-tarefa' ? (window.suiriSegmentos?.rotulo(valor) || valor) : window.obterNomeColaborador(valor);
            campo.add(new Option(nome, valor));
        }
        campo.value = valor;
    }
    document.getElementById('check-tarefa-recorrente').checked = tarefa ? !!tarefa.recorrente : true;
    document.getElementById('box-horario-reinicio').classList.toggle('oculto', tarefa && !tarefa.recorrente);
    document.getElementById('check-tarefa-itens-obrigatorios').checked = tarefa?.suiri_checklist_obrigatorio !== false;
    document.getElementById('container-campos-subitens').replaceChildren();
    (tarefa?.subitens || []).forEach(item => window.adicionarCampoSubitem(item));
    form.scrollIntoView({block: 'start'});
}

window.toggleFormDelegar = function() {
    if (!window.podeSuiri('tarefas')) return;
    mostrarFormularioTarefa(null, document.getElementById('form-nova-tarefa').classList.contains('oculto'));
};

window.editarTarefaCompleta = function(id) {
    if (!window.podeSuiri('tarefas')) return;
    const tarefa = cacheTarefas.find(t => String(t.id) === id);
    if (!tarefa) return;
    document.getElementById(`menu-admin-${id}`)?.classList.remove('ativo');
    mostrarFormularioTarefa(tarefa, true);
};

window.adicionarCampoSubitemAutonomo = () => window.adicionarCampoSubitem(null, 'container-campos-subitens-autonoma');

function coletarSubitensTarefa(container) {
    return [...container.querySelectorAll('.missao-item-editor')].map(linha => ({
        id: linha.dataset.id,
        texto: linha.querySelector('.input-subitem-dinamico').value.trim(),
        opcional: linha.querySelector('.subitem-opcional').checked,
        concluido: false,
        feito_por: null
    })).filter(item => item.texto);
}

window.salvarTarefaAutonoma = async function() {
    if (!window.verificarPontoParaOperar()) return;

    const inTitulo = document.getElementById('input-autonoma-titulo');
    const inObs = document.getElementById('input-autonoma-obs');
    const titulo = inTitulo?.value.trim();
    const obs = inObs?.value.trim() || null;

    if (!titulo) return window.mostrarToast("Informe o título da tarefa.", "erro");

    const hoje = window.dataLocal();
    const agora = new Date().toISOString();

    const payload = {
        titulo: titulo,
        instrucao: obs,
        prioridade: '3',
        categoria: 'bonus',
        criado_por: usuarioAtual.id,
        assumido_por: usuarioAtual.id,
        hora_inicio: agora,
        destinado_a: null,
        setor_destinado: perfilAtual?.setor || 'frente',
        ajudantes: [],
        subitens: coletarSubitensTarefa(document.getElementById('container-campos-subitens-autonoma')),
        suiri_checklist_obrigatorio: document.getElementById('check-autonoma-itens-obrigatorios').checked,
        status: 'em_andamento',
        recorrente: false,
        horario_reinicio: '01:00',
        ultimo_reinicio: hoje,
        ordem: 0,
        autonoma: true,
        empresa_id: empresaAtualId
    };

    const res = await window.executarOuOffline('tarefa_insert', payload, () => cliente.from('tarefas').insert([payload]));

    if (res && res.error) {
        window.mostrarToast("Erro ao iniciar tarefa autônoma: " + res.error.message, "erro");
    } else {
        if (window.somIniciarTarefa) window.somIniciarTarefa();
        window.mostrarToast(res.offline ? "Tarefa autônoma guardada offline!" : "Tarefa autônoma iniciada! Status: Progredindo.");
        window.fecharModalTarefaAutonoma();
        window.carregarTarefas();
    }
};

// Usa o mesmo formulário para criar e editar a definição.
window.criarTarefa = async function() {
    if (!window.podeSuiri('tarefas')) return;
    const form = document.getElementById('form-nova-tarefa');
    const salvar = document.getElementById('salvar-form-tarefa');
    if (salvar.disabled) return;
    const valor = id => document.getElementById(id).value.trim();
    const marcado = id => document.getElementById(id).checked;
    const titulo = valor('input-tarefa');
    if (!titulo) return window.mostrarToast('Digite o título da tarefa.', 'erro');

    const dados = {
        titulo,
        instrucao: valor('input-instrucao') || null,
        prioridade: valor('select-prioridade'),
        categoria: valor('select-categoria'),
        setor_destinado: valor('select-setor-tarefa'),
        destinado_a: valor('select-funcionario') || null,
        suiri_inicio_previsto: valor('input-inicio-previsto') || null,
        horario_limite_alerta: valor('input-horario-limite-alerta') || null,
        recorrente: marcado('check-tarefa-recorrente'),
        horario_reinicio: valor('input-hora-reinicio') || '01:00',
        suiri_checklist_obrigatorio: marcado('check-tarefa-itens-obrigatorios'),
        subitens: coletarSubitensTarefa(form)
    };

    const id = form.dataset.tarefaId;
    const antiga = id && cacheTarefas.find(tarefa => String(tarefa.id) === id);
    const intervalo = Number(valor('select-intervalo-reinicio'));
    if (!Number.isInteger(intervalo) || intervalo < 1 || intervalo > 30) {
        return window.mostrarToast('Escolha um intervalo de 1 a 30 dias.', 'erro');
    }
    salvar.disabled = true;
    try {
        if (antiga && intervalo > 1 && !Object.hasOwn(antiga, 'suiri_intervalo_reinicio_dias')) {
            const {error} = await cliente.from('tarefas').select('suiri_intervalo_reinicio_dias').limit(1);
            if (error) return window.mostrarToast('Atualize o banco para salvar um intervalo superior a um dia.', 'erro');
        }
        if (intervalo > 1 || antiga && Object.hasOwn(antiga, 'suiri_intervalo_reinicio_dias')) {
            dados.suiri_intervalo_reinicio_dias = intervalo;
        }
        let res;
        if (id) {
            res = await cliente.rpc('suiri_editar_tarefa_v1', {p_tarefa: id, p_dados: dados});
        } else {
            const payload = {...dados, criado_por: usuarioAtual.id, empresa_id: empresaAtualId,
                ajudantes: [], status: 'pendente', ultimo_reinicio: window.dataLocal(), ordem: 0, autonoma: false};
            res = await window.executarOuOffline('tarefa_insert', payload, () => cliente.from('tarefas').insert([payload]));
        }
        if (res?.error) return window.mostrarToast('Não foi possível salvar: ' + res.error.message, 'erro');
        mostrarFormularioTarefa(null, false);
        window.mostrarToast(res?.offline ? 'Tarefa guardada offline.' : 'Tarefa salva.');
        await window.carregarTarefas();
    } finally {
        salvar.disabled = false;
    }
};

// Tanto o envio imediato quanto a fila offline conferem o estado que o usuário viu.
window.enviarAlteracaoTarefaSuiri = function({id, dados, estado, execucao}) {
    let consulta = cliente.from('tarefas').update(dados).eq('id', id);
    if (dados.status === 'em_andamento') {
        consulta = consulta.eq('status', 'pendente').or('assumido_por.is.null,assumido_por.eq.' + usuarioAtual.id);
    } else {
        if (estado) consulta = consulta.eq('status', estado);
        if (execucao) consulta = consulta.eq('suiri_execucao_pontos', execucao);
    }
    return consulta.select('id').maybeSingle();
};

async function atualizarStatusTarefa(tarefa, dados, msgToast, antesDeAtualizar) {
    const uid = usuarioAtual.id;
    const empresa = empresaAtualId;
    const payload = {id: tarefa.id, estado: tarefa.status, execucao: tarefa.suiri_execucao_pontos, dados};
    const res = await window.executarOuOffline('tarefa_update', payload, () => window.enviarAlteracaoTarefaSuiri(payload));
    if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return false;
    if (res.error) {
        window.mostrarToast('Não foi possível alterar a tarefa: ' + res.error.message, 'erro');
        return false;
    }
    if (!res.offline && !res.data) {
        window.mostrarToast('A tarefa mudou. Confira quem iniciou e use Unir-se para ajudar.', 'info');
        await window.carregarTarefas();
        return false;
    }
    if (!res.offline) window.somIniciarTarefa?.();
    window.mostrarToast(res.offline ? 'Ação salva no aparelho. Aguardando sincronização.' : msgToast);
    if (!res.offline) antesDeAtualizar?.();
    await window.carregarTarefas();
    return !res.offline;
}

window.verificarPontoParaOperar = function() {
    if (perfilAtual?.suiri_participa_missoes === false) { window.mostrarToast("Seu perfil não participa de missões.", "erro"); return false; }
    if (descansoAberto(registroPontoAtual) && !registroPontoAtual.horario_saida) {
        window.mostrarToast('Finalize o momento de descanso antes de trabalhar nas tarefas.', 'erro');
        return false;
    }
    if (perfilAtual?.is_admin || perfilAtual?.suiri_livre_ponto === false) return true;

    if (!registroPontoAtual || registroPontoAtual.horario_saida || (registroPontoAtual.status_turno !== 'presente' && registroPontoAtual.status_turno !== 'diaria_aprovada')) {
        window.mostrarToast("Você precisa registrar o ponto de entrada antes de iniciar ou ajudar em tarefas.", "erro");
        return false;
    }
    return true;
};

// Ver uma tarefa para administrá-la não concede participação na execução.
function missaoVisivel(tarefa) {
    return perfilAtual?.is_admin || perfilAtual?.is_socio || perfilAtual?.is_gerente
        || (!tarefa.destinado_a && (!tarefa.setor_destinado || tarefa.setor_destinado === 'todos'))
        || tarefa.destinado_a === usuarioAtual.id
        || tarefa.setor_destinado === (perfilAtual?.setor || 'frente');
}

function podePegarMissao(tarefa) {
    return perfilAtual?.suiri_participa_missoes !== false && tarefa?.status === 'pendente' && (!tarefa.assumido_por || tarefa.assumido_por === usuarioAtual.id)
        && missaoVisivel(tarefa);
}

function podeUnirMissao(tarefa) {
    return perfilAtual?.suiri_participa_missoes !== false && tarefa?.status === 'em_andamento' && !!tarefa.assumido_por && !tarefa.suiri_pausa_inicio
        && !participaDaMissao(tarefa) && missaoVisivel(tarefa);
}

function participaDaMissao(tarefa) {
    return tarefa.assumido_por === usuarioAtual.id
        || (Array.isArray(tarefa.ajudantes) && tarefa.ajudantes.includes(usuarioAtual.id));
}

function checklistDaTarefa(id) {
    return window.filtroTurno?.ficha(id)?.querySelector('.missao-detalhes')
        || document.getElementById(`card-tarefa-${id}`)?.querySelector('.missao-detalhes');
}

function confirmarTarefa(tarefa, finalizar) {
    const itens = (tarefa.subitens || []).map(item => {
        const opcional = itemObrigatorio(tarefa, item) ? '' : ' · Opcional';
        const status = finalizar ? (item.concluido ? ' · Concluído' : ' · Pendente') : '';
        return item.texto + opcional + status;
    });
    return confirmarOperacaoSuiri(
        finalizar ? 'Tem certeza que quer finalizar esta tarefa?' : 'Tem certeza que quer iniciar esta tarefa?',
        finalizar ? 'Finalizar tarefa' : 'Iniciar tarefa', tarefa.titulo, itens
    );
}

window.iniciarTarefa = async (id, botao) => {
    if (botao?.disabled || !window.verificarPontoParaOperar()) return;
    const uid = usuarioAtual?.id;
    const empresa = empresaAtualId;
    const tarefa = cacheTarefas.find(item => item.id === id);
    if (!uid || !podePegarMissao(tarefa)) return;
    if (!await confirmarTarefa(tarefa, false)) return;
    if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
    if (botao) botao.disabled = true;
    try {
        const assumida = await atualizarStatusTarefa(tarefa,
            {status: 'em_andamento', assumido_por: usuarioAtual.id, hora_inicio: new Date().toISOString(), ajudantes: []},
            'Tarefa assumida!', () => {
                const detalhes = checklistDaTarefa(id);
                if (detalhes) detalhes.open = true;
                const lista = 'lista-tarefas-em-servico';
                const toggle = document.querySelector(`[aria-controls="${lista}"]`);
                if (toggle && document.getElementById(lista)?.classList.contains('oculto')) {
                    window.toggleCategoriaTarefas(lista, toggle);
                }
            }
        );
        if (assumida && usuarioAtual?.id === uid && empresaAtualId === empresa
            && !document.getElementById('conteudo-operacional')?.classList.contains('oculto')) {
            window.abrirChecklistMissao(id);
        }
    } finally {
        if (botao) botao.disabled = false;
    }
};

window.entrarComoAjudante = async function(id, botao) {
    if (botao?.disabled || !usuarioAtual?.id || !window.verificarPontoParaOperar()) return;
    const uid = usuarioAtual.id;
    const empresa = empresaAtualId;
    const tarefa = cacheTarefas.find(t => t.id === id);
    if (!podeUnirMissao(tarefa)) return;
    const pedido = {p_tarefa: String(id), p_execucao: tarefa.suiri_execucao_pontos ?? null,
        p_responsavel: tarefa.assumido_por};
    if (botao) botao.disabled = true;
    try {
        const res = await window.executarOuOffline('tarefa_unir', pedido,
            () => cliente.rpc('suiri_unir_tarefa_v1', pedido));
        if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
        if (res.error) return window.mostrarToast(res.error.message, 'erro');
        if (res.offline) return window.mostrarToast('Pedido salvo no aparelho. Aguardando sincronização.');
        if (!res.data) {
            window.mostrarToast('A tarefa mudou. Confira a execução atual.', 'info');
            return window.carregarTarefas();
        }
        window.somIniciarTarefa?.();
        window.mostrarToast('Você se uniu à tarefa como ajudante.');
        await window.carregarTarefas();
        if (usuarioAtual?.id === uid && empresaAtualId === empresa
            && !document.getElementById('conteudo-operacional')?.classList.contains('oculto')) {
            window.abrirChecklistMissao(id);
        }
    } finally {
        if (botao) botao.disabled = false;
    }
};

const celebracoesTarefa = ['Parabéns! Tarefa concluída.', 'Boa! Mais uma tarefa feita.', 'Mandou bem! Tarefa finalizada.'];
const formatoXpTarefa = new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 2});

window.enviarConclusaoTarefaSuiri = function({id, dados, execucao}) {
    let consulta = cliente.from('tarefas').update(dados).eq('id', id).eq('status', 'em_andamento')
        .eq('assumido_por', usuarioAtual.id);
    if (execucao) consulta = consulta.eq('suiri_execucao_pontos', execucao);
    return consulta.select('id').maybeSingle();
};

window.celebrarConclusaoSuiri = function(execucao) {
    const uid = usuarioAtual?.id;
    const empresa = empresaAtualId;
    if (!uid || !empresa) return;
    window.somConcluirTarefa?.();
    const frase = celebracoesTarefa[Math.floor(Math.random() * celebracoesTarefa.length)];
    const celebracao = window.mostrarToast(frase, 'celebracao');
    if (!execucao) return;
    Promise.resolve(cliente.rpc('suiri_xp_da_tarefa_v1', {p_execucao: execucao})).then(({data, error}) => {
        const xp = Number(data);
        if (usuarioAtual?.id === uid && empresaAtualId === empresa && celebracao?.isConnected
            && !error && Number.isFinite(xp) && xp > 0) {
            celebracao.firstElementChild.textContent = `${frase} Você ganhou +${formatoXpTarefa.format(xp)} XP extra.`;
        }
    }).catch(() => {});
};

window.concluirTarefa = async function(id) {
    const uid = usuarioAtual?.id;
    const empresa = empresaAtualId;
    const tarefa = cacheTarefas.find(t => t.id === id);
    if (!uid || tarefa?.status !== 'em_andamento') return;
    if (tarefa.assumido_por !== uid) {
        const nomeDono = window.obterNomeColaborador(tarefa.assumido_por, 'quem iniciou');
        return window.mostrarToast(`Apenas ${nomeDono} pode finalizar esta tarefa.`, 'erro');
    }

    if (tarefa.suiri_pausa_inicio) return window.mostrarToast('Retome a tarefa antes de finalizar.', 'erro');
    if ((tarefa.subitens || []).some(item => itemObrigatorio(tarefa, item) && !item.concluido)) {
        return window.mostrarToast('Conclua os itens obrigatórios antes de finalizar.', 'erro');
    }

    if (!await confirmarTarefa(tarefa, true)) return;
    if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;

    if (tarefa.autonoma === true && !perfilAtual?.is_admin) {
        const {data: enviada, error: erroConclusao} = await window.enviarConclusaoTarefaSuiri({
            id, execucao: tarefa.suiri_execucao_pontos,
            dados: {status: 'aguardando_aprovacao', hora_fim: new Date().toISOString()}
        });

        if (erroConclusao) return window.mostrarToast('Não foi possível concluir: '+erroConclusao.message,'erro');
        if (!enviada) {
            window.mostrarToast('A tarefa mudou. Confira o estado atualizado.', 'info');
            return window.carregarTarefas();
        }
        if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
        const nomeExecutor = window.obterNomeColaborador(tarefa.assumido_por, 'Colaborador');
        const tituloAviso = `Aprovação de Tarefa Autônoma: ${tarefa.titulo}`;
        const msgAviso = `${nomeExecutor} concluiu a tarefa autônoma "${tarefa.titulo}". Necessária aprovação gerencial.`;

        const {error: erroAviso} = await cliente.from('avisos').insert([{
            titulo: tituloAviso,
            mensagem: msgAviso,
            setor_destino: 'todos',
            criado_por: usuarioAtual.id,
            empresa_id: empresaAtualId,
            lidos_por: [],
            tarefa_autonoma_id: tarefa.id
        }]);

        if (window.somConcluirTarefa) window.somConcluirTarefa();
        if (erroAviso) window.mostrarToast('A tarefa ficou pendente. Não foi possível confirmar o aviso.', 'erro');
        else window.mostrarToast('Tarefa enviada aos administradores para aprovação!');
        window.carregarTarefas();
        if (typeof window.carregarAvisos === 'function') window.carregarAvisos();
        return;
    }

    const payload = {
        id,
        execucao: tarefa.suiri_execucao_pontos,
        dados: {status: 'concluida', hora_fim: new Date().toISOString(), ultimo_reinicio: window.dataLocal()}
    };
    const resultado = await window.executarOuOffline('tarefa_concluir', payload,
        () => window.enviarConclusaoTarefaSuiri(payload));
    if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
    if (resultado.error) return window.mostrarToast('Não foi possível concluir: ' + resultado.error.message, 'erro');
    if (resultado.offline) {
        window.mostrarToast('Conclusão salva no aparelho. Aguardando sincronização.');
    } else if (!resultado.data) {
        window.mostrarToast('A tarefa mudou. Confira o estado atualizado.', 'info');
    } else {
        window.celebrarConclusaoSuiri(payload.execucao);
    }
    await window.carregarTarefas();
};

// ------------------ HOMOLOGAÇÃO DE TAREFA AUTÓNOMA ------------------
window.aprovarTarefaAutonoma = async function(tarefaId, avisoId) {
    const agora = new Date().toISOString();
    const {data: aprovada, error: erroTarefa} = await cliente.from('tarefas').update({
        status: 'concluida',
        hora_fim: agora
    }).eq('id', tarefaId).eq('status', 'aguardando_aprovacao').select('id').maybeSingle();

    if (erroTarefa) {
        return window.mostrarToast("Erro ao aprovar tarefa: " + erroTarefa.message, "erro");
    }

    if (!aprovada) {
        window.mostrarToast('Esta tarefa já saiu da fila de aprovação.', 'info');
        return window.carregarAvisos();
    }
    if (avisoId) {
        await cliente.from('avisos').delete().eq('id', avisoId);
    }

    if (window.somConcluirTarefa) window.somConcluirTarefa();
    window.mostrarToast("Tarefa autônoma aprovada com sucesso!");
    window.carregarTarefas();
    window.carregarAvisos();
};

window.transformarTarefaAutonomaEmRotina = async function(tarefaId, avisoId) {
    const agora = new Date().toISOString();
    const hojeStr = window.dataInstanteLocal(agora);
    const {data: aprovada, error: erroTarefa} = await cliente.from('tarefas').update({
        status: 'concluida',
        recorrente: true,
        horario_reinicio: '01:00',
        hora_fim: agora,
        ultimo_reinicio: hojeStr,
        autonoma: false
    }).eq('id', tarefaId).eq('status', 'aguardando_aprovacao').select('id').maybeSingle();

    if (erroTarefa) {
        return window.mostrarToast("Erro ao transformar em rotina: " + erroTarefa.message, "erro");
    }

    if (!aprovada) {
        window.mostrarToast('Esta tarefa já saiu da fila de aprovação.', 'info');
        return window.carregarAvisos();
    }
    if (avisoId) {
        await cliente.from('avisos').delete().eq('id', avisoId);
    }

    if (window.somConcluirTarefa) window.somConcluirTarefa();
    window.mostrarToast("Tarefa aprovada e transformada em Rotina Diária!");
    window.carregarTarefas();
    window.carregarAvisos();
};

window.reprovarTarefaAutonoma = async function(tarefaId, avisoId) {
    if (!tarefaId || !confirm('Rejeitar esta tarefa autônoma?')) return;
    const {data: rejeitada, error} = await cliente.from('tarefas').delete().eq('id', tarefaId)
        .eq('status', 'aguardando_aprovacao').select('id').maybeSingle();
    if (error) return window.mostrarToast('Não foi possível reprovar a tarefa: ' + error.message, 'erro');
    if (!rejeitada) {
        window.mostrarToast('Esta tarefa já saiu da fila de aprovação.', 'info');
        return window.carregarAvisos();
    }
    if (avisoId) {
        await cliente.from('avisos').delete().eq('id', avisoId);
    }

    window.mostrarToast("Tarefa autônoma reprovada.");
    window.carregarTarefas();
    window.carregarAvisos();
};

// ------------------ MOTOR AUTOMÁTICO DE REINÍCIO DIÁRIO ------------------
let ultimoResetAvisosDia = null;
try {
    ultimoResetAvisosDia = window.localStorage ? window.localStorage.getItem('SaborDaCosta_ResetAvisos') : null;
} catch (e) {
    ultimoResetAvisosDia = null;
}

let suiriReiniciando = false;
window.verificarReinicioTarefasRecorrentes = async function() {
    if (suiriReiniciando || !navigator.onLine) return;
    suiriReiniciando=true;
    try {
        const {data,error}=await cliente.rpc('suiri_reiniciar_rotinas');
        if(error) { console.warn('Rotinas não atualizadas:',error.message); return; }
        if(data>0) await window.carregarTarefas();
    } finally {suiriReiniciando=false;}
};

const reiniciosGestao = new Set();
function reinicioGestao(tarefa) {
    return !!(perfilAtual?.is_admin || perfilAtual?.is_gerente || perfilAtual?.is_socio)
        && ['em_andamento', 'concluida'].includes(tarefa?.status);
}
function podeReiniciarMissao(tarefa) {
    return reinicioGestao(tarefa) || (!!tarefa && window.podeSuiri('tarefas') && tarefa.status !== 'pendente'
        && (tarefa.status !== 'em_andamento' || tarefa.assumido_por === usuarioAtual.id));
}

window.reverterTarefa = async function(id) {
    const tarefa = cacheTarefas.find(item => item.id === id);
    if (!podeReiniciarMissao(tarefa) || reiniciosGestao.has(id)) return;
    const empresa=empresaAtualId, uid=usuarioAtual?.id;
    const gestao=reinicioGestao(tarefa);
    if (gestao && !navigator.onLine) return window.mostrarToast('Conecte-se para confirmar o reinício da missão.', 'info');
    const acao=tarefa.status==='concluida'?'Reabrir':'Reiniciar';
    if (!confirm(acao+' “'+tarefa.titulo+'”? A missão voltará para Pendentes, sem responsável pela execução e com as subtarefas desmarcadas. O histórico de conclusões será mantido.')) return;
    if (!gestao || window.suiriConfig?.ambiente==='demo') {
        return atualizarStatusTarefa(tarefa, {
            status: 'pendente', assumido_por: null, ajudantes: [], hora_inicio: null, hora_fim: null
        }, 'Tarefa reiniciada e subitens desmarcados.');
    }
    const mesmaSessao=()=>uid===usuarioAtual?.id && empresa===empresaAtualId;
    reiniciosGestao.add(id);
    try {
        const {data,error}=await cliente.rpc('suiri_reiniciar_missao_gestao_v1',{
            p_empresa:String(empresa),p_tarefa:id,p_estado:tarefa.status,
            p_execucao:tarefa.suiri_execucao_pontos??null,p_inicio:tarefa.hora_inicio??null,p_fim:tarefa.hora_fim??null
        });
        if (!mesmaSessao()) return;
        if(error) return window.mostrarToast(error.code==='42501'?'Seu perfil não pode reiniciar esta missão.':'Não foi possível confirmar o reinício. Atualize as missões.', 'erro');
        if(data===true) window.mostrarToast('Missão devolvida a Pendentes.');
        else window.mostrarToast('A missão mudou. Confira o estado atual antes de tentar novamente.', 'info');
        await window.carregarTarefas();
    } catch {
        if(mesmaSessao()) window.mostrarToast('Confira a conexão e atualize as missões antes de tentar de novo.', 'erro');
    } finally {reiniciosGestao.delete(id);}
};

window.apagarTarefa = async function(id) { 
    if(confirm("Confirmar exclusão desta tarefa?")) { 
        const {error}=await cliente.from('tarefas').delete().eq('id', id);
        if(error)return window.mostrarToast(error.message,'erro');
        window.mostrarToast("Tarefa excluída.");
        window.carregarTarefas(); 
    } 
};

// Cada ação confirma a alteração no servidor antes de redesenhar a lista.
window.acaoTarefaSuiri = async function(id, acao, subitem = null, controle = null) {
    if (controle?.disabled || !usuarioAtual?.id) return;
    const tarefa = cacheTarefas.find(item => item.id === id);
    if (tarefa?.status !== 'em_andamento' || !participaDaMissao(tarefa)) return;
    if (['pausar', 'retomar'].includes(acao) && tarefa.assumido_por !== usuarioAtual.id) return;
    if (acao === 'reabrir_item' && tarefa.subitens?.find(item => item.id === subitem)?.feito_por !== usuarioAtual.id) return;
    if (!navigator.onLine) {
        return window.mostrarToast('Conecte-se para registrar o horário da ação.', 'erro');
    }
    if (controle) controle.disabled = true;
    try {
        const resposta = await cliente.rpc('suiri_acao_tarefa_v1', {
            p_tarefa: id, p_acao: acao, p_subitem: subitem
        });
        if (resposta.error) window.mostrarToast(resposta.error.message, 'erro');
        await window.carregarTarefas();
    } finally {
        if (controle) controle.disabled = false;
    }
};

// ------------------ MENU FLUTUANTE ------------------
window.toggleMenuAdmin = function(id, event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    if (typeof window.somPop === 'function') window.somPop();

    const menuAtual = document.getElementById(`menu-admin-${id}`);
    const estavaAberto = menuAtual ? menuAtual.classList.contains('ativo') : false;

    document.querySelectorAll('.dropdown-admin').forEach(el => el.classList.remove('ativo'));
    document.querySelectorAll('.bloco-categoria-tarefas, .cartao-lista').forEach(el => {
        el.style.zIndex = '';
        el.style.position = '';
    });

    if (menuAtual && !estavaAberto) {
        menuAtual.classList.add('ativo');

        const cardPai = menuAtual.closest('.cartao-lista');
        const blocoCatPai = menuAtual.closest('.bloco-categoria-tarefas');

        if (blocoCatPai) {
            blocoCatPai.style.position = 'relative';
            blocoCatPai.style.zIndex = '99999';
        }
        if (cardPai) {
            cardPai.style.position = 'relative';
            cardPai.style.zIndex = '100000';
        }
    }
};

document.addEventListener('click', (e) => {
    if (!e.target.closest('.menu-dots-container')) {
        document.querySelectorAll('.dropdown-admin.ativo').forEach(el => el.classList.remove('ativo'));
        document.querySelectorAll('.bloco-categoria-tarefas, .cartao-lista').forEach(el => {
            el.style.zIndex = '';
            el.style.position = '';
        });
    }
});

// ------------------ CONTROLE DE SANFONA DAS CATEGORIAS ------------------
function chaveCategoriaMissao(idLista) {
    const sufixo = idLista === 'lista-tarefas-concluidas-main' ? '_resumo' : '';
    return `SaborDaCosta_cat_${usuarioAtual.id}_${idLista}${sufixo}`;
}

window.toggleCategoriaTarefas = function(idLista, btn) {
    if (window.somPop) window.somPop();
    const container = document.getElementById(idLista);
    if (!container) return;
    const abrir = container.classList.contains('oculto');
    container.classList.toggle('oculto', !abrir);
    btn.setAttribute('aria-expanded', String(abrir));

    window.filtroTurno?.selecionarVisivel();
    if (usuarioAtual?.id && !window.filtroTurno?.ativo()) {
        try {
            window.localStorage.setItem(chaveCategoriaMissao(idLista), abrir ? 'aberto' : 'fechado');
        } catch {}
    }
};

window.aplicarEstadoSanfonasTarefas = function() {
    if (!usuarioAtual?.id) return;

    for (const btn of document.querySelectorAll('.missao-categoria-toggle')) {
        const idLista = btn.getAttribute('aria-controls');
        const container = document.getElementById(idLista);
        if (!container) continue;
        let salvo;
        try {
            salvo = window.localStorage.getItem(chaveCategoriaMissao(idLista));
        } catch {}
        const ativa = idLista === 'lista-tarefas-em-servico' || idLista === 'lista-tarefas-abertura';
        const aberta = salvo ? salvo === 'aberto' : ativa && !!container.querySelector('.missao-tarefa');
        container.classList.toggle('oculto', !aberta);
        btn.setAttribute('aria-expanded', String(aberta));
    }
};

// ------------------ REORDENAÇÃO DE TAREFAS ------------------
let categoriaReordenarAtual = null;

window.abrirModalReordenar = function(categoria, event) {
    if (!window.podeSuiri('tarefas')) return;
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    if (window.somPop) window.somPop();

    categoriaReordenarAtual = categoria;
    const modal = document.getElementById('modal-reordenar');
    const container = document.getElementById('lista-drag-tarefas');
    const tituloModal = document.getElementById('titulo-modal-reordenar');
    if (!modal || !container) return;

    let nomeCat = "Abertura";
    if (categoria === 'bonus') nomeCat = "Manutenção";
    if (categoria === 'fechamento') nomeCat = "Fechamento";
    if (tituloModal) tituloModal.textContent = `Reordenar - ${nomeCat}`;

    const tarefasDaCat = (cacheTarefas || []).filter(t => (t.categoria || 'abertura') === categoria && t.status !== 'concluida' && t.status !== 'aguardando_aprovacao');
    tarefasDaCat.sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));

    container.innerHTML = '';
    if (tarefasDaCat.length === 0) {
        container.innerHTML = '<li class="status-texto" style="text-align:center; padding:16px;">Nenhuma tarefa ativa para reordenar.</li>';
    } else {
        tarefasDaCat.forEach(t => {
            const li = document.createElement('li');
            li.className = 'drag-item';
            li.draggable = true;
            li.dataset.tarefaId = t.id;
            li.innerHTML = `
                <span class="drag-handle">☰</span>
                <span style="flex:1;">${esc(t.titulo)}</span>
                <span class="missao-prioridade"></span>
            `;
            aplicarPrioridadeMissao(li, t);
            container.appendChild(li);
        });
        window.configurarDragAndDrop(container);
    }

    modal.classList.remove('oculto');
};

window.fecharModalReordenar = function() {
    document.getElementById('modal-reordenar')?.classList.add('oculto');
    categoriaReordenarAtual = null;
};

window.configurarDragAndDrop = function(container) {
    let itemArrastado = null;

    container.querySelectorAll('.drag-item').forEach(item => {
        item.addEventListener('dragstart', () => {
            itemArrastado = item;
            setTimeout(() => item.classList.add('dragging'), 0);
        });

        item.addEventListener('dragend', () => {
            item.classList.remove('dragging');
            itemArrastado = null;
        });

        item.addEventListener('touchstart', () => {
            itemArrastado = item;
            item.classList.add('dragging');
        }, { passive: true });

        item.addEventListener('touchend', () => {
            item.classList.remove('dragging');
            itemArrastado = null;
        });
    });

    container.addEventListener('dragover', (e) => {
        e.preventDefault();
        const aposElemento = obterElementoAposArrasto(container, e.clientY);
        if (!itemArrastado) return;
        if (aposElemento == null) {
            container.appendChild(itemArrastado);
        } else {
            container.insertBefore(itemArrastado, aposElemento);
        }
    });

    container.addEventListener('touchmove', (e) => {
        if (!itemArrastado) return;
        const toque = e.touches[0];
        const aposElemento = obterElementoAposArrasto(container, toque.clientY);
        if (aposElemento == null) {
            container.appendChild(itemArrastado);
        } else {
            container.insertBefore(itemArrastado, aposElemento);
        }
    }, { passive: true });
};

function obterElementoAposArrasto(container, y) {
    const elementosArrastaveis = [...container.querySelectorAll('.drag-item:not(.dragging)')];
    return elementosArrastaveis.reduce((maisProximo, filho) => {
        const caixa = filho.getBoundingClientRect();
        const deslocamento = y - caixa.top - caixa.height / 2;
        if (deslocamento < 0 && deslocamento > maisProximo.offset) {
            return { offset: deslocamento, element: filho };
        } else {
            return maisProximo;
        }
    }, { offset: Number.NEGATIVE_INFINITY }).element;
}

window.salvarReordenacao = async function() {
    if (!window.podeSuiri('tarefas')) return;
    const container = document.getElementById('lista-drag-tarefas');
    if (!container) return;

    const itens = container.querySelectorAll('.drag-item');
    if (itens.length === 0) return window.fecharModalReordenar();

    window.mostrarToast("Salvando nova ordem...");

    const updates = [];
    itens.forEach((li, index) => {
        const tId = li.dataset.tarefaId;
        if (tId) {
            updates.push(cliente.from('tarefas').update({ ordem: index }).eq('id', tId));
        }
    });

    const resultados = await Promise.all(updates);
    if (resultados.some(resultado => resultado.error)) {
        window.mostrarToast('Não foi possível salvar toda a ordem. Atualize a lista e tente novamente.', 'erro');
        return window.carregarTarefas();
    }
    if (window.somConcluirTarefa) window.somConcluirTarefa();
    window.mostrarToast("Ordem das tarefas atualizada!");
    window.fecharModalReordenar();
    window.carregarTarefas();
};

// ------------------ CARREGAMENTO E DESENHO DE TAREFAS COM EMPRESA_ID ------------------
const tempoRelativoMissao = new Intl.RelativeTimeFormat('pt-BR', {numeric: 'always'});
const dataRealizacaoMissao = new Intl.DateTimeFormat('pt-BR', {dateStyle: 'short', timeStyle: 'short'});
const limiteHistoricoMissao = 1000;
let consultaTarefasMissao = 0;
let realizacoesMissao = null;

function textoUltimaRealizacao(instante, agora = Date.now()) {
    const minutos = Math.max(0, Math.floor((agora - Date.parse(instante)) / 60000));
    if (minutos < 1) return 'Última realização agora';
    if (minutos < 60) return `Última realização ${tempoRelativoMissao.format(-minutos, 'minute')}`;
    if (minutos < 1440) return `Última realização ${tempoRelativoMissao.format(-Math.floor(minutos / 60), 'hour')}`;
    return `Última realização ${tempoRelativoMissao.format(-Math.floor(minutos / 1440), 'day')}`;
}

function ultimaRealizacaoDaTarefa(tarefa) {
    const atual = tarefa.status === 'concluida' && tarefa.hora_fim
        ? {concluida_em: tarefa.hora_fim, responsavel_id: tarefa.assumido_por} : null;
    const historica = realizacoesMissao?.uid === usuarioAtual?.id && realizacoesMissao?.empresa === empresaAtualId
        ? realizacoesMissao.porTarefa.get(String(tarefa.id)) : null;
    const dataAtual = Date.parse(atual?.concluida_em);
    const dataHistorica = Date.parse(historica?.concluida_em);
    if (Number.isFinite(dataAtual) && !(dataHistorica > dataAtual)) return atual;
    return Number.isFinite(dataHistorica) ? historica : null;
}

function formatarRealizacaoExata(realizacao) {
    const autor = window.obterNomeColaborador(realizacao.responsavel_id, '');
    const data = window.suiriGlobal?.instante(realizacao.concluida_em) ?? dataRealizacaoMissao.format(new Date(realizacao.concluida_em));
    return autor ? `${data} · ${autor}` : data;
}

window.carregarTarefas = async function({atualizarPainel = true, atualizarHistorico = true} = {}) {
    const uid = usuarioAtual?.id;
    const empresa = empresaAtualId;
    if (!uid || !empresa) return;
    const consulta = ++consultaTarefasMissao;
    const precisaHistorico = atualizarHistorico || realizacoesMissao?.uid !== uid || realizacoesMissao?.empresa !== empresa;
    const [tarefas, historico, ultimas] = await Promise.all([
        cliente.from('tarefas').select('*').eq('empresa_id', empresa)
            .order('ordem', {ascending: true}).order('criado_em', {ascending: false}),
        precisaHistorico ? cliente.from('suiri_historico_tarefas').select('registro').eq('empresa_id', empresa)
            .order('concluida_em', {ascending: false}).limit(limiteHistoricoMissao) : null,
        precisaHistorico ? cliente.rpc('suiri_ultima_realizacao_tarefas_v1') : null
    ]);
    if (consulta !== consultaTarefasMissao || usuarioAtual?.id !== uid || empresaAtualId !== empresa || tarefas.error) return;

    cacheTarefas = tarefas.data || [];
    if (precisaHistorico) {
        const registros = (historico.data || []).map(h => h.registro).filter(Boolean);
        const porTarefa = new Map(Object.entries(ultimas.data || {}));
        // Compatibilidade durante a troca de versão ou uma falha temporária da consulta dedicada.
        for (const registro of registros) {
            const id = String(registro.id);
            const arquivo = Date.parse(registro.hora_fim);
            const anterior = Date.parse(porTarefa.get(id)?.concluida_em);
            if (Number.isFinite(arquivo) && !(anterior >= arquivo)) {
                porTarefa.set(id, {concluida_em: registro.hora_fim, responsavel_id: registro.assumido_por});
            }
        }
        realizacoesMissao = {
            uid, empresa, porTarefa,
            completo: (!ultimas.error && !!ultimas.data) || (!historico.error && registros.length < limiteHistoricoMissao)
        };

        if (historico.error) console.warn('Histórico de aprendizado indisponível:', historico.error.message);
        const execucoes = new Map();
        for (const tarefa of [...cacheTarefas, ...registros]) execucoes.set(tarefa.id + '|' + tarefa.hora_fim, tarefa);
        window.calcularTempoMedioHistorico([...execucoes.values()]);
    }
    window.verificarReinicioTarefasRecorrentes?.();
    window.desenharTarefas(cacheTarefas);
    if (!window.filtroTurno) window.aplicarEstadoSanfonasTarefas();
    window.suiriCentral?.carregar();

    const painel = document.getElementById('conteudo-painel-ao-vivo');
    if (atualizarPainel && painel && !painel.classList.contains('oculto')) window.carregarPainelAoVivo();
};

window.abrirChecklistMissao = function(id) {
    if (window.filtroTurno?.destacar(id)) return;
    if (window.suiriMissaoFoco?.abrir(id)) return;
    const detalhes = checklistDaTarefa(id);
    if (!detalhes) return;
    detalhes.open = true;
    const alvo = detalhes.querySelector('.missao-acao-item[data-acao]:not([data-acao="reabrir_item"]):enabled')
        || detalhes.querySelector('summary');
    alvo?.focus();
};

window.abrirHistoricoMissao = function(id) {
    const tarefa = cacheTarefas.find(t => String(t.id) === String(id));
    const card = document.getElementById(`card-tarefa-${id}`);
    const dialog = document.getElementById('missao-historico');
    const uid = usuarioAtual?.id;
    const empresa = empresaAtualId;
    if (!tarefa || !card || !dialog || dialog.open || !uid || !empresa) return;

    const lista = dialog.querySelector('.missao-historico-lista');
    const mensagem = dialog.querySelector('.missao-historico-status');
    const mais = dialog.querySelector('.missao-historico-mais');
    const ultima = ultimaRealizacaoDaTarefa(tarefa);
    const tamanhoPagina = 10;
    const datas = new Set();
    let antes = null;
    let carregando = false;

    dialog.querySelector('.missao-historico-tarefa').textContent = tarefa.titulo;
    lista.replaceChildren();
    mais.hidden = true;
    dialog.showModal();

    function exibirRealizacao(realizacao) {
        const data = Date.parse(realizacao.concluida_em);
        if (!Number.isFinite(data) || datas.has(data)) return;
        datas.add(data);
        const item = document.createElement('li');
        const texto = document.createElement('time');
        texto.dateTime = realizacao.concluida_em;
        texto.textContent = formatarRealizacaoExata(realizacao);
        item.append(texto);
        lista.append(item);
    }

    async function carregar() {
        if (carregando) return;
        carregando = true;
        mais.disabled = true;
        mensagem.textContent = 'Carregando histórico…';
        let query = cliente.from('suiri_historico_tarefas')
            .select('concluida_em,responsavel_id:registro->>assumido_por')
            .eq('empresa_id', empresa).eq('tarefa_id', id).order('concluida_em', {ascending: false})
            .limit(tamanhoPagina + 1);
        if (antes) query = query.lt('concluida_em', antes);
        const {data, error} = await query;
        if (!dialog.open || mais.onclick !== carregar || usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;

        carregando = false;
        mais.disabled = false;
        if (error) {
            mensagem.textContent = 'Não foi possível carregar o histórico.';
            mais.textContent = 'Tentar novamente';
            mais.hidden = false;
            return;
        }

        const pagina = (data || []).slice(0, tamanhoPagina);
        if (!antes && ultima && (!pagina.length || Date.parse(ultima.concluida_em) > Date.parse(pagina[0].concluida_em))) {
            exibirRealizacao(ultima);
        }
        pagina.forEach(exibirRealizacao);
        antes = pagina.at(-1)?.concluida_em;
        mensagem.textContent = lista.children.length ? '' : 'Ainda não há realizações registradas.';
        mais.textContent = 'Carregar mais';
        mais.hidden = !(data?.length > tamanhoPagina);
    }

    mais.onclick = carregar;
    void carregar();
};

function renderizarChecklistMissao(tarefa, podeRegistrar) {
    const subitens = Array.isArray(tarefa.subitens) ? tarefa.subitens : [];
    const tarefaJS = window.atributoJS(tarefa.id);
    const contagemPorPessoa = new Map();
    const itens = subitens.map(subitem => {
        const {concluido, feito_por: autor} = subitem;
        if (concluido && autor) contagemPorPessoa.set(autor, (contagemPorPessoa.get(autor) || 0) + 1);
        const textoItem = esc(subitem.texto) + (itemObrigatorio(tarefa, subitem) ? '' : '<small class="missao-item-opcional">Opcional</small>');
        const andamento = concluido || subitem.iniciado_em ? esc(dadosHistoricosSubitem(subitem)).replace(/(\d) (s|min|h)\b/g, '$1 $2') : '';
        const rotulo = `<span><span class="missao-item-marca" aria-hidden="true"></span>${textoItem}${andamento ? `<small>${andamento}</small>` : ''}</span>`;
        const podeReabrir = autor === usuarioAtual.id;
        if (!podeRegistrar || (concluido && !podeReabrir)) {
            return `<li><span aria-label="${concluido ? 'Feito' : 'Pendente'}">${concluido ? '✓' : '○'}</span>${rotulo}</li>`;
        }
        const acao = concluido ? 'reabrir_item' : subitem.iniciado_em ? 'concluir_item' : 'iniciar_item';
        const nomeAcao = concluido ? 'Refazer' : subitem.iniciado_em ? 'Finalizar' : 'Iniciar';
        return `<li class="missao-item-interativo">${rotulo}
            <button type="button" class="btn-acao missao-acao-item" data-acao="${acao}" data-subitem="${esc(subitem.id)}"
                aria-label="${nomeAcao} subtarefa: ${esc(subitem.texto)}"
                onclick="window.acaoTarefaSuiri(${tarefaJS}, '${acao}', ${window.atributoJS(subitem.id)}, this)">${nomeAcao}</button>
        </li>`;
    }).join('');
    return {itens, contagemPorPessoa};
}

function instrucaoDaMissao(tarefa) {
    const instrucao = tarefa.instrucao?.trim();
    return instrucao && instrucao !== 'null'
        ? `<p class="missao-instrucao">${esc(instrucao)}</p>` : '';
}

const relogioOperacaoPadrao = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

const relogioOperacao = {format:valor=>window.suiriGlobal?.regiaoAtual?.fuso
    ? window.suiriCalendario.civil(valor) : relogioOperacaoPadrao.format(valor)};

function somarDiasDeRotina(data, dias) {
    const dia = new Date(data + 'T00:00:00Z');
    dia.setUTCDate(dia.getUTCDate() + dias);
    return dia.toISOString().slice(0, 10);
}

function configurarPrazoMissao(dados, tarefa, pausada) {
    const inicio = Date.parse(tarefa.suiri_pontos_inicio || tarefa.hora_inicio);
    if (tarefa.status !== 'em_andamento' || !Number.isFinite(inicio)) return false;
    dados.inicioPrazoMissao = String(inicio);
    const limite = tarefa.horario_limite_alerta?.slice(0, 5);
    if (limite) {
        const [data, hora] = relogioOperacao.format(inicio).split(' ');
        const previsto = tarefa.suiri_inicio_previsto?.slice(0, 5);
        const diaLimite = previsto && limite < previsto && hora.slice(0, 5) >= previsto
            ? somarDiasDeRotina(data, 1) : data;
        dados.limiteMissao = diaLimite + ' ' + limite + ':00';
    }
    const estimativa = Date.parse(tarefa.suiri_prazo_execucao);
    if (!pausada && Number.isFinite(estimativa)) {
        dados.prazoExecucao = String(estimativa + (Number(tarefa.suiri_pausa_total_ms) || 0));
    }
    return !!(dados.limiteMissao || dados.prazoExecucao);
}

function situacaoPrazoMissao(dados, agora, horarioOperacao) {
    const iniciou = agora >= Number(dados.inicioPrazoMissao);
    const limite = dados.limiteMissao;
    const passouLimite = iniciou && !!limite && horarioOperacao >= limite;
    const minutos = Math.floor((agora - Number(dados.prazoExecucao)) / 60000);
    const atrasada = passouLimite || iniciou && minutos >= 0;
    return {passouLimite, limite, minutos, atrasada};
}

function atualizarAlertaMissao(card, agora, horarioOperacao) {
    const aviso = card.querySelector('.suiri-prazo-aviso');
    if (!aviso) return;
    const {passouLimite, limite, minutos, atrasada} = situacaoPrazoMissao(card.dataset, agora, horarioOperacao);
    card.classList.toggle('tarefa-atrasada-alerta', atrasada);
    aviso.hidden = !atrasada;
    card.querySelector('.btn-whats')?.classList.toggle('oculto', !passouLimite);
    if (atrasada) {
        const texto = passouLimite ? `Atrasada · limite às ${limite.slice(11, 16)}` : `Atrasada há ${minutos} min`;
        if (aviso.textContent !== texto) aviso.textContent = texto;
    }
}

window.desenharTarefas = function(tarefas) {
    const temPermissaoGerencial = perfilAtual?.is_admin || perfilAtual?.is_socio || perfilAtual?.is_gerente;
    const podeGerirTarefas = window.podeSuiri('tarefas');
    const editor = document.getElementById('form-nova-tarefa');
    document.getElementById('btn-toggle-form-tarefa')?.classList.toggle('oculto', !podeGerirTarefas);
    if (!podeGerirTarefas) editor?.classList.add('oculto');
    document.querySelectorAll('#lista-tarefas .missao-reordenar').forEach(btn => btn.classList.toggle('oculto', !podeGerirTarefas));
    const agora = Date.now();
    const horarioOperacao = relogioOperacao.format(agora);

    const tarefasFiltradas = tarefas.filter(missaoVisivel);
    window.filtroTurno?.antesDeDesenhar();

    const detalhesAbertos = new Set([...document.querySelectorAll('#lista-tarefas .missao-detalhes[open]')]
        .map(detalhe => detalhe.closest('.cartao-lista').id));
    const historicoCompleto = realizacoesMissao?.uid === usuarioAtual?.id
        && realizacoesMissao?.empresa === empresaAtualId && realizacoesMissao.completo;
    const contEmServico = document.getElementById('lista-tarefas-em-servico');
    const contConcluidasMain = document.getElementById('lista-tarefas-concluidas-main');
    const sessaoItens = JSON.stringify([usuarioAtual?.id, empresaAtualId]);
    const progressoAnterior = contEmServico?.dataset.progressoSessao === sessaoItens
        ? window.suiriMissaoFoco?.capturarProgresso(contEmServico) : null;
    if (contEmServico) {
        contEmServico.dataset.progressoSessao = sessaoItens;
        contEmServico.innerHTML = '';
    }
    if(contConcluidasMain) contConcluidasMain.innerHTML = '';

    const statusCat = {
        abertura: {pendentes: 0, contador: document.getElementById('contador-abertura'), container: document.getElementById('lista-tarefas-abertura')},
        bonus: {pendentes: 0, contador: document.getElementById('contador-bonus'), container: document.getElementById('lista-tarefas-bonus')},
        fechamento: {pendentes: 0, contador: document.getElementById('contador-fechamento'), container: document.getElementById('lista-tarefas-fechamento')}
    };

    Object.values(statusCat).forEach(c => { if(c.container) c.container.innerHTML = ''; });

    let totalEmServico = 0;
    let totalConcluidasGeral = 0;

    tarefasFiltradas.forEach(tarefa => {
        const card = document.createElement('div');
        card.id = `card-tarefa-${tarefa.id}`;
        const responsavelNome = window.obterNomeColaborador(tarefa.assumido_por, '');
        const ajudantesLista = Array.isArray(tarefa.ajudantes) ? tarefa.ajudantes : [];
        
        const limite = tarefa.horario_limite_alerta?.slice(0, 5);
        const pausada = tarefa.status === 'em_andamento' && !!tarefa.suiri_pausa_inicio;
        const temPrazo = configurarPrazoMissao(card.dataset, tarefa, pausada);

        const concluida = tarefa.status === 'concluida';
        const aguardaAprovacao = tarefa.status === 'aguardando_aprovacao';
        const emAndamento = tarefa.status === 'em_andamento';
        const emAberto = !concluida && !aguardaAprovacao;
        const recorrencia = (tarefa.horario_reinicio || '01:00').slice(0, 5);
        const tarefaJS = window.atributoJS(tarefa.id);
        const ultima = ultimaRealizacaoDaTarefa(tarefa);
        const subitens = Array.isArray(tarefa.subitens) ? tarefa.subitens : [];

        const participa = participaDaMissao(tarefa);
        const podeRegistrar = emAndamento && !pausada && participa;
        const mostrarProgresso = emAndamento && subitens.length && (participa || podeGerirTarefas);
        if (mostrarProgresso) card.dataset.progressoTarefa = tarefa.id;
        const pendentes = subitens.filter(item => itemObrigatorio(tarefa, item) && !item.concluido).length;
        const temObrigatoriosPendentes = pendentes > 0;
        let textoStatus = '';
        let acoes = '';
        if (emAndamento) {
            const nomesAjudantes = ajudantesLista.map(id => window.obterNomeColaborador(id, 'Colega')).join(', ');
            textoStatus = `${pausada ? 'Pausada · com' : 'Com'} ${esc([responsavelNome || 'a equipe', nomesAjudantes].filter(Boolean).join(' · '))}`;
            if (tarefa.assumido_por === usuarioAtual.id) {
                if (!pausada && !temObrigatoriosPendentes) {
                    acoes = `<button type="button" class="btn-acao btn-concluir" onclick="window.concluirTarefa(${tarefaJS})">Finalizar tarefa</button>`;
                }
                acoes += `<button type="button" class="btn-secundario" onclick="window.acaoTarefaSuiri(${tarefaJS}, '${pausada ? 'retomar' : 'pausar'}', null, this)">${pausada ? 'Retomar tarefa' : 'Pausar tarefa'}</button>`;
            }
            if (podeUnirMissao(tarefa)) {
                acoes += `<button type="button" class="btn-secundario" onclick="window.entrarComoAjudante(${tarefaJS}, this)">Unir-se</button>`;
            }
        } else if (aguardaAprovacao) {
            textoStatus = 'Aguardando aprovação';
        } else if (podePegarMissao(tarefa)) {
            acoes = `<button type="button" class="btn-acao btn-iniciar" onclick="window.iniciarTarefa(${tarefaJS}, this)">Pegar</button>`;
        }

        const previsaoSalva = emAndamento && Number(tarefa.suiri_tempo_previsto_min);
        const detalhesExecucao = [];
        let proximaReabertura = '';
        if (tarefa.recorrente) {
            const intervalo = tarefa.suiri_intervalo_reinicio_dias ?? 1;
            detalhesExecucao.push(intervalo === 1 ? `Reabre no dia seguinte às ${esc(recorrencia)}`
                : `Reabre ${esc(intervalo)} dias após a conclusão, às ${esc(recorrencia)}`);
            const fim = Date.parse(tarefa.hora_fim);
            if (concluida && Number.isFinite(fim)) {
                const data = somarDiasDeRotina(relogioOperacao.format(fim).slice(0, 10), intervalo);
                proximaReabertura = `Próxima reabertura · ${data.split('-').reverse().join('/')} às ${esc(recorrencia)}`;
            }
        }
        if (tarefa.autonoma) detalhesExecucao.push('Tarefa autônoma');
        if (emAberto) {
            const infoTempo = previsaoSalva
                ? {minutos: previsaoSalva, temHistorico: true}
                : window.obterTempoEstimadoAjustado(tarefa);
            const duracao = window.formatarTempoDuracao(infoTempo.minutos);
            if (duracao) {
                detalhesExecucao.push(infoTempo.temHistorico
                    ? `${previsaoSalva ? 'Prazo estimado' : 'Média'} de ${duracao}`
                    : `Estimativa inicial de ${duracao} · ${infoTempo.totalExecucoes}/3 realizações para calcular a média`);
            }
        }

        const {itens, contagemPorPessoa} = renderizarChecklistMissao(tarefa, podeRegistrar);
        const relatoColaborativo = contagemPorPessoa.size > 1
            ? [...contagemPorPessoa].map(([id, total]) => `${esc(window.obterNomeColaborador(id))} · ${total} de ${subitens.length}`).join(' / ')
            : '';
        const faltam = pendentes === 1 ? 'Falta 1 etapa obrigatória' : `Faltam ${pendentes} etapas obrigatórias`;
        const etapas = subitens.length === 1 ? '1 etapa' : `${subitens.length} etapas`;
        const descricaoEtapas = !emAndamento ? (subitens.length ? etapas : '')
            : temObrigatoriosPendentes ? faltam
            : pausada ? '' : tarefa.assumido_por === usuarioAtual.id ? 'Pronta para finalizar' : subitens.some(i => itemObrigatorio(tarefa,i)) ? 'Obrigatórias concluídas' : '';
        const setor = tarefa.setor_destinado && tarefa.setor_destinado !== 'todos'
            ? window.suiriSegmentos?.rotulo(tarefa.setor_destinado) ?? tarefa.setor_destinado : '';
        const destinatario = tarefa.destinado_a ? window.obterNomeColaborador(tarefa.destinado_a, '') : '';
        const meta = [setor && esc(setor)];
        if (concluida && responsavelNome) meta.push(`Por ${esc(responsavelNome)}`);
        if (destinatario) meta.push(`Para ${esc(destinatario)}`);
        if (emAberto && tarefa.suiri_inicio_previsto) meta.push(`Início previsto às ${esc(tarefa.suiri_inicio_previsto.slice(0, 5))}`);
        if (emAberto && limite) meta.push(`Limite às ${esc(limite)}`);
        const metaHTML = meta.filter(Boolean).join(' · ');
        const realizacaoHTML = ultima
            ? `<time class="missao-ultima-realizacao" datetime="${esc(ultima.concluida_em)}">${textoUltimaRealizacao(ultima.concluida_em)}</time>`
            : `<span class="missao-ultima-realizacao">${historicoCompleto && !concluida ? 'Ainda não realizada' : 'Última realização indisponível'}</span>`;

        let btnCobrarWhatsHTML = '';
        if (card.dataset.limiteMissao && temPermissaoGerencial) {
            const idAlvo = tarefa.assumido_por || tarefa.destinado_a;
            const colabAlvo = idAlvo ? mapaPerfis[idAlvo] : null;
            if (colabAlvo && colabAlvo.telefone_whatsapp) {
                btnCobrarWhatsHTML = `
                    <button class="btn-whats oculto" onclick="window.cobrarTarefaWhatsApp(${window.atributoJS(colabAlvo.telefone_whatsapp)}, ${window.atributoJS(colabAlvo.nome)}, ${window.atributoJS(tarefa.titulo)}, ${window.atributoJS(limite)})">
                        Cobrar pelo WhatsApp
                    </button>
                `;
            }
        }


        if (reinicioGestao(tarefa)) {
            acoes += `<button type="button" class="btn-secundario" onclick="event.stopPropagation(); window.reverterTarefa(${tarefaJS})"><span aria-hidden="true">↻</span> ${concluida ? 'Reabrir tarefa' : 'Reiniciar tarefa'}</button>`;
        }
        let controlesAdminHTML = '';
        if (podeGerirTarefas) {
            const btnReverter = !reinicioGestao(tarefa) && podeReiniciarMissao(tarefa)
                ? `<button type="button" class="dropdown-item" onclick="event.stopPropagation(); window.reverterTarefa('${tarefa.id}')">🔄 Reiniciar Tarefa</button>` 
                : '';
                
            controlesAdminHTML = `
            <div class="menu-dots-container">
                <button type="button" class="btn-dots" aria-label="Opções da tarefa" onclick="event.stopPropagation(); window.toggleMenuAdmin('${tarefa.id}', event)">⋮</button>
                <div id="menu-admin-${tarefa.id}" class="dropdown-admin" onclick="event.stopPropagation()">
                    <button type="button" class="dropdown-item" onclick="window.editarTarefaCompleta(${tarefaJS})">Editar tarefa</button>
                    ${btnReverter}
                    <button type="button" class="dropdown-item dropdown-item-erro" onclick="window.apagarTarefa('${tarefa.id}')">🗑️ Excluir Tarefa</button>
                </div>
            </div>`;
        }

        card.className = `cartao-lista missao-tarefa${concluida ? ' missao-tarefa-concluida' : ''}`;
        card.toggleAttribute('data-em-aberto', emAberto);
        const executando = emAndamento && participa;
        const aberta = detalhesAbertos.has(card.id);
        const titulo = esc(tarefa.titulo);
        const prazo = limite && emAberto ? `<span class="turno-limite">Até ${esc(limite)}</span>` : '';
        const ultimaExata = ultima ? `<p class="missao-metadados">${esc(formatarRealizacaoExata(ultima))}</p>` : '';
        const estado = textoStatus || (concluida ? 'Concluída' : 'Pendente');
        const progresso = mostrarProgresso ? window.suiriMissaoFoco?.progresso(tarefa) || '' : '';
        const nota = (emAndamento && tarefa.assumido_por === usuarioAtual.id && !ajudantesLista.length)
            ? (pausada ? 'Em pausa' : 'Com você') : textoStatus;
        card.toggleAttribute('data-executando', executando);
        card.innerHTML = `
            <div class="missao-tarefa-cabecalho">
                <div class="missao-tarefa-resumo">
                    <div class="turno-situacao">
                        <strong class="missao-prioridade"></strong>
                        ${prazo}
                        ${nota ? `<span class="missao-status">${nota}</span>` : ''}
                        ${emAndamento ? `<span class="turno-relogio"><span class="sr-only">Tempo ativo </span>
                            <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="8" r="6.6"/><path d="M8 4v4l2.5 1.5"/></svg>
                            <span class="missao-tempo-ativo" data-tarefa="${esc(tarefa.id)}">${duracaoTarefaSuiri(window.tempoAtivoTarefa(tarefa)) || 'sem registro'}</span>
                        </span>` : ''}
                    </div>
                    <h5><button type="button" class="suiri-missao-titulo-abrir">
                        ${concluida ? '<span class="missao-concluida-marca" aria-hidden="true">✓</span>' : ''}${titulo}
                    </button></h5>
                    ${concluida && metaHTML ? `<p class="missao-metadados">${metaHTML}</p>` : ''}
                    ${!concluida && descricaoEtapas ? `<span class="turno-restantes">${descricaoEtapas}</span>` : ''}
                    ${temPrazo ? '<span class="suiri-prazo-aviso" hidden></span>' : ''}
                    ${progresso ? `<div class="turno-barras">${progresso}</div>` : ''}
                </div>
                ${controlesAdminHTML}
            </div>
            ${btnCobrarWhatsHTML}
            <div class="missao-ficha">
                <div class="turno-ficha-topo">
                    <div class="turno-situacao"><strong class="missao-prioridade"></strong><span>${estado}</span></div>
                    <h3>${titulo}</h3>
                    ${emAndamento && descricaoEtapas ? `<p>${descricaoEtapas}</p>` : ''}
                    ${progresso}
                </div>
                <details class="missao-detalhes" ${aberta ? 'open' : ''}>
                    <summary>Detalhes da tarefa</summary>
                    ${metaHTML ? `<p class="missao-metadados${concluida ? ' turno-ja-exibido' : ''}">${metaHTML}</p>` : ''}
                    ${proximaReabertura ? `<p class="missao-metadados">${proximaReabertura}</p>` : ''}
                    ${instrucaoDaMissao(tarefa)}
                    ${itens ? `<ul class="missao-itens">${itens}</ul>` : '<p class="missao-metadados">Sem subtarefas.</p>'}
                    ${relatoColaborativo ? `<p class="missao-metadados">${relatoColaborativo}</p>` : ''}
                    <div class="missao-informacoes">
                        ${realizacaoHTML}${ultimaExata}
                        ${detalhesExecucao.length ? `<p class="missao-metadados">${detalhesExecucao.join(' · ')}</p>` : ''}
                    </div>
                    <button type="button" class="missao-historico-link" onclick="window.abrirHistoricoMissao(${tarefaJS})">Ver histórico</button>
                </details>
                ${acoes ? `<div class="missao-acoes">${acoes}</div>` : ''}
            </div>
        `;
        const prioridade = aplicarPrioridadeMissao(card, tarefa);
        card.querySelector('.turno-ficha-topo .missao-prioridade').textContent = prioridade;
        window.filtroTurno?.indexar(card, tarefa);
        if (temPrazo) atualizarAlertaMissao(card, agora, horarioOperacao);

        if (concluida) {
            totalConcluidasGeral++;
            contConcluidasMain?.appendChild(card);
        } else if (emAndamento || aguardaAprovacao) {
            totalEmServico++;
            contEmServico?.appendChild(card);
        } else {
            const target = statusCat[tarefa.categoria] || statusCat.abertura;
            target.pendentes++;
            target.container?.appendChild(card);
        }
    });

    // Contar só os cartões visíveis para esta pessoa, mesmo quando o grupo está recolhido.
    for (const botao of document.querySelectorAll('#lista-tarefas .missao-categoria-toggle')) {
        const lista = document.getElementById(botao.getAttribute('aria-controls'));
        const urgentes = lista.querySelectorAll('[data-em-aberto][data-prioridade="1"]').length;
        let aviso = botao.querySelector('.missao-prioridade');
        if (!urgentes) {
            aviso?.remove();
            continue;
        }
        if (!aviso) {
            aviso = document.createElement('span');
            aviso.className = 'missao-prioridade';
            aviso.dataset.prioridade = '1';
            botao.append(aviso);
        }
        aviso.textContent = urgentes === 1 ? '1 urgente' : `${urgentes} urgentes`;
    }

    Object.values(statusCat).forEach(c => {
        if (c.contador) c.contador.textContent = c.pendentes;
        if (c.pendentes === 0 && c.container) {
            c.container.innerHTML = '<p class="missao-vazio">Nenhuma tarefa pendente nesta etapa.</p>';
        }
    });

    const elContEmServico = document.getElementById('contador-em-servico');
    if (elContEmServico) elContEmServico.textContent = totalEmServico;
    if (totalEmServico === 0 && contEmServico) {
        contEmServico.innerHTML = '<p class="missao-vazio">Nenhuma tarefa em andamento.</p>';
    }

    const elContConcluidasMain = document.getElementById('contador-concluidas-main');
    if (elContConcluidasMain) elContConcluidasMain.textContent = totalConcluidasGeral;
    if (totalConcluidasGeral === 0 && contConcluidasMain) {
        contConcluidasMain.innerHTML = '<p class="missao-vazio">Nenhuma tarefa concluída no turno.</p>';
    }
    window.filtroTurno?.atualizar();
    if (progressoAnterior) window.suiriMissaoFoco?.animarProgresso(contEmServico, progressoAnterior);
    window.suiriMissaoFoco?.atualizar(tarefas);
};

// Disparo de mensagem no WhatsApp em caso de cobrança
window.cobrarTarefaWhatsApp = function(telefone, nome, titulo, limite) {
    if (!telefone) return window.mostrarToast("Colaborador sem WhatsApp cadastrado.", "erro");
    const numLimpo = telefone.replace(/\D/g, '');
    const numFinal = numLimpo.startsWith('55') ? numLimpo : '55' + numLimpo;
    const msg = `Olá, ${nome}! A tarefa *"${titulo}"* estava prevista para até às *${limite}* e encontra-se pendente no Suiri. Tudo certo por aí?`;
    window.open(`https://wa.me/${numFinal}?text=${encodeURIComponent(msg)}`, '_blank');
};

// ------------------ PAINEL AO VIVO ------------------
let cacheTimelineOperacionalDia = [];

function atualizarPrazoVisivelSuiri() {
    if (document.hidden || !usuarioAtual) return;
    const agora = Date.now();
    for (const hora of document.querySelectorAll('time.missao-ultima-realizacao')) {
        const texto = textoUltimaRealizacao(hora.dateTime, agora);
        if (hora.textContent !== texto) hora.textContent = texto;
    }
    const tarefasComPrazo = document.querySelectorAll('[data-limite-missao], [data-prazo-execucao]');
    if (tarefasComPrazo.length) {
        const horarioOperacao = relogioOperacao.format(agora);
        for (const card of tarefasComPrazo) atualizarAlertaMissao(card, agora, horarioOperacao);
    }
}
window.setInterval(atualizarPrazoVisivelSuiri, 15000);

window.setInterval(() => {
    if (document.hidden || !usuarioAtual) return;
    const relogios = document.querySelectorAll('.missao-tempo-ativo');
    if (!relogios.length) return;
    const agora = Date.now();
    const tarefasPorId = new Map(cacheTarefas.map(tarefa => [String(tarefa.id), tarefa]));
    for (const relogio of relogios) {
        const tarefa = tarefasPorId.get(relogio.dataset.tarefa);
        if (!tarefa) continue;
        const texto = duracaoTarefaSuiri(window.tempoAtivoTarefa(tarefa, agora)) || 'sem registro';
        if (relogio.textContent !== texto) relogio.textContent = texto;
    }
}, 1000);

const periodoHistorico = document.getElementById('suiri-historico-periodo');
const formularioHistorico = document.getElementById('suiri-historico-form');
const statusHistorico = formularioHistorico.querySelector('[role="status"]');
const formatoHoraHistorico = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const intervaloHistoricoValido = (inicio, fim) =>
    formatoHoraHistorico.test(inicio) && formatoHoraHistorico.test(fim) && inicio < fim;
const chaveHistorico = () => usuarioAtual && empresaAtualId
    ? `suiri-historico-ao-vivo:${empresaAtualId}:${usuarioAtual.id}` : '';

function horariosHistorico(padrao) {
    try {
        const salvo = JSON.parse(localStorage.getItem(chaveHistorico()));
        if (intervaloHistoricoValido(salvo?.inicio, salvo?.fim)) return salvo;
    } catch { /* Usa o padrão quando a preferência local está indisponível. */ }
    return {inicio: padrao.suiri_historico_inicio, fim: padrao.suiri_historico_fim};
}

function atualizarCamposHistorico({inicio, fim}) {
    formularioHistorico.elements.inicio.value = inicio;
    formularioHistorico.elements.fim.value = fim;
}

formularioHistorico.addEventListener('submit', evento => {
    evento.preventDefault();
    const chave = chaveHistorico();
    if (!chave || !window.podeSuiri('inspecao')) return;
    const {inicio, fim} = Object.fromEntries(new FormData(formularioHistorico));
    if (!intervaloHistoricoValido(inicio, fim)) {
        statusHistorico.textContent = 'Escolha o início e o fim no mesmo dia, com o início antes do fim.';
        return;
    }
    try {
        localStorage.setItem(chave, JSON.stringify({inicio, fim}));
        statusHistorico.textContent = 'Seu período foi salvo neste aparelho.';
        void window.carregarPainelAoVivo();
    } catch {
        statusHistorico.textContent = 'Não foi possível guardar a preferência neste aparelho.';
    }
});

document.getElementById('suiri-historico-restaurar').addEventListener('click', () => {
    const chave = chaveHistorico();
    if (!chave || !window.podeSuiri('inspecao')) return;
    try {
        localStorage.removeItem(chave);
        atualizarCamposHistorico(horariosHistorico(window.suiriConfiguracoes.horarios()));
        statusHistorico.textContent = 'Período padrão da empresa restaurado.';
        void window.carregarPainelAoVivo();
    } catch {
        statusHistorico.textContent = 'Não foi possível restaurar o período neste aparelho.';
    }
});

function estadoSubitemPainel(tarefa, item) {
    if (item.concluido) return ['concluida', 'Concluída'];
    if (!Number.isFinite(Date.parse(item.iniciado_em))) return ['nao-iniciada', 'Não iniciada'];
    if (tarefa.status !== 'em_andamento') return ['iniciada', 'Não concluída'];
    return ['iniciada', tarefa.suiri_pausa_inicio ? 'Pausada' : 'Em execução'];
}

function subtarefasPainel(tarefa, visiveis) {
    const itens = Array.isArray(tarefa.subitens) ? tarefa.subitens : [];
    if (!itens.length) return '<p class="linha-tempo-subitens">Sem subtarefas registradas.</p>';
    const lista = itens.map(item => {
        const [estado, rotulo] = estadoSubitemPainel(tarefa, item);
        const tipo = itemObrigatorio(tarefa, item) ? 'Obrigatória' : 'Opcional';
        const detalhes = [tipo, dadosHistoricosSubitem(item, visiveis)].filter(Boolean).join(' · ');
        return `<li data-estado="${estado}">
            <div><strong>${esc(item.texto)}</strong><span>${rotulo}</span></div>
            <small>${esc(detalhes)}</small>
        </li>`;
    }).join('');
    return `<ul class="linha-tempo-subitens">${lista}</ul>`;
}

function participantesPainel(tarefa, visiveis) {
    const responsavel = visiveis.has(tarefa.assumido_por) ? tarefa.assumido_por : null;
    const ajudantes = Array.isArray(tarefa.ajudantes)
        ? [...new Set(tarefa.ajudantes.filter(id => visiveis.has(id) && id !== responsavel))]
        : [];
    const ids = [responsavel, ...ajudantes].filter(Boolean);
    const tipo = ids.length > 1 ? 'Em grupo' : 'Individual';
    const nomes = ajudantes.map(id => window.obterNomeColaborador(id, 'Colega')).join(', ');
    const dono = responsavel ? `<span>${tipo} · Responsável: ${esc(window.obterNomeColaborador(responsavel, 'Equipe'))}</span>` : '';
    return {responsavel, ids, info: dono + (nomes ? `<span>Apoio: ${esc(nomes)}</span>` : '')};
}

function detalhesMissoesPainel(tarefas, visiveis) {
    return tarefas.map(tarefa => {
        const inicio = Date.parse(tarefa.hora_inicio);
        const horarios = [
            Number.isFinite(inicio) && 'Início às ' + horaRegistroMissao.format(inicio),
            tarefa.horario_limite_alerta && 'Limite às ' + tarefa.horario_limite_alerta.slice(0, 5)
        ].filter(Boolean).join(' · ');
        const {info} = participantesPainel(tarefa, visiveis);
        return `<section class="colab-missao-detalhes">
            <h5>${esc(tarefa.titulo)}${tarefa.suiri_pausa_inicio ? ' · Pausada' : ''}</h5>
            <div class="colab-missao-meta">${info}${esc(horarios)}</div>
            ${instrucaoDaMissao(tarefa)}
            ${subtarefasPainel(tarefa, visiveis)}
        </section>`;
    }).join('');
}

// A filtragem atua só nos cartões. O histórico mantém o funcionário e o período escolhidos.
const filtrosPainel = document.getElementById('painel-filtros');
let filtroEquipeAgora = 'todos';
function aplicarFiltroAgora() {
    const container = document.getElementById('grade-colaboradores-painel');
    const cards = [...container.querySelectorAll(':scope > .colab-card-painel')];
    const combina = (c, tipo) => tipo === 'todos' || tipo === c.dataset.agora ||
        (tipo === 'atencao' && c.hasAttribute('data-atencao'));
    for (const botao of filtrosPainel.querySelectorAll('button')) {
        botao.querySelector('span').textContent = cards.filter(c=>combina(c,botao.dataset.painel)).length;
        botao.querySelector('span').toggleAttribute('data-alerta',botao.dataset.painel === 'atencao' && cards.some(c=>c.hasAttribute('data-atencao')));
        botao.setAttribute('aria-pressed',String(botao.dataset.painel === filtroEquipeAgora));
    }
    for (const c of cards) c.hidden = !combina(c,filtroEquipeAgora);
    filtrosPainel.hidden = !cards.length;
    const situacao = document.getElementById('painel-situacao');
    const vazio = {atencao:'Nenhuma entrada ou missão em atraso.',pausa:'Ninguém em pausa agora.',
        ativos:'Ninguém em serviço neste momento.'};
    situacao.textContent = cards.length && !cards.some(c=>!c.hidden) ? vazio[filtroEquipeAgora]
        : filtroEquipeAgora === 'atencao' && cards.length ? 'Entrada sem registro após o horário ou missão fora do prazo.' : '';
}
filtrosPainel.addEventListener('click', evento=>{
    const filtro = evento.target.closest('[data-painel]');
    if (!filtro || !window.podeSuiri('inspecao')) return;
    filtroEquipeAgora = filtro.dataset.painel;
    aplicarFiltroAgora();
});

function desenharEquipeAgora({funcionariosParaCards, visiveis, pontosHoje, agora, entrada, falta}) {
    const containerGrade = document.getElementById('grade-colaboradores-painel');
    const diaSemanaHoje = String(new Date(window.dataLocal(agora)+'T00:00:00Z').getUTCDay());
    const horaAgoraStr = window.suiriCalendario?.civil(agora).slice(11,16) ?? agora.toTimeString().slice(0, 5);
    const identidadeProgresso = JSON.stringify([usuarioAtual.id, empresaAtualId]);
    const mesmaSessao = containerGrade.dataset.progressoSessao === identidadeProgresso;
    if (!mesmaSessao) filtroEquipeAgora = 'todos';
    const horarioOperacao = relogioOperacao.format(agora);
    const atrasadas = new Set(cacheTarefas.filter(t => {
        const dados = {};
        return configurarPrazoMissao(dados,t,!!t.suiri_pausa_inicio)
            && situacaoPrazoMissao(dados,agora.getTime(),horarioOperacao).atrasada;
    }));
    const progressoAnterior = mesmaSessao ? window.suiriMissaoFoco?.capturarProgresso?.(containerGrade) : null;
    const abertos = new Set(mesmaSessao
        ? [...containerGrade.querySelectorAll('details[open]')].map(card => card.dataset.colaborador) : []);
    containerGrade.dataset.progressoSessao = identidadeProgresso;
    containerGrade.innerHTML = '';
    const mapaPontoHoje = {};
    (pontosHoje || []).forEach(p => { mapaPontoHoje[p.perfil_id] = p; });

    const cardsEmServico = [];
    const cardsAusentes = [];

    for (const f of funcionariosParaCards) {
        const regPonto = mapaPontoHoje[f.id];
        const statusPontoHoje = regPonto?.status_turno;
        const ehFixo = (f.tipo_contrato || 'fixo') === 'fixo';
        const folgasSemanais = Array.isArray(f.dias_folga_semana) ? f.dias_folga_semana : [];
        const ehDiaDeFolgaSemanal = ehFixo && folgasSemanais.includes(diaSemanaHoje);

        const avatarUrl = window.obterAvatarColaborador(f.id);
        const nomeExibicao = window.obterNomeColaborador(f.id, f.nome || 'Equipe');
        const botaoMensagem = window.podeSuiri('avisos')
            ? `<button class="btn-secundario mensagem-colaborador" type="button" aria-label="Mensagem para ${esc(nomeExibicao)}" title="Mensagem" onclick="window.abrirModalMensagemDireta('${f.id}', ${window.atributoJS(nomeExibicao)})"><svg width="20" height="20" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2Z"/><path d="M8 9h8M8 13h5"/></svg></button>` : '';
        
        const avatarHTML = avatarUrl
            ? `<img src="${esc(avatarUrl)}" class="avatar-painel-colab" loading="lazy" alt="${esc(nomeExibicao)}">`
            : `<div class="avatar-painel-colab">${esc(nomeExibicao.charAt(0).toUpperCase())}</div>`;

        const bateuEntrada = !!(regPonto && regPonto.horario_entrada);
        const bateuSaida = !!(regPonto && regPonto.horario_saida);

        const tarefasDoColaborador = cacheTarefas.filter(t =>
            (t.status === 'em_andamento' || t.status === 'aguardando_aprovacao') &&
            (t.assumido_por === f.id || (Array.isArray(t.ajudantes) && t.ajudantes.includes(f.id)))
        ).sort((a, b) => Number(!!a.suiri_pausa_inicio) - Number(!!b.suiri_pausa_inicio));
        const emExecucao = tarefasDoColaborador.filter(t => t.status === 'em_andamento');
        const tarefaEmAndamento = emExecucao[0] || tarefasDoColaborador[0];

        if ((bateuEntrada && !bateuSaida) || (f.suiri_livre_ponto === false && emExecucao.length) || ((f.is_admin || f.is_socio) && emExecucao.length)) {
            let classeCard = 'colab-card-painel';
            const setorFuncionario = String(f.setor || '').toLowerCase().trim();
            const ehSetorFrente = (setorFuncionario === 'frente');
            
            let textoPadraoSemTarefa = ehSetorFrente
                ? `<span style="color:var(--cor-sucesso); font-weight:700;">Atendendo</span>`
                : `<span style="color:var(--cor-sucesso); font-weight:700;">Afazeres gerais</span>`;

            let textoAcao = f.suiri_participa_missoes === false ? '<span>Em expediente · não participa de missões</span>' : textoPadraoSemTarefa;

            const pausa = descansoAberto(regPonto);
            if (pausa) {
                const inicio = Date.parse(pausa.inicio);
                textoAcao = '<strong>Em descanso</strong>' + (Number.isFinite(inicio) ? ' desde ' + horaRegistroMissao.format(inicio).slice(0,5) : '');
            } else if (tarefaEmAndamento) {
                classeCard += ' colab-card-realizando';
                const horaIni = tarefaEmAndamento.hora_inicio ? (window.suiriGlobal?.instante(new Date(tarefaEmAndamento.hora_inicio),true) ?? new Date(tarefaEmAndamento.hora_inicio).toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'})) : '';
                const souIniciador = tarefaEmAndamento.assumido_por === f.id;

                if (tarefaEmAndamento.suiri_pausa_inicio) {
                    textoAcao = `<strong>Pausada</strong> · ${esc(tarefaEmAndamento.titulo)}`;
                } else if (tarefaEmAndamento.status === 'aguardando_aprovacao') {
                    textoAcao = `<strong style="color:var(--cor-alerta);">Em aprovação ·</strong> ${esc(tarefaEmAndamento.titulo)}`;
                } else if (souIniciador) {
                    textoAcao = `<strong style="color:var(--accent-text);">Em tarefa ·</strong> ${esc(tarefaEmAndamento.titulo)} ${horaIni ? '(iniciou às ' + horaIni + ')' : ''}`;
                } else {
                    const nomeDono = visiveis.has(tarefaEmAndamento.assumido_por) ? window.obterNomeColaborador(tarefaEmAndamento.assumido_por, '') : '';
                    textoAcao = `<strong style="color:var(--accent-text);">Ajudando ·</strong> ${esc(tarefaEmAndamento.titulo)}${nomeDono ? ` <span>(de ${esc(nomeDono)})</span>` : ''}`;
                }
            }

            const vencida = emExecucao.find(t=>atrasadas.has(t));
            if (vencida) textoAcao += '<span class="vivo-aviso">Fora do prazo' +
                (vencida !== tarefaEmAndamento || pausa ? ' · ' + esc(vencida.titulo) : '') + '</span>';
            const progresso = emExecucao.map(t =>
                `<div class="suiri-missao-ao-vivo-item" data-progresso-tarefa="${esc(f.id)}:${esc(t.id)}" aria-label="${esc(t.titulo)}">
                    ${t !== tarefaEmAndamento || descansoAberto(regPonto)
                        ? `<strong>${esc(t.titulo)}</strong>${t.suiri_pausa_inicio ? '<span> · Pausada</span>' : ''}` : ''}
                    ${window.suiriMissaoFoco?.progresso(t) || ''}
                </div>`).join('');
            const resumo = `
                <div class="colab-card-cabecalho">
                    <div class="colab-card-perfil-box">
                        ${avatarHTML}
                        <div>
                            <h4 style="margin:0 0 2px 0; font-size:14px; font-weight:800; color:var(--cor-texto);">${esc(nomeExibicao)} <span class="tag-setor" style="font-size:9px;">${esc(window.suiriSegmentos?.rotulo(f.setor, 'Equipe') ?? (f.setor || 'Equipe'))}</span></h4>
                            <div style="font-size:12px; line-height:1.3;">${textoAcao}</div>
                        </div>
                    </div>
                    ${botaoMensagem}
                </div>
                ${progresso ? `<div class="suiri-missao-ao-vivo">${progresso}</div>` : ''}
            `;
            const card = document.createElement(emExecucao.length ? 'details' : 'div');
            card.className = classeCard;
            card.dataset.agora = pausa ? 'pausa' : 'ativos';
            if (vencida) card.dataset.atencao = 'missao';
            if (emExecucao.length) {
                card.classList.add('linha-tempo-expansivel');
                card.dataset.colaborador = f.id;
                card.innerHTML = `<summary>${resumo}</summary>`;
                // Só monta listas longas quando a pessoa abre o quadro ou já estava acompanhando a tarefa.
                const mostrar = () => card.insertAdjacentHTML('beforeend', detalhesMissoesPainel(emExecucao, visiveis));
                if (abertos.has(f.id)) {
                    mostrar();
                    card.open = true;
                } else {
                    card.addEventListener('toggle', mostrar, {once: true});
                }
            } else {
                card.innerHTML = resumo;
            }
            cardsEmServico.push(card);
            continue;
        }

        if (bateuSaida) {
            const card = document.createElement('div');
            card.className = 'colab-card-painel colab-card-concluido';
            card.dataset.agora = 'encerrado';
            card.innerHTML = `
                <div class="colab-card-cabecalho">
                    <div class="colab-card-perfil-box">
                        ${avatarHTML}
                        <div>
                            <h4 style="margin:0 0 2px 0; font-size:14px; font-weight:800; color:var(--cor-texto);">${esc(nomeExibicao)} <span class="tag-setor" style="font-size:9px;">${esc(window.suiriSegmentos?.rotulo(f.setor, 'Equipe') ?? (f.setor || 'Equipe'))}</span></h4>
                            <div style="font-size:12px; color:var(--cor-sucesso); font-weight:700;">Expediente Concluído hoje.</div>
                        </div>
                    </div>
                    ${botaoMensagem}
                </div>
            `;
            cardsEmServico.push(card);
            continue;
        }

        let tagStatusHTML = '';
        let textoDetalhe = '';
        let classeBorda = 'colab-card-ausente';

        let semEntrada = false;
        if (f.suiri_livre_ponto === false) {
            tagStatusHTML = '<span class="tag-status-colab">Dispensado de ponto</span>';
            textoDetalhe = 'Este perfil tem horário livre.';
        } else if (statusPontoHoje === 'atestado') {
            tagStatusHTML = `<span class="tag-status-colab tag-status-atestado">Atestado Médico</span>`;
            textoDetalhe = `Licença médica registada no livro ponto.`;
            classeBorda += ' colab-card-atestado';
        } else if (statusPontoHoje === 'folga' || ehDiaDeFolgaSemanal) {
            tagStatusHTML = `<span class="tag-status-colab tag-status-folga">Folga</span>`;
            textoDetalhe = `Dia de descanso semanal / agendado.`;
            classeBorda += ' colab-card-folga';
        } else if (statusPontoHoje === 'falta') {
            tagStatusHTML = `<span class="tag-status-colab tag-status-falta">Falta</span>`;
            textoDetalhe = 'Falta registrada.';
            classeBorda += ' colab-card-falta';
        } else if (horaAgoraStr >= entrada || horaAgoraStr >= falta) {
            semEntrada = true;
            tagStatusHTML = `<span class="tag-status-colab tag-status-atrasado">Sem entrada</span>`;
            textoDetalhe = 'Entrada prevista às ' + esc(entrada) + '. Confira o ponto.';
            classeBorda += ' colab-card-atrasado';
        } else {
            tagStatusHTML = `<span class="tag-status-colab" style="background:#e2e8f0; color:#475569;">Aguardando Turno</span>`;
            textoDetalhe = `Turno previsto para iniciar em breve.`;
        }

        const card = document.createElement('div');
        card.className = `colab-card-painel ${classeBorda}`;
        card.dataset.agora = 'fora';
        if (semEntrada) card.dataset.atencao = 'entrada';
        card.innerHTML = `
            <div class="colab-card-cabecalho">
                <div class="colab-card-perfil-box">
                    ${avatarHTML}
                    <div>
                        <div style="display:flex; align-items:center; gap:6px; margin-bottom:2px;">
                            <h4 style="margin:0; font-size:14px; font-weight:800; color:var(--cor-texto);">${esc(nomeExibicao)}</h4>
                            ${tagStatusHTML}
                        </div>
                        <div style="font-size:11px; color:var(--texto-suave);">${textoDetalhe}</div>
                    </div>
                </div>
                ${botaoMensagem}
            </div>
        `;
        cardsAusentes.push(card);
    }

    const cards = [...cardsEmServico,...cardsAusentes];
    cards.sort((a,b)=>Number(b.hasAttribute('data-atencao')) - Number(a.hasAttribute('data-atencao')));
    containerGrade.append(...cards);
    aplicarFiltroAgora();
    window.suiriMissaoFoco?.animarProgresso?.(containerGrade, progressoAnterior);
    if (!funcionariosParaCards.length) containerGrade.textContent = 'Nenhum funcionário para exibir no Ao Vivo.';
}

let consultaPainelAoVivo = 0;
window.carregarPainelAoVivo = async function() {
    if (!usuarioAtual || !empresaAtualId || !window.podeSuiri('inspecao')) return;
    const consulta = ++consultaPainelAoVivo;
    const uid = usuarioAtual.id;
    const empresa = empresaAtualId;
    const containerGrade = document.getElementById('grade-colaboradores-painel');
    const containerHistorico = document.getElementById('lista-historico-diario');
    const selFiltroColab = document.getElementById('filtro-historico-colab');
    if (!containerGrade || !containerHistorico) return;

    const sessaoPainel = JSON.stringify([uid, empresa]);
    if (containerGrade.dataset.progressoSessao !== sessaoPainel) {
        containerGrade.replaceChildren();
        containerHistorico.replaceChildren();
        filtrosPainel.hidden = true;
        document.getElementById('painel-situacao').textContent = 'Carregando equipe…';
    }
    const agora = new Date();
    const hojeStr = window.dataLocal(agora);

    let queryPontos = cliente.from('livro_ponto').select('*').eq('data_registro', hojeStr);
    if (empresaAtualId) {
        queryPontos = queryPontos.eq('empresa_id', empresaAtualId);
    }
    const horarios = window.suiriConfiguracoes.horarios();
    const {suiri_entrada_prevista: entrada, suiri_falta_a_partir: falta} = horarios;
    const {inicio, fim} = horariosHistorico(horarios);
    const chavePeriodo = chaveHistorico();
    if (periodoHistorico.dataset.conta !== chavePeriodo) {
        periodoHistorico.dataset.conta = chavePeriodo;
        periodoHistorico.open = false;
        statusHistorico.textContent = '';
    }
    if (!periodoHistorico.open) atualizarCamposHistorico({inicio, fim});
    const titulo = document.getElementById('suiri-titulo-janela');
    if (titulo) titulo.textContent = `Histórico do dia (${inicio} às ${fim})`;
    const inicioJanelaHoje = window.suiriCalendario?.limite(hojeStr,inicio) ?? new Date(`${hojeStr}T${inicio}:00`);
    const fimJanelaHoje = window.suiriCalendario?.limite(hojeStr,fim,true) ?? new Date(`${hojeStr}T${fim}:59.999`);
    const consultarExecucoes = cliente.from('suiri_historico_tarefas').select('registro')
        .eq('empresa_id', empresa).gte('concluida_em', inicioJanelaHoje.toISOString())
        .lte('concluida_em', fimJanelaHoje.toISOString()).order('concluida_em').order('id');
    const [{data: pontosHoje, error}, arquivo, diretorio] = await Promise.all([
        queryPontos, window.todosRegistrosSuiri(consultarExecucoes), cliente.rpc('suiri_equipe_basica')
    ]);
    if (consulta !== consultaPainelAoVivo || uid !== usuarioAtual?.id || empresa !== empresaAtualId
        || !window.podeSuiri('inspecao')) return;
    if (error) {
        document.getElementById('painel-situacao').textContent = 'Não foi possível atualizar o ponto. Confira a conexão.';
        return;
    }
    const integrantes = (diretorio.data || Object.values(mapaPerfis)).map(f => ({...mapaPerfis[f.id], ...f}));
    const participaExecucao = f => cacheTarefas.some(t => ['em_andamento','aguardando_aprovacao'].includes(t.status)
        && (t.assumido_por === f.id || t.ajudantes?.includes(f.id)));
    const funcionariosParaCards = integrantes.filter(f => (!f.is_admin && !f.is_socio)
        || (f.suiri_participa_missoes === true && participaExecucao(f)));
    // Em versões antigas do banco, sem o indicador, conservar a regra anterior.
    // Uma vez migrado, a participação efetiva registrada vale no histórico,
    // inclusive depois de o administrador desabilitar a execução de novas missões.
    const podeAparecerHistorico = f => (!f.is_admin && !f.is_socio)
        || typeof f.suiri_participa_missoes === 'boolean';
    const visiveisHistorico = new Set(integrantes.filter(podeAparecerHistorico).map(f=>f.id));
    const visiveis = new Set(funcionariosParaCards.map(f => f.id));
    if (selFiltroColab) {
        const selecionado = selFiltroColab.value;
        selFiltroColab.replaceChildren(new Option('Todos os funcionários', 'todos'),
            ...integrantes.filter(f=>(!f.is_admin&&!f.is_socio) || (podeAparecerHistorico(f) &&
                (participaExecucao(f) || [...cacheTarefas,...(arquivo.data||[]).map(h=>h.registro).filter(Boolean)]
                    .some(t=>t.status==='concluida'&&(t.assumido_por===f.id||t.ajudantes?.includes(f.id)))))).map(f => new Option(f.nome || 'Colaborador', f.id)));
        selFiltroColab.value = [...selFiltroColab.options].some(o=>o.value===selecionado) ? selecionado : 'todos';
    }
    if (arquivo.error) console.warn('Histórico do Ao vivo indisponível:', arquivo.error.message);
    desenharEquipeAgora({funcionariosParaCards, visiveis, pontosHoje, agora, entrada, falta});
    // ------------------ HISTÓRICO DO DIA ------------------
    cacheTimelineOperacionalDia = [];

    (pontosHoje || []).forEach(p => {
        if (!visiveis.has(p.perfil_id)) return;
        const nomeColab = window.obterNomeColaborador(p.perfil_id, 'Colaborador');
        const avatarUrl = window.obterAvatarColaborador(p.perfil_id);
        
        const avatarHTML = avatarUrl 
            ? `<img src="${esc(avatarUrl)}" class="avatar-colab-mini" loading="lazy" alt="${esc(nomeColab)}">`
            : `<div class="avatar-colab-mini">${esc(nomeColab.charAt(0).toUpperCase())}</div>`;

        if (p.horario_entrada) {
            const dataEnt = new Date(p.horario_entrada);
            if (dataEnt >= inicioJanelaHoje && dataEnt <= fimJanelaHoje) {
                cacheTimelineOperacionalDia.push({
                    colabId: p.perfil_id,
                    tipo: 'entrada_ponto',
                    dataHora: dataEnt,
                    horaStr: (window.suiriGlobal?.instante(dataEnt,true) ?? dataEnt.toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit'})),
                    texto: `🟢 <strong>Entrada:</strong> <strong>${esc(nomeColab)}</strong> iniciou o turno de trabalho.`,
                    avatarStackHTML: `<div class="avatar-historico-stack">${avatarHTML}</div>`
                });
            }
        }

        if (p.horario_saida) {
            const dataSai = new Date(p.horario_saida);
            if (dataSai >= inicioJanelaHoje && dataSai <= fimJanelaHoje) {
                cacheTimelineOperacionalDia.push({
                    colabId: p.perfil_id,
                    tipo: 'saida_ponto',
                    dataHora: dataSai,
                    horaStr: (window.suiriGlobal?.instante(dataSai,true) ?? dataSai.toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit'})),
                    texto: `🔴 <strong>Saída:</strong> <strong>${esc(nomeColab)}</strong> encerrou o expediente.`,
                    avatarStackHTML: `<div class="avatar-historico-stack">${avatarHTML}</div>`
                });
            }
        }
    });

    const execucoesDia = new Map();
    for (const t of [...cacheTarefas, ...(arquivo.data || []).map(h => h.registro).filter(Boolean)]) {
        if (['em_andamento', 'aguardando_aprovacao', 'concluida'].includes(t.status)) {
            const chave = JSON.stringify([t.id, Date.parse(t.hora_fim || t.hora_inicio)]);
            execucoesDia.set(chave, t);
        }
    }
    execucoesDia.forEach((t, chave) => {
        const dataReferencia = t.hora_fim || t.hora_inicio;
        if (!dataReferencia) return;
        const dataEvt = new Date(dataReferencia);
        if (dataEvt < inicioJanelaHoje || dataEvt > fimJanelaHoje) return;

        const {responsavel, ids: participantesIds, info} = participantesPainel(t, visiveisHistorico);
        if (!participantesIds.length) return;
        const horaStr = (window.suiriGlobal?.instante(dataEvt,true) ?? dataEvt.toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit'}));
        
        const duracao = t.hora_fim ? duracaoTarefaSuiri(window.tempoAtivoTarefa(t)) : '';

        let stackHTML = '<div class="avatar-historico-stack">';
        participantesIds.forEach(pId => {
            const pNome = window.obterNomeColaborador(pId, 'Colaborador');
            const pAvatar = window.obterAvatarColaborador(pId);
            if (pAvatar) {
                stackHTML += `<img src="${esc(pAvatar)}" class="avatar-colab-mini" loading="lazy" title="${esc(pNome)}" alt="${esc(pNome)}">`;
            } else {
                stackHTML += `<div class="avatar-colab-mini" title="${esc(pNome)}">${esc(pNome.charAt(0).toUpperCase())}</div>`;
            }
        });
        stackHTML += '</div>';

        let tagStatus = `<span style="color:var(--cor-alerta); font-weight:700;">⏳ Em Andamento</span>`;
        if (t.suiri_pausa_inicio) {
            tagStatus = '<strong>Pausada</strong>';
        } else if (t.status === 'concluida') {
            tagStatus = `<span style="color:var(--cor-sucesso); font-weight:700;">✓ Concluída</span>`;
        } else if (t.status === 'aguardando_aprovacao') {
            tagStatus = `<span style="color:var(--cor-alerta); font-weight:700;">⏳ Aguardando Aprovação</span>`;
        }

        cacheTimelineOperacionalDia.push({
            colabId: responsavel,
            participantes: participantesIds,
            visiveis: visiveisHistorico,
            tipo: 'tarefa',
            chave,
            tarefa: t,
            dataHora: dataEvt,
            horaStr: horaStr,
            tagStatus: tagStatus,
            texto: `<strong>${esc(t.titulo)}</strong>${info}${duracao ? `<span>Tempo ativo de ${duracao}</span>` : ''}`,
            avatarStackHTML: stackHTML
        });
    });

    cacheTimelineOperacionalDia.sort((a, b) => b.dataHora - a.dataHora);
    const filtroAtual = selFiltroColab?.value || 'todos';
    window.filtrarHistoricoDiarioPorColab(filtroAtual);
};

window.filtrarHistoricoDiarioPorColab = function(colabId) {
    const containerHistorico = document.getElementById('lista-historico-diario');
    if (!containerHistorico) return;

    let itens = cacheTimelineOperacionalDia || [];
    if (colabId && colabId !== 'todos') {
        itens = itens.filter(item => {
            if (item.colabId === colabId) return true;
            if (Array.isArray(item.participantes) && item.participantes.includes(colabId)) return true;
            return false;
        });
    }

    const abertos = new Set([...containerHistorico.querySelectorAll('details[open]')].map(el => el.dataset.execucao));
    containerHistorico.innerHTML = '';
    if (itens.length === 0) {
        containerHistorico.innerHTML = '<p class="status-texto" style="font-size:12px; text-align:center; padding:18px 0;">Nenhuma atividade registrada no período e funcionário selecionados.</p>';
        return;
    }

    itens.forEach(item => {
        const div = document.createElement(item.tipo === 'tarefa' ? 'details' : 'div');
        div.className = 'linha-tempo-item';

        if (item.tipo === 'tarefa') {
            div.classList.add('linha-tempo-tarefa', 'linha-tempo-expansivel');
            div.dataset.execucao = item.chave;
            div.open = abertos.has(item.chave);
            div.innerHTML = `
                <summary>
                    <div class="linha-tempo-tarefa-corpo">${item.avatarStackHTML}<div>${item.texto}</div></div>
                    <div class="linha-tempo-tarefa-status">${item.tagStatus} · ${esc(item.horaStr)}</div>
                </summary>
                ${subtarefasPainel(item.tarefa, item.visiveis)}
            `;
        } else {
            div.innerHTML = `
                <div style="display:flex; align-items:center; gap:10px; flex:1;">
                    ${item.avatarStackHTML}
                    <div>${item.texto}</div>
                </div>
                <div style="font-size:11px; white-space:nowrap; text-align:right; font-weight:700; color:var(--cor-primaria);">${item.horaStr}</div>
            `;
        }
        containerHistorico.appendChild(div);
    });
};

// ------------------ MODAL DE MENSAGEM DIRETA ------------------
window.abrirModalMensagemDireta = async function(destId, destNome) {
    if (!window.podeSuiri('avisos') || !await window.suiriConvivencia.contato(destId)) return;
    document.getElementById('msg-direta-destinatario-id').value = destId;
    document.getElementById('msg-direta-destinatario-nome').textContent = destNome;
    window.suiriFiltroMural.limpar(document.getElementById('input-texto-msg-direta'));
    document.getElementById('input-texto-msg-direta').value = '';
    document.getElementById('modal-enviar-mensagem-direta')?.classList.remove('oculto');
};

window.fecharModalMensagemDireta = function() {
    document.getElementById('modal-enviar-mensagem-direta')?.classList.add('oculto');
};

window.confirmarEnvioMensagemDireta = async function() {
    if (!window.podeSuiri('avisos')) return;
    const destId = document.getElementById('msg-direta-destinatario-id')?.value;
    const destNome = document.getElementById('msg-direta-destinatario-nome')?.textContent || 'Colaborador';
    const texto = document.getElementById('input-texto-msg-direta')?.value.trim();

    if (!destId || !texto) return window.mostrarToast("Digite uma mensagem.", "erro");

    if (!window.suiriFiltroMural.validar('input-texto-msg-direta')) return;
    if (!await window.suiriConvivencia.permitir() || document.getElementById('msg-direta-destinatario-id')?.value !== destId) return;
    const titulo = `Mensagem Direta para ${destNome}`;
    const payload = {
        titulo: titulo,
        mensagem: texto,
        setor_destino: 'todos',
        destinado_a: destId,
        criado_por: usuarioAtual.id,
        empresa_id: empresaAtualId,
        lidos_por: []
    };

    const { error } = await cliente.from('avisos').insert([payload]);

    if (error) {
        if (window.suiriFiltroMural.recusado(error,true)) return;
        window.mostrarToast(error.code==='42501' ? 'Mensagem indisponível. Confira as regras de convivência e suas permissões.' : 'Não foi possível enviar a mensagem.', "erro");
    } else {
        window.mostrarToast(`Mensagem enviada com sucesso para ${destNome}!`);
        window.fecharModalMensagemDireta();
        window.carregarAvisos();
    }
};

window.enviarMensagemDiretaWhatsApp = async function() {
    if (!window.podeSuiri('avisos')) return;
    const destId = document.getElementById('msg-direta-destinatario-id')?.value;
    const texto = document.getElementById('input-texto-msg-direta')?.value.trim();
    if (!destId || !texto) return window.mostrarToast("Digite o texto da mensagem.", "erro");

    if (!window.suiriFiltroMural.validar('input-texto-msg-direta')) return;
    if (!await window.suiriConvivencia.contato(destId) || document.getElementById('msg-direta-destinatario-id')?.value !== destId) return;
    const colab = mapaPerfis[destId];
    if (!colab || !colab.telefone_whatsapp) {
        return window.mostrarToast("Este colaborador não tem WhatsApp cadastrado.", "erro");
    }

    const numLimpo = colab.telefone_whatsapp.replace(/\D/g, '');
    const numFinal = numLimpo.startsWith('55') ? numLimpo : '55' + numLimpo;
    window.open(`https://wa.me/${numFinal}?text=${encodeURIComponent(texto)}`, '_blank');
    window.fecharModalMensagemDireta();
};

// ------------------ MURAL DE AVISOS COM EMPRESA_ID ------------------
window.criarAviso = async function() {
    if (!window.podeSuiri('avisos')) return;
    const titulo = document.getElementById('input-titulo-aviso')?.value;
    const mensagem = document.getElementById('input-msg-aviso')?.value;
    const setor = document.getElementById('select-setor-aviso')?.value;

    if(!titulo || !titulo.trim() || !mensagem || !mensagem.trim()) return window.mostrarToast("Preencha o título e a mensagem.", "erro");
    
    if (!window.suiriFiltroMural.validar('input-titulo-aviso','input-msg-aviso')) return;
    if (!await window.suiriConvivencia.permitir()) return;
    const payload = {
        titulo: titulo,
        mensagem: mensagem,
        setor_destino: setor,
        criado_por: usuarioAtual.id,
        empresa_id: empresaAtualId,
        lidos_por: []
    };

    const { error } = await cliente.from('avisos').insert([payload]);
    if (window.suiriFiltroMural.recusado(error)) return;
    if (error) return window.mostrarToast('Não foi possível publicar. Confira as permissões e as regras de convivência.', 'erro');
    document.getElementById('input-titulo-aviso').value = '';
    document.getElementById('input-msg-aviso').value = '';
    document.getElementById('form-novo-aviso')?.classList.add('oculto');
    const btn = document.getElementById('btn-toggle-form-aviso');
    btn.textContent = 'Publicar aviso';
    btn.setAttribute('aria-expanded', 'false');
    btn.classList.remove('btn-toggle-aberto');
    window.mostrarToast("Aviso publicado no mural!");
    window.carregarAvisos();
};

window.apagarAviso = async function(id) {
    if (!window.podeSuiri('avisos')) return;
    if(confirm("Retirar aviso do ar?")) { 
        await cliente.from('avisos').delete().eq('id', id); 
        window.mostrarToast("Aviso removido.");
        window.carregarAvisos(); 
    }
};

window.buscarAvisosSuiri = async function(desde, apenasPendentes) {
    const uid = usuarioAtual?.id;
    const empresa = empresaAtualId;
    const perfil = perfilAtual;
    if (!uid || !empresa || !perfil) return {data: [], error: null};
    const consulta = cliente.rpc('suiri_avisos_operacionais_v1', {
        p_desde: desde, p_apenas_pendentes: apenasPendentes
    });
    let resposta = consulta.range
        ? await window.todosRegistrosSuiri(consulta.order('criado_em', {ascending: false}).order('id'))
        : await consulta;
    if (['PGRST202', '42883'].includes(resposta.error?.code) || (!resposta.error && !Array.isArray(resposta.data))) {
        // Compatibilidade enquanto um ambiente de testes ainda usa o banco da versão anterior.
        resposta = await window.todosRegistrosSuiri(cliente.from('avisos').select('*').eq('empresa_id', empresa)
            .order('criado_em', {ascending: false}).order('id'));
    }
    if (usuarioAtual?.id !== uid || empresaAtualId !== empresa) return {data: [], error: null};
    if (resposta.error) return resposta;
    const gerencia = perfil.is_admin || perfil.is_socio || perfil.is_gerente;
    const leiturasNaFila = new Set((window.obterFilaOffline?.() || [])
        .filter(item => item.tipo === 'aviso_leitura').map(item => String(item.payload.id)));
    const avisos = (resposta.data || []).filter(aviso => {
        if (aviso.destinado_a && aviso.destinado_a !== uid) return false;
        if (aviso.tarefa_autonoma_id) return window.podeSuiri('tarefas');
        if (aviso.ponto_freelance_id) return gerencia;
        if (desde && Date.parse(aviso.criado_em) < Date.parse(desde)) return false;
        if (apenasPendentes && (aviso.lidos_por?.includes(uid) || leiturasNaFila.has(String(aviso.id)))) return false;
        return aviso.destinado_a || !aviso.setor_destino || ['todos', perfil.setor].includes(aviso.setor_destino)
            || gerencia || window.podeSuiri('avisos');
    });
    return {data: avisos, error: null};
};

let revisaoMuralSuiri = 0;
let sessaoVisualMural;
const avisosJaDestacados = new Set();
window.carregarAvisos = async function(incluirLido = null) {
    const uid = usuarioAtual?.id;
    const empresa = empresaAtualId;
    const revisao = ++revisaoMuralSuiri;
    const respostaMural = await window.buscarAvisosSuiri(null, !incluirLido);
    const error = respostaMural.error;
    const data = respostaMural.data?.filter(a => !incluirLido || a.id===incluirLido || a.tarefa_autonoma_id || a.ponto_freelance_id || !a.lidos_por?.includes(uid));
    if (revisao !== revisaoMuralSuiri || usuarioAtual?.id !== uid || empresaAtualId !== empresa) return;
    window.pendenciasSuiri?.preparar();
    if (error) {
        window.pendenciasSuiri?.mural(false);
        return;
    }

    const sessao = JSON.stringify([uid, empresa]);
    if (sessao !== sessaoVisualMural) {
        sessaoVisualMural = sessao;
        avisosJaDestacados.clear();
    }
    cacheAvisos = data || [];
    const mural = document.getElementById('secao-quadro-avisos');
    const listaAvisosEl = document.getElementById('lista-avisos');
    listaAvisosEl.replaceChildren();
    if (mural.hidden && cacheAvisos.length) mural.open = true;
    mural.hidden = cacheAvisos.length === 0;
    document.getElementById('mural-contador').textContent = cacheAvisos.length || '';
    const podeAprovarDiaria = window.podeSuiri('ponto');
    cacheAvisos.forEach(aviso => {

        const card = document.createElement('div');
        card.className = 'cartao-lista cartao-aviso';
        card.id = 'aviso-mural-' + aviso.id;
        if (aviso.tarefa_autonoma_id && window.podeSuiri('tarefas')) card.dataset.revisao = 'missoes';
        else if (aviso.ponto_freelance_id && podeAprovarDiaria) card.dataset.revisao = 'diarias';
        if (!avisosJaDestacados.has(aviso.id)) {
            if (document.documentElement.dataset.visual === 'leve' || document.documentElement.dataset.movimento === 'reduzido' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
                avisosJaDestacados.add(aviso.id);
            } else {
                card.dataset.avisoNovo = '';
                card.addEventListener('animationstart', () => {
                    if (sessao === sessaoVisualMural) avisosJaDestacados.add(aviso.id);
                }, {once: true});
                const tirarDestaque = () => { delete card.dataset.avisoNovo; };
                card.addEventListener('animationend', tirarDestaque, {once: true});
                card.addEventListener('animationcancel', tirarDestaque, {once: true});
            }
        }
        const dataAviso = (window.suiriGlobal?.instante(new Date(aviso.criado_em),true) ?? new Date(aviso.criado_em).toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit'}));
        
        let tagDestino = window.suiriSegmentos?.rotulo(aviso.setor_destino, 'Geral') ?? (aviso.setor_destino || 'Geral');
        if (aviso.destinado_a) {
            tagDestino = `Direto para ${window.obterNomeColaborador(aviso.destinado_a, 'Você')}`;
        }

        const lidosArr = Array.isArray(aviso.lidos_por) ? aviso.lidos_por : [];
        let blocoLeituraGeral = '';
        if (lidosArr.length > 0) {
            const nomesLidos = lidosArr.map(id => window.obterNomeColaborador(id, 'Alguém')).join(', ');
            blocoLeituraGeral = `<div class="info-leitura" style="font-size:10px; color:var(--texto-suave); margin-top:4px;">LIDO POR: <span style="color:var(--cor-texto);">${esc(nomesLidos)}</span></div>`;
        } else {
            blocoLeituraGeral = `<div class="info-leitura" style="font-size:10px; color:var(--texto-suave); margin-top:4px;">Ninguém confirmou leitura ainda.</div>`;
        }

        let blocoAprovacaoHTML = '';
        if (aviso.tarefa_autonoma_id && window.podeSuiri('tarefas')) {
            blocoAprovacaoHTML = `
                <div style="display:flex; flex-wrap:wrap; gap:6px; margin: 8px 0;">
                    <button class="btn-acao btn-concluir" style="flex:1; padding:6px; font-size:11px;" onclick="window.aprovarTarefaAutonoma('${aviso.tarefa_autonoma_id}', '${aviso.id}')">✓ Aprovar</button>
                    <button class="btn-acao btn-iniciar" style="flex:1.2; padding:6px; font-size:11px;" onclick="window.transformarTarefaAutonomaEmRotina('${aviso.tarefa_autonoma_id}', '${aviso.id}')">🔁 Tornar Rotina</button>
                    <button class="btn-acao btn-erro" style="flex:1; padding:6px; font-size:11px; margin-top:0;" onclick="window.reprovarTarefaAutonoma('${aviso.tarefa_autonoma_id}', '${aviso.id}')">✕ Reprovar</button>
                </div>
            `;
        }

        let blocoDiariaFreelanceHTML = '';
        if (aviso.ponto_freelance_id && podeAprovarDiaria) {
            blocoDiariaFreelanceHTML = `
                <div style="display:flex; gap:6px; margin: 8px 0;">
                    <button class="btn-acao btn-concluir" style="flex:1; padding:6px; font-size:11px;" onclick="window.aprovarDiariaFreelancer('${aviso.ponto_freelance_id}', '${aviso.id}')">✓ Aprovar Diária</button>
                    <button class="btn-acao btn-erro" style="flex:1; padding:6px; font-size:11px;" onclick="window.reprovarDiariaFreelancer('${aviso.ponto_freelance_id}', '${aviso.id}')">✕ Reprovar Diária</button>
                </div>
            `;
        }

        let btnAcaoUsuario = '';
        const jaLeu = lidosArr.includes(usuarioAtual.id);
        if (!jaLeu && !aviso.tarefa_autonoma_id && !aviso.ponto_freelance_id) {
            btnAcaoUsuario = `<button type="button" class="btn-secundario" onclick="window.marcarAvisoLido('${aviso.id}')">Marcar como lido</button>`;
        }

        let controlesAdminHTML = '';
        if (window.podeSuiri('avisos') && !aviso.tarefa_autonoma_id && !aviso.ponto_freelance_id) {
            controlesAdminHTML = `<div class="controles-admin" style="margin-top:6px;"><button class="btn-admin-tarefa btn-apagar" style="background:none; border:none; color:var(--cor-erro); cursor:pointer; font-size:11px; font-weight:700;" onclick="window.apagarAviso('${aviso.id}')">Excluir Aviso</button></div>`;
        }

        card.innerHTML = `
            <div class="aviso-titulo" style="font-weight:700; margin-bottom:4px;">${esc(aviso.titulo)} <span class="tag-setor" style="font-size:9px; background:var(--cor-primaria); color:#fff; padding:2px 6px; border-radius:4px;">${esc(tagDestino)}</span></div>
            <div class="aviso-msg" style="font-size:12px; margin-bottom:6px;">${esc(aviso.mensagem)}</div>
            ${blocoAprovacaoHTML}
            ${blocoDiariaFreelanceHTML}
            <div style="font-size: 10px; color: var(--texto-suave); font-weight: 700; text-align: right; margin-bottom: 6px;">Postado às ${dataAviso}</div>
            ${btnAcaoUsuario}
            ${blocoLeituraGeral}
            ${controlesAdminHTML}
        `;
        window.suiriConvivencia.adicionar(card,aviso);
        listaAvisosEl.appendChild(card);
    });
    window.pendenciasSuiri?.mural(true);
};

window.abrirAvisoNoMuralSuiri = async function(id) {
    window.alternarTelas('central','avisos');
    await window.carregarAvisos(id);
    const card = document.getElementById('aviso-mural-' + id);
    if (!card) return;
    document.getElementById('secao-quadro-avisos').open = true;
    card.scrollIntoView({block: 'center'});
};
