(() => {
    'use strict';
    const nativo = window.SuiriAndroidNative;
    if (!nativo) return;
    document.documentElement.dataset.suiriPlataforma = 'android';

    let ordem = 0;
    const pendentes = new Map();
    window.suiriResultadoNativo = (id, resultado) => {
        pendentes.get(id)?.(resultado);
        pendentes.delete(id);
    };
    function solicitarNativo(executar, limite) {
        return new Promise(resolve => {
            const id = String(++ordem);
            const finalizar = resultado => {
                clearTimeout(timer);
                pendentes.delete(id);
                resolve(resultado);
            };
            const timer = limite ? setTimeout(() => finalizar(false), limite) : undefined;
            pendentes.set(id, finalizar);
            try { executar(id); }
            catch { finalizar(false); }
        });
    }

    window.suiriAndroid = {
        site: window.suiriConfig?.siteAuth,
        permitirNotificacoes() {
            return solicitarNativo(id => nativo.requestNotifications(id));
        },
        iniciarAvisos(identidade) { nativo.bindAlerts?.(identidade); },
        async notificarDetalhes(novas) {
            nativo.notifyDetails(JSON.stringify(novas.map(item => ({
                identidade: String(item.identidade || ''), chave: String(item.chave || item.id),
                id: String(item.id), titulo: String(item.titulo ?? ''), detalhe: String(item.detalhe ?? ''),
                categoria: String(item.categoria ?? ''), instante: Number(item.instante) || 0
            }))));
        },
        async limparNotificacoes() { nativo.clearNotifications(); },
        cancelarCategoria(tipo) { nativo.cancelNotificationCategory?.(tipo); },
        registrarPush(identidade) {
            if (typeof nativo.requestPush !== 'function') return Promise.resolve(false);
            return solicitarNativo(id => nativo.requestPush(id, identidade), 15000);
        },
        categoriasPush(sessao, categorias) { nativo.pushCategories?.(sessao, categorias.join(',')); },
        desativarPush() { nativo.clearPush?.(); },
        imprimirDocumento(html, nome, paisagem) {
            if (typeof nativo.printReport !== 'function') return Promise.resolve(false);
            return solicitarNativo(id => nativo.printReport(id, html, nome, paisagem), 15000);
        },
        async salvarArquivo(blob, nome, tipo) {
            const dados = await new Promise((resolve, reject) => {
                const leitor = new FileReader();
                leitor.onload = () => resolve(leitor.result.split(',')[1]);
                leitor.onerror = () => reject(leitor.error);
                leitor.readAsDataURL(blob);
            });
            return solicitarNativo(id => nativo.saveFile(id, dados, nome, tipo));
        }
    };

    // A consulta offline é isolada da sessão Auth e não concede permissões.
    if (['offlineEnabled','offlineSave','offlineOpen','offlineClose','offlineClear','offlineRetain']
        .every(nome => typeof nativo[nome] === 'function')) {
        let recurso = null, trabalhar = null, mensagem = null, revisao = 0, aguardandoRede = false, preparando = false, envio = null;
        let retryTimer=null,retryCount=0;
        const eventosNativos = typeof nativo.offlinePending === "function" && typeof nativo.offlineAck === "function";
        const el = id => document.getElementById(id);
        const online = () => navigator.onLine;
        const cancelarRetry=()=>{clearTimeout(retryTimer);retryTimer=null;retryCount=0;};
        const limpar = () => { cancelarRetry();revisao++; aguardandoRede = false; nativo.offlineClear(); };
        const loginDisponivel = (redeFalhou = false) => {
            aguardandoRede = redeFalhou || !online();
            if (recurso) recurso.hidden = !aguardandoRede;
            if(trabalhar)trabalhar.hidden=online();
        };
        const fechar = () => { nativo.offlineClose(); if (recurso) recurso.hidden = true; if(trabalhar)trabalhar.hidden=true; };
        const texto = (valor, limite = 160) => String(valor ?? '').slice(0, limite);
        const statusMissao = t => t.suiri_pausa_inicio ? 'Pausada' :
            ({pendente:'Pendente',em_andamento:'Em andamento',aguardando_aprovacao:'Aguardando aprovação'})[t.status];
        async function sincronizar() {
            const uid=usuarioAtual?.id, empresa=empresaAtualId, tentativa=revisao;
            if(!eventosNativos || !uid || !empresa || !online() || window.suiriConfirmandoTroca)return false;
            if(envio)return envio;
            const ativa=()=>tentativa===revisao && usuarioAtual?.id===uid && empresaAtualId===empresa
                && online()&&!window.suiriConfirmandoTroca;
            const transitorio=err=>/fetch|network|timeout|conex[aã]o|load failed|temporar|connection|503|502|504|429/i.test(String(err?.message||err||''))
                && !['42501','22023','23505','PGRST202','54000'].includes(err?.code);
            let tentar=false;
            const trabalho=(async()=>{
                let confirmados=0;
                try{
                    const acesso=await cliente.rpc('suiri_acesso_empresa_v1');
                    if(!ativa())return false;
                    if(acesso.error){tentar=transitorio(acesso.error);return false;}
                    if(acesso.data?.usuario_id!==uid||acesso.data?.empresa_id!==String(empresa)){limpar();return false;}
                    nativo.offlineRetain(String(uid),String(empresa));
                    for(let lote=0;lote<30 && ativa();lote++){
                        const raw=nativo.offlinePending(String(uid),String(empresa));
                        if(typeof raw!=='string')throw new Error('Fila protegida indisponível.');
                        const pendentes=JSON.parse(raw);
                        if(!Array.isArray(pendentes))throw new Error('Fila inválida.');
                        if(!pendentes.length)return true;
                        for(const evento of pendentes){
                            if(!ativa())return false;
                            const r=await cliente.rpc('suiri_receber_evento_offline_v1',{p_empresa:String(empresa),p_evento:evento});
                            if(!ativa())return false;
                            if(r.error){tentar=transitorio(r.error);return false;}
                            if(r.data?.id!==evento.id || !Number.isFinite(Date.parse(r.data?.recebido_em))
                                || !['pendente','conferido','recusado'].includes(r.data?.estado))return false;
                            if(!nativo.offlineAck(String(uid),String(empresa),evento.id))return false;
                            confirmados++;
                        }
                    }
                    const final=nativo.offlinePending(String(uid),String(empresa));
                    return ativa()&&typeof final==='string'&&JSON.parse(final).length===0;
                }catch(err){tentar=transitorio(err);return false;}
                finally{
                    if(ativa()&&confirmados){
                        window.mostrarToast?.(confirmados+' evidência(s) offline recebida(s) para conferência.');
                        window.suiriEventosOffline?.atualizar?.();
                    }
                }
            })();
            envio=trabalho;
            try{
                const ok=await trabalho;
                if(ativa()){
                    if(ok||!tentar)cancelarRetry();
                    else if(tentar&&retryTimer===null&&retryCount<5){
                        const atraso=[15000,30000,60000,120000,300000][retryCount++];
                        retryTimer=setTimeout(()=>{
                            retryTimer=null;
                            if(ativa())void sincronizar().then(done=>{if(done&&ativa())void preparar();});
                        },atraso);
                    }
                }
                return ok;
            }finally{if(envio===trabalho)envio=null;}
        }
        async function preparar(inscrever = false) {
            const uid = usuarioAtual?.id, empresa = empresaAtualId;
            if (!uid || !empresa || !online() || preparando || window.suiriConfirmandoTroca) return false;
            if (!inscrever && !nativo.offlineEnabled(String(uid), String(empresa))) return false;
            const tentativa = revisao;
            const ativa = () => tentativa === revisao && usuarioAtual?.id === uid && empresaAtualId === empresa
                && !window.suiriConfirmandoTroca && online();
            preparando = true;
            try {
                if(eventosNativos && !await sincronizar())return false;
                if(!ativa())return false;
                const acesso = await cliente.rpc('suiri_acesso_empresa_v1');
                if (!ativa()) return false;
                if (acesso.error) {
                    if (acesso.error.code) limpar();
                    return false;
                }
                if (acesso.data?.usuario_id !== uid || acesso.data?.empresa_id !== String(empresa)) {
                    limpar(); return false;
                }
                const [p, e, t, ponto, bloqueios] = await Promise.all([
                    cliente.from('perfis').select('id,empresa_id,nome,setor,suiri_participa_missoes,suiri_livre_ponto').eq('id',uid).eq('empresa_id',empresa).maybeSingle(),
                    cliente.from('empresas').select('id,nome_fantasia,razao_social').eq('id',empresa).maybeSingle(),
                    cliente.from('tarefas').select('id,empresa_id,titulo,status,destinado_a,assumido_por,ajudantes,setor_destinado,subitens,suiri_pausa_inicio,prioridade,suiri_execucao_pontos,suiri_checklist_obrigatorio').eq('empresa_id',empresa)
                        .in('status',['pendente','em_andamento','aguardando_aprovacao']).order('prioridade').limit(1000),
                    cliente.from('livro_ponto').select('horario_entrada,horario_saida,data_registro,status_turno,suiri_descansos').eq('empresa_id',empresa).eq('perfil_id',uid)
                        .order('data_registro',{ascending:false}).limit(1),
                    eventosNativos ? cliente.rpc('suiri_bloqueios_offline_v1') : null
                ]);
                if (!ativa()) return false;
                if (p.error || e.error || t.error || ponto.error) return false;
                if (p.data?.id !== uid || String(p.data?.empresa_id) !== String(empresa) || String(e.data?.id) !== String(empresa)) {
                    limpar(); return false;
                }
                const perfil = p.data;
                const pessoais = perfil.suiri_participa_missoes === false ? [] : (t.data || []).filter(m =>
                    String(m.empresa_id) === String(empresa) && statusMissao(m) &&
                    (m.assumido_por === uid || m.destinado_a === uid || m.ajudantes?.includes(uid) ||
                        (m.status === 'pendente' && !m.assumido_por && !m.destinado_a &&
                         (!m.setor_destinado || m.setor_destinado === 'todos' || m.setor_destinado === perfil.setor))));
                const habilitado=eventosNativos && !bloqueios?.error && bloqueios?.data?.habilitado===true;
                const travadas=new Set(habilitado && Array.isArray(bloqueios.data.tarefas)?bloqueios.data.tarefas.map(String):[]);
                let referencias={},politica=null;
                if(habilitado){
                    const ids=pessoais.filter(m=>['pendente','em_andamento'].includes(m.status)&&m.id!=null).slice(0,180).map(m=>String(m.id));
                    const resultados=await Promise.allSettled([
                        (async()=>{
                            try{
                                const r=await cliente.rpc('suiri_referencias_missoes_offline_v2',{p_empresa:String(empresa),p_tarefas:ids});
                                if(!r.error)return r;
                            }catch{}
                            return cliente.rpc('suiri_referencias_missoes_offline_v1',{p_empresa:String(empresa),p_tarefas:pessoais.filter(m=>m.status==='pendente'&&m.id!=null).slice(0,180).map(m=>String(m.id))});
                        })(),
                        cliente.rpc('suiri_politica_gps_offline_v1',{p_empresa:String(empresa)})
                    ]);
                    if(!ativa())return false;
                    const [r,g]=resultados.map(x=>x.status==='fulfilled'&&!x.value?.error?x.value?.data:null);
                    if(r&&typeof r==='object')referencias=r;
                    if(g?.exigir===true&&/^[a-f0-9]{64}$/.test(g.regra))politica=g;
                }
                const snapshot = {
                    usuario:String(uid), empresa:String(empresa), nome:texto(perfil.nome), nomeEmpresa:texto(e.data.nome_fantasia || e.data.razao_social || 'Sua empresa'),
                    ...(habilitado?{habilitado:true,ponto_bloqueado:bloqueios.data.ponto===true}:{}),
                    ...(politica?{gps_exigido:true,gps_regra:politica.regra}:{}),
                    missoes:pessoais.filter(m=>!habilitado||m.id!=null).slice(0,180).map(original => {
                        const ref=referencias[String(original.id)];
                        const valida=ref?.dados&&String(ref.dados.id)===String(original.id)&&String(ref.dados.empresa_id)===String(empresa)&&ref.dados.status===original.status&&['pendente','em_andamento'].includes(ref.dados.status)&&/^[a-f0-9]{64}$/.test(ref.hash);
                        const m=valida?ref.dados:original;
                        const itens=Array.isArray(m.subitens)?m.subitens:[];
                        const ids=itens.map(i=>texto(i.id,100));
                        return {
                            titulo:texto(m.titulo), status:statusMissao(m),
                            ...(valida?{ref_missao:ref.hash}:{}),
                            ...(valida&&ref.fluxo===2?{fluxo_missao:2,recorrente:ref.recorrente===true,
                                  pode_apoiar:m.status==='pendente'&&!m.destinado_a&&!m.assumido_por}:{}),
                            ...(habilitado?{id:texto(m.id,100),status_code:m.status,execucao:texto(m.suiri_execucao_pontos,100),
                                responsavel:m.assumido_por===uid,participa:m.assumido_por===uid||m.ajudantes?.includes(uid)===true,
                                pode_iniciar:m.status==='pendente'&&(!m.assumido_por||m.assumido_por===uid),
                                pausada:!!m.suiri_pausa_inicio,bloqueada:travadas.has(String(m.id)),
                                checklist_obrigatorio:m.suiri_checklist_obrigatorio!==false,
                                itens_completos:itens.length<=30&&ids.every(Boolean)&&new Set(ids).size===ids.length}:{}),
                            itens:itens.slice(0,30).map(i=>({
                                texto:texto(i.texto,120),concluido:i.concluido===true,
                                ...(habilitado?{id:texto(i.id,100),opcional:i.opcional===true}:{})
                            }))
                        };
                    }),
                    limitado:(t.data || []).length >= 1000 || pessoais.length > 180 || pessoais.some(m => m.subitens?.length > 30)
                };
                const registro = ponto.data?.[0];
                if (perfil.suiri_livre_ponto === false) snapshot.ponto = 'Dispensa de registro configurada';
                else if (registro?.horario_entrada && !registro.horario_saida) snapshot.ponto = 'Entrada registrada · ' + texto(registro.data_registro,10);
                else if (registro?.horario_saida) snapshot.ponto = 'Saída registrada · ' + texto(registro.data_registro,10);
                else snapshot.ponto = 'Sem entrada registrada na última consulta';
                if(habilitado){
                    const hoje=window.dataLocal?.()||new Date().toISOString().slice(0,10);
                    const aberto=registro?.horario_entrada&&!registro.horario_saida&&registro.status_turno==='presente';
                    const pausado=Array.isArray(registro?.suiri_descansos)&&registro.suiri_descansos.some(d=>d.inicio&&!d.fim);
                    snapshot.ponto_estado=perfil.suiri_livre_ponto===false?'dispensado':aberto?(pausado?'pausado':'aberto'):
                        registro?.data_registro===hoje?(registro.horario_saida?'fechado':'indisponivel'):'sem_registro';
                }
                // Keep the protected file bounded, including UTF-8 expansion and envelope.
                while (snapshot.missoes.length && JSON.stringify(snapshot).length > 60000) {
                    snapshot.missoes.pop(); snapshot.limitado = true;
                }
                const confirmado = await cliente.rpc('suiri_acesso_empresa_v1');
                if (!ativa()) return false;
                if (confirmado.error) { if (confirmado.error.code) limpar(); return false; }
                if (confirmado.data?.usuario_id !== uid || confirmado.data?.empresa_id !== String(empresa)) {
                    limpar(); return false;
                }
                return nativo.offlineSave(JSON.stringify(snapshot), inscrever);
            } catch { return false; }
            finally { preparando = false; }
        }
        function montarAjustes(conta) {
            if (!conta || el('suiri-offline-preparar')) return;
            const bloco = document.createElement('section');
            bloco.className = 'suiri-ajuste';
            bloco.innerHTML = '<h3>Acesso offline (Android)</h3><p>Em aparelho pessoal com bloqueio de tela, guarde uma cópia das suas missões e do Livro ponto por até 24 horas. Não utilize em quiosques compartilhados.</p><button type="button" class="btn-secundario" id="suiri-offline-preparar">Preparar ou atualizar cópia offline</button><button type="button" class="btn-secundario" id="suiri-offline-apagar">Remover cópia deste aparelho</button><p role="status" id="suiri-offline-preparo-status"></p>';
            if(eventosNativos){
                const enviar=document.createElement('button');enviar.type='button';enviar.className='btn-secundario';
                enviar.textContent='Sincronizar registros offline';enviar.id='suiri-offline-enviar';
                enviar.onclick=async()=>{enviar.disabled=true;try{
                    mensagem.textContent='Conferindo vínculo e enviando evidências…';
                    mensagem.textContent=await sincronizar()?'Fila local enviada. Consulte a Central de Comando para ver a revisão.':'Envio incompleto. Os registros sem recibo continuam protegidos.';
                }finally{enviar.disabled=false;}};
                bloco.append(enviar);
            }
            conta.append(bloco);
            mensagem = el('suiri-offline-preparo-status');
            el('suiri-offline-preparar').onclick = async () => {
                if (!online()) { mensagem.textContent = 'Conecte-se à internet para preparar o acesso.'; return; }
                if (!window.confirm('Este aparelho é pessoal e somente você tem acesso ao bloqueio de tela? A cópia permite acesso local por até 24 horas, com ações provisórias quando habilitadas.')) return;
                const btn = el('suiri-offline-preparar'); btn.disabled = true;
                mensagem.textContent = 'Validando conta e salvando cópia protegida…';
                const ok = await preparar(true);
                btn.disabled = false;
                mensagem.textContent = ok ? 'Cópia preparada. Sem internet, toque em Acesso offline no login.' :
                    'Não foi possível preparar. Confira a conexão, seu vínculo e o bloqueio seguro do Android.';
            };
            el('suiri-offline-apagar').onclick = () => { limpar(); mensagem.textContent = 'Cópia offline removida. Os registros pendentes não foram apagados.'; };
        }
        function montarLogin() {
            const form = el('form-login');
            if (!form || recurso) return;
            recurso = document.createElement('button');
            recurso.type = 'button'; recurso.id = 'suiri-acesso-offline'; recurso.className = 'btn-secundario';
            recurso.textContent = eventosNativos?'Acesso offline · trabalhar ou consultar':'Acesso offline · consultar última cópia';
            recurso.hidden = !aguardandoRede && online();
            // The native dialog authenticates the device and displays data itself.
            recurso.onclick = () => { if (aguardandoRede || !online()) nativo.offlineOpen(); };
            form.after(recurso);
        }
        montarLogin();
        const banner=el('banner-offline-status');
        if(eventosNativos&&banner){
            trabalhar=document.createElement('button');trabalhar.type='button';trabalhar.id='suiri-offline-trabalhar';
            trabalhar.textContent='Trabalhar offline';trabalhar.hidden=online();
            trabalhar.onclick=()=>{if(!online())nativo.offlineOpen();};banner.append(trabalhar);
        }
        window.addEventListener('offline', () => {cancelarRetry();loginDisponivel(true);});
        window.suiriOfflineLocal = {
            preparar, sincronizar, montarAjustes, loginDisponivel, fechar, limpar,
            validarConta: (uid, empresa) => { cancelarRetry();revisao++; nativo.offlineRetain(String(uid), String(empresa)); },
            aguardavaRede: () => aguardandoRede,
            redeRestaurada: () => { const estava = aguardandoRede; aguardandoRede = false; fechar(); return estava; }
        };
    }

    if (typeof nativo.shareWhatsApp === 'function') {
        window.suiriAndroid.compartilharWhatsApp = texto => solicitarNativo(id => nativo.shareWhatsApp(id, texto));
    }

    if (typeof nativo.permissionState === 'function') {
        const consultarPermissoes = () => JSON.parse(nativo.permissionState());
        window.suiriAndroid.estadoPermissoes = consultarPermissoes;
        const dialogo = document.createElement('dialog');
        dialogo.id = 'suiri-android-permissoes';
        dialogo.setAttribute('aria-labelledby', 'suiri-android-permissoes-titulo');
        dialogo.innerHTML = `
            <div class="suiri-dialog-cabecalho">
                <h2 id="suiri-android-permissoes-titulo">Permissões do Android</h2>
                <button type="button" aria-label="Fechar permissões">×</button>
            </div>
            <dl>
                <dt>Notificações</dt><dd data-estado="notificacoes"></dd>
                <dt>Som dos avisos</dt><dd data-estado="som"></dd>
                <dt>Localização</dt><dd data-estado="localizacao"></dd>
                <dt>Câmera</dt><dd data-estado="camera"></dd>
            </dl>
            <div class="suiri-alertas-acoes">
                <button type="button" class="btn-secundario" data-permitir="notificacoes">Permitir notificações</button>
                <button type="button" class="btn-secundario" data-permitir="localizacao">Permitir localização precisa</button>
                <button type="button" class="btn-secundario" data-permitir="camera">Permitir câmera</button>
                <button type="button" class="btn-secundario" data-ajustes>Abrir ajustes do Android</button>
                <button type="button" class="btn-secundario" data-ajustes-notificacoes>Ajustes das notificações</button>
                <button type="button" class="btn-secundario" data-ativar-som hidden>Usar som do Suíri</button>
                <button type="button" class="btn-secundario" data-ajustes-localizacao>Ligar a localização</button>
                <button type="button" class="btn-principal" data-teste>Enviar aviso de teste</button>
            </div>
            <p role="status"></p>`;
        document.body.append(dialogo);

        const fechar = dialogo.querySelector('.suiri-dialog-cabecalho button');
        const estado = tipo => dialogo.querySelector(`[data-estado="${tipo}"]`);
        const botoesPermissao = [...dialogo.querySelectorAll('[data-permitir]')];
        const permitir = tipo => dialogo.querySelector(`[data-permitir="${tipo}"]`);
        const teste = dialogo.querySelector('[data-teste]');
        const resultado = dialogo.querySelector('[role="status"]');
        const ajustarNotificacoes = dialogo.querySelector('[data-ajustes-notificacoes]');
        const ativarSom = dialogo.querySelector('[data-ativar-som]');
        const ligarLocalizacao = dialogo.querySelector('[data-ajustes-localizacao]');
        let solicitando = false;

        function atualizar() {
            const dados = consultarPermissoes();
            estado('notificacoes').textContent = {
                permitidas: 'Permitidas',
                pendentes: 'Aguardando permissão',
                bloqueadas: 'Bloqueadas nos ajustes'
            }[dados.notificacoes] || 'Indisponível';
            estado('localizacao').textContent = dados.localizacaoLigada ? ({
                precisa: 'Precisa',
                aproximada: 'Aproximada',
                pendente: 'Aguardando permissão'
            }[dados.localizacao] || 'Indisponível') : 'Desligada no aparelho';
            estado('camera').textContent = dados.camera ? 'Permitida' : 'Aguardando permissão';
            estado('som').textContent = {
                suiri: 'Som do Suíri',
                sistema: 'Som do sistema',
                personalizado: 'Escolhido no Android',
                silenciado: 'Silenciado no Android'
            }[dados.som] || 'Indisponível';
            permitir('notificacoes').hidden = dados.notificacoes !== 'pendentes';
            permitir('localizacao').hidden = dados.localizacao === 'precisa';
            permitir('camera').hidden = dados.camera === true;
            ativarSom.hidden = dados.podeAtivarSom !== true;
            ligarLocalizacao.hidden = dados.localizacaoLigada !== false;
            teste.disabled = solicitando || dados.notificacoes !== 'permitidas';
            for (const botao of botoesPermissao) botao.disabled = solicitando;
        }

        fechar.onclick = () => dialogo.close();
        dialogo.querySelector('[data-ajustes]').onclick = () => nativo.openPermissionSettings('aplicativo');
        ajustarNotificacoes.onclick = () => nativo.openPermissionSettings('notificacoes');
        ativarSom.onclick = () => nativo.useSuiriSound?.();
        ligarLocalizacao.onclick = () => nativo.openPermissionSettings('localizacao');
        for (const botao of botoesPermissao) {
            botao.onclick = async () => {
                solicitando = true;
                atualizar();
                const ok = await solicitarNativo(id => nativo.requestDevicePermission(id, botao.dataset.permitir));
                solicitando = false;
                atualizar();
                resultado.textContent = ok ? 'Permissão concedida.' : 'Confira a permissão nos ajustes do Android.';
            };
        }
        teste.onclick = async () => {
            solicitando = true;
            atualizar();
            const ok = await solicitarNativo(id => nativo.testNotification(id));
            solicitando = false;
            atualizar();
            resultado.textContent = ok ? 'Aviso enviado para a bandeja do Android.' : 'Não foi possível enviar o aviso.';
        };

        window.suiriAndroid.abrirPermissoes = () => {
            if (dialogo.open) return;
            resultado.textContent = '';
            atualizar();
            dialogo.showModal();
        };
        document.addEventListener('DOMContentLoaded', async () => {
            if (!nativo.iniciarPermissoes?.()) return;
            const dados = consultarPermissoes();
            const faltam = [
                dados.notificacoes === 'pendentes' && 'notificacoes',
                dados.localizacao !== 'precisa' && 'localizacao',
                !dados.camera && 'camera'
            ].filter(Boolean);
            nativo.registrarPermissoesIniciais();
            if (!faltam.length) return;
            window.suiriAndroid.abrirPermissoes();
            resultado.textContent = 'As notificações avisam sobre o trabalho. A localização registra o ponto e a câmera lê códigos.';
            solicitando = true;
            atualizar();
            try {
                for (const tipo of faltam) {
                    if (!dialogo.open) break;
                    await solicitarNativo(id => nativo.requestDevicePermission(id, tipo));
                }
            } finally {
                solicitando = false;
                atualizar();
                window.dispatchEvent(new Event('suiri-android-permissoes'));
            }
        }, {once: true});
        window.addEventListener('suiri-android-permissoes', () => { if (dialogo.open) atualizar(); });

        const ajustesLogin = document.getElementById('config-visual');
        const atalhoLogin = document.createElement('button');
        atalhoLogin.type = 'button';
        atalhoLogin.className = 'btn-secundario';
        atalhoLogin.textContent = 'Permissões do Android';
        atalhoLogin.onclick = () => {
            ajustesLogin.close();
            window.suiriAndroid.abrirPermissoes();
        };
        ajustesLogin.append(atalhoLogin);
    }

    if (nativo.possuiAtualizacaoOficial?.()) {
        document.addEventListener('DOMContentLoaded', () => {
            const conta = document.querySelector('#suiri-config-conta .suiri-config-corpo');
            if (!conta) return;
            const secao = document.createElement('section');
            secao.className = 'suiri-ajuste';
            secao.innerHTML = `<div><strong>Atualização do aplicativo</strong>
                <p role="status"></p></div>
                <div class="suiri-alertas-acoes">
                    <button type="button" class="btn-secundario">Buscar atualização</button>
                    <button type="button" class="btn-principal" hidden>Instalar atualização</button>
                </div>`;
            conta.prepend(secao);
            const [buscar, instalar] = secao.querySelectorAll('button');
            const status = secao.querySelector('[role="status"]');
            const executar = async solicitouInstalacao => {
                buscar.disabled = instalar.disabled = true;
                status.textContent = solicitouInstalacao ? 'Preparando a instalação…' : 'Consultando a versão oficial…';
                const resposta = await solicitarNativo(id => nativo.consultarAtualizacao(id, solicitouInstalacao), 120000);
                instalar.hidden = !['disponivel', 'permissao', 'instalador'].includes(resposta?.estado);
                status.textContent = {
                    atual: `Você já está na versão mais recente (${resposta?.instalada}).`,
                    disponivel: `Versão ${resposta?.disponivel} disponível. Instalada ${resposta?.instalada}.`,
                    permissao: 'Autorize o Suíri a instalar atualizações nos ajustes do Android. Volte e toque em Instalar atualização.',
                    instalador: 'Confirme a atualização na tela do Android.'
                }[resposta?.estado] || 'Não foi possível verificar ou baixar a atualização. Tente novamente.';
                buscar.disabled = instalar.disabled = false;
            };
            buscar.onclick = () => executar(false);
            instalar.onclick = () => executar(true);
        }, {once: true});
    }

    window.addEventListener('suiri-android-notificacoes', () => {
        if (!document.getElementById('tela-app')?.classList.contains('oculto')) {
            document.getElementById('abrir-alertas')?.click();
            return;
        }
        const tela = document.getElementById('tela-app');
        if (!tela) return;
        const observar = new MutationObserver(() => {
            if (tela.classList.contains('oculto')) return;
            observar.disconnect();
            document.getElementById('abrir-alertas')?.click();
        });
        observar.observe(tela, {attributes: true, attributeFilter: ['class']});
    });

    const abrir = window.open.bind(window);
    window.open = (url, alvo, recursos) => {
        if (alvo === '_blank' && typeof url === 'string' && url.startsWith('https://')) {
            nativo.open(url);
            return null;
        }
        return abrir(url, alvo, recursos);
    };

    window.suiriTratarVoltarAndroid = () => {
        const dialogo = [...document.querySelectorAll('dialog[open]')].at(-1);
        if (dialogo) {
            const fechar = [...dialogo.querySelectorAll('button')].find(botao => botao.getAttribute('aria-label')?.startsWith('Fechar'));
            if (fechar) fechar.click();
            else dialogo.close();
            return true;
        }
        const modal = [...document.querySelectorAll('.modal-overlay:not(.oculto)')].filter(elemento => elemento.getClientRects().length).at(-1);
        if (modal) {
            modal.querySelector('[data-fechar-suiri], button[onclick*="fecharModal"], #btn-cancelar-onboarding-cnpj')?.click();
            return true;
        }
        const tela = document.getElementById('tela-app');
        const guia = document.querySelector('#suiri-menu-lateral [aria-current="page"]');
        if (tela && !tela.classList.contains('oculto') && guia && guia.dataset.telaSuiri !== 'operacao') {
            window.alternarTelas?.('operacao');
            return true;
        }
        return false;
    };

    const cor = () => nativo.palette(document.documentElement.dataset.tema === 'escuro');
    new MutationObserver(cor).observe(document.documentElement, {attributes:true, attributeFilter:['data-tema']});
    cor();
    document.addEventListener('DOMContentLoaded', () => nativo.ready(), {once:true});
})();

