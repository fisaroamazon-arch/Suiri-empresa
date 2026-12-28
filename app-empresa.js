/* Suiri Empresas V4 — cadastro seguro, navegação e relacionamento comercial. */
'use strict';
window.normalizarCNPJ = valor => String(valor || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
window.validarCNPJ = function(valor) {
    const c = window.normalizarCNPJ(valor);
    if (!/^[A-Z\d]{12}\d{2}$/.test(c) || /^(.)\1+$/.test(c)) return false;
    const digito = base => {
        let peso = base.length - 7, soma = 0;
        for (const ch of base) { soma += (ch.charCodeAt(0) - 48) * peso; if (--peso < 2) peso = 9; }
        const resto = soma % 11; return resto < 2 ? 0 : 11 - resto;
    };
    return Number(c[12]) === digito(c.slice(0,12)) && Number(c[13]) === digito(c.slice(0,13));
};
window.permissoesSuiri = (pessoa = perfilAtual) => {
    if (Array.isArray(pessoa?.suiri_permissoes_individuais)) return pessoa.suiri_permissoes_individuais;
    return [
        ...(pessoa?.is_socio && Array.isArray(pessoa.permissoes_socio) ? pessoa.permissoes_socio : []),
        ...(pessoa?.is_gerente && Array.isArray(pessoa.permissoes_gerente) ? pessoa.permissoes_gerente : []),
        ...(pessoa?.pode_fechar_caixa ? ['fechar_caixa'] : [])
    ];
};
window.podeSuiri = chave => !!perfilAtual && (perfilAtual.is_admin || window.permissoesSuiri().includes(chave));
const suiriComercial = () => window.podeSuiri('gestao');
const suiriCatalogo = () => window.podeSuiri('compras');
const suiriMoeda = centavos => window.suiriGlobal?.moeda(Number(centavos||0)/100) ?? (Number(centavos || 0) / 100).toLocaleString('pt-BR', {style:'currency',currency:'BRL'});
window.centavosSuiri = function(valor) {
    let s = String(valor ?? '').trim().replace(/^R\$\s*/i,'').replace(/\s/g,'');
    if (s.includes(',')) s = s.replace(/\./g,'').replace(',','.');
    if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('Use um valor como 125,50, sem números negativos.');
    const n = Math.round(Number(s) * 100);
    if (!Number.isSafeInteger(n) || n > 99999999999) throw new Error('Valor acima do limite.');
    return n;
};
const suiriUID = () => crypto.randomUUID();
const suiriEl = id => document.getElementById(id);
const suiriData = valor => valor ? String(valor).split('-').reverse().join('/') : '—';
const suiriEstado = {contatos:[], vendas:[], recebimentos:[], tab:'receber', filtro:'aberto', pessoa:'', busca:'', inicio:'', fim:''};
const suiriErro = e => window.mostrarToast(e.message || 'Não foi possível concluir a operação.', 'erro');
window.todosRegistrosSuiri = async function(consulta) {
    const todos=[];
    for(let inicio=0;;inicio+=500){
        const r=await consulta.range(inicio,inicio+499);if(r.error)return {data:null,error:r.error};
        todos.push(...(r.data||[]));if((r.data||[]).length<500)return {data:todos,error:null};
    }
};
async function suiriDB(consulta) { const r = await consulta; if (r.error) throw r.error; return r.data; }
async function suiriExecutar(btn, fn) {
    if (btn?.disabled) return;
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy','true'); }
    try { return await fn(); } catch(e) { suiriErro(e); }
    finally { if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); } }
}

// Every legacy business query is explicitly scoped. RLS in the SQL is the authority.
if (cliente) {
    const fromOriginal = cliente.from.bind(cliente);
    const tabelas = new Set(['tarefas','avisos','livro_ponto','vales','itens_comprados','pedidos_compra','contas_pagar','fechamento_caixa','cardapio_consumo','suiri_contatos','suiri_vendas','suiri_recebimentos','suiri_historico_tarefas']);
    cliente.from = function(nome) {
        const query = fromOriginal(nome);
        if (!tabelas.has(nome)) return query;
        const empresa = empresaAtualId;
        for (const metodo of ['select','update','delete','insert','upsert']) {
            const original = query[metodo].bind(query);
            query[metodo] = function(...args) {
                if (!empresa) throw new Error('Entre em uma empresa antes de consultar ou alterar seus dados.');
                if (metodo === 'insert' || metodo === 'upsert') {
                    const incluir = row => {
                        if (row.empresa_id && String(row.empresa_id) !== String(empresa)) throw new Error('A empresa do registro é diferente da sessão.');
                        return {...row,empresa_id:empresa};
                    };
                    args[0] = Array.isArray(args[0]) ? args[0].map(incluir) : incluir(args[0]);
                    return original(...args);
                }
                return original(...args).eq('empresa_id', empresa);
            };
        }
        return query;
    };
}

// Persistent queue partitioned by user AND company; server errors are never called offline successes.
const suiriChaveFila = () => usuarioAtual && empresaAtualId ? `${CHAVE_STORAGE_OFFLINE}:${usuarioAtual.id}:${empresaAtualId}` : null;
function suiriLerFila(chave) {
    if (!chave) return [];
    const fila = JSON.parse(localStorage.getItem(chave) || '[]');
    if (!Array.isArray(fila)) throw new Error('Fila local inválida.');
    return fila;
}
window.obterFilaOffline = function() { try { return suiriLerFila(suiriChaveFila()); } catch { return []; } };
window.salvarFilaOffline = function(fila) {
    const chave = suiriChaveFila(); if (!chave) throw new Error('Entre na empresa para salvar alterações offline.');
    localStorage.setItem(chave, JSON.stringify(fila)); window.atualizarIndicadorOffline();
};
function suiriContextoFila() {
    const chave = suiriChaveFila();
    return chave ? {chave, user:usuarioAtual.id, empresa:empresaAtualId} : null;
}
function suiriEnfileirar(tipo, payload, contexto) {
    if(window.suiriConfig?.ambiente==='revisao')throw new Error('A avaliação online exige conexão para salvar.');
    if (!contexto) throw new Error('Entre na empresa para salvar alterações offline.');
    const {chave,user,empresa} = contexto;
    const fila = suiriLerFila(chave);
    fila.push({idLocal:suiriUID(),tipo,payload,user,empresa,timestamp:new Date().toISOString()});
    localStorage.setItem(chave, JSON.stringify(fila));
    if (chave === suiriChaveFila()) window.atualizarIndicadorOffline();
}
window.adicionarFilaOffline = function(tipo,payload) {
    suiriEnfileirar(tipo, payload, suiriContextoFila());
};
window.executarOuOffline = async function(tipo,payload,fn) {
    const contexto = suiriContextoFila();
    const enfileirar = () => suiriEnfileirar(tipo, payload, contexto);
    if (tipo.endsWith('_insert') || tipo === 'ponto') payload.suiri_operacao_id ||= suiriUID();
    try {
        if (!navigator.onLine) { enfileirar(); return {offline:true}; }
        const r = await fn();
        if (r?.error) {
            if (r.error.code === '23505' && payload.suiri_operacao_id && contexto?.chave === suiriChaveFila()) {
                const tabela = {ponto:'livro_ponto',tarefa_insert:'tarefas',consumo_insert:'itens_comprados',vale_insert:'vales',fechamento_caixa_insert:'fechamento_caixa'}[tipo];
                if (tabela) {
                    const existe = await cliente.from(tabela).select('suiri_operacao_id').eq('suiri_operacao_id',payload.suiri_operacao_id).maybeSingle();
                    if (existe.data) return {success:true};
                }
            }
            if (!r.error.code && /fetch|network|failed to fetch/i.test(r.error.message || '')) { enfileirar(); return {offline:true}; }
            return r;
        }
        return r || {success:true};
    } catch(e) {
        if (e instanceof TypeError && /fetch|network/i.test(e.message)) {
            try { enfileirar(); return {offline:true}; } catch(armazenamento) { return {error:armazenamento}; }
        }
        return {error:e};
    }
};
window.enviarSaidaPonto = async function(payload) {
    const chave = payload.id ? 'id' : 'suiri_operacao_id';
    const valor = payload.id || payload.entrada_operacao;
    const dados = {horario_saida: payload.horario_saida, status_turno: payload.status_turno};
    if (payload.ponto_geolocalizacao) dados.ponto_geolocalizacao = payload.ponto_geolocalizacao;
    const res = await cliente.from('livro_ponto').update(dados).eq(chave, valor).is('horario_saida', null).select('id').maybeSingle();
    if (res.error || res.data) return res;
    const existente = await cliente.from('livro_ponto').select('horario_saida').eq(chave, valor).maybeSingle();
    if (existente.error) return existente;
    if (Date.parse(existente.data?.horario_saida) === Date.parse(payload.horario_saida)) return {success: true};
    return {error: {message: 'Registro da entrada indisponível ou turno já encerrado.'}};
};
let suiriSincronizando = null;
const suiriEstadosFila = new Map();
const suiriTiposFila = {
    ponto:'Entrada no Livro ponto', ponto_update:'Saída do Livro ponto',
    tarefa_insert:'Criação de missão', tarefa_update:'Alteração de missão',
    tarefa_concluir:'Conclusão de missão', tarefa_unir:'Participação em missão',
    consumo_rpc:'Registro de consumo', consumo_insert:'Registro de consumo',
    vale_insert:'Registro de vale', aviso_leitura:'Leitura do mural',
    fechamento_caixa_insert:'Fechamento de caixa'
};
// Eventos de missões não confirmados precisam sobreviver a um conflito de
// sincronização. O servidor continua dono do estado da missão e dos pontos.
const suiriChaveMissaoFila = item => {
    if (!['tarefa_update','tarefa_concluir','tarefa_unir'].includes(item?.tipo)) return null;
    const id = item.tipo === 'tarefa_unir' ? item.payload?.p_tarefa : item.payload?.id;
    return (typeof id === 'string' || typeof id === 'number') && String(id) ? String(id) : null;
};
function suiriRegistrarRevisaoMissao(chave,item,motivo) {
    const atual = suiriLerFila(chave).map(registro => registro?.idLocal === item.idLocal
        ? {...registro, revisao_missao: registro.revisao_missao || {motivo, detectada_em:new Date().toISOString()}}
        : registro);
    localStorage.setItem(chave,JSON.stringify(atual));
}
function suiriStatusFila() {
    const chave = suiriChaveFila(), online = navigator.onLine;
    let fila = [], invalida = false;
    try { fila = suiriLerFila(chave); } catch { invalida = true; }
    const emRevisao = fila.filter(item => !!item?.revisao_missao).length;
    const enviaveis = fila.length - emRevisao;
    const estado = invalida ? 'armazenamento' : !online ? 'offline'
        : suiriSincronizando === chave && chave ? 'enviando'
        : emRevisao && !enviaveis ? 'conflito'
        : fila.length ? (suiriEstadosFila.get(chave)?.estado || 'pendente') : 'ok';
    return {chave, online, fila, estado, emRevisao, enviaveis, tentativa:suiriEstadosFila.get(chave)?.tentativa};
}
function suiriTextoFila(s) {
    if (s.estado === 'armazenamento') return 'Fila local indisponível. Os dados não foram apagados.';
    if (s.estado === 'offline') return s.fila.length ? `Sem conexão · ${s.fila.length} pendente(s)` : 'Sem conexão com a internet';
    if (s.estado === 'enviando') return `Sincronizando ${s.enviaveis} ação(ões)…`;
    if (s.estado === 'conflito') return `${s.emRevisao} ação(ões) de missão em revisão`;
    if (s.estado === 'revisao') return `${s.fila.length} pendente(s) · envio interrompido`;
    if (s.estado === 'rede') return `${s.fila.length} pendente(s) · conexão instável`;
    if (s.estado === 'pendente') return s.emRevisao ? `${s.enviaveis} aguardando envio · ${s.emRevisao} em revisão` : `${s.fila.length} ação(ões) aguardando envio`;
    return 'Tudo sincronizado neste aparelho';
}
function suiriRenderFila(s = suiriStatusFila()) {
    const banner = suiriEl('banner-offline-status'), dialogo = suiriEl('suiri-fila-dialogo');
    if (banner) {
        banner.classList.toggle('oculto', s.estado === 'ok');
        banner.dataset.estado = s.estado;
        suiriEl('texto-offline-status').textContent = suiriTextoFila(s);
        suiriEl('suiri-fila-abrir').hidden = !s.chave || (!s.fila.length && s.estado !== 'armazenamento');
    }
    if (!dialogo?.open) return;
    if (!s.chave || dialogo.dataset.chave !== s.chave) { dialogo.close(); return; }
    suiriEl('suiri-fila-resumo').textContent = suiriTextoFila(s);
    suiriEl('suiri-fila-orientacao').textContent = {
        armazenamento:'Não conseguimos ler o armazenamento local. Nenhuma ação foi descartada. Evite limpar os dados do aplicativo.',
        conflito:'O servidor não confirmou estas ações de missão. O horário registrado e os dados originais foram preservados para revisão; não foram contabilizados como conclusões confirmadas. As ações relacionadas não serão reenviadas automaticamente.',
        revisao:'O servidor não confirmou a primeira ação. As demais foram preservadas em ordem. Tente novamente; se persistir, peça suporte.',
        rede:'A conexão com o servidor falhou. As ações continuam guardadas no aparelho.',
        offline:'As ações desta conta ficam guardadas neste aparelho até a conexão voltar.',
        enviando:'Aguarde a confirmação do servidor.',
        pendente:'Confirme a conexão e toque em Tentar novamente. Nenhuma ação é apagada sem confirmação.',
        ok:'Não há ações pendentes nesta conta e empresa.'
    }[s.estado];
    const tentativa = suiriEl('suiri-fila-tentativa');
    tentativa.textContent = s.tentativa ? 'Última tentativa: ' + new Date(s.tentativa).toLocaleString('pt-BR') : '';
    const lista = suiriEl('suiri-fila-lista');
    lista.replaceChildren();
    const grupos = new Map();
    for (const item of s.fila) {
        const pertence = item?.user === usuarioAtual?.id && String(item?.empresa) === String(empresaAtualId);
        let tipo = pertence && Object.prototype.hasOwnProperty.call(suiriTiposFila,item?.tipo) ? suiriTiposFila[item.tipo] : 'Ação a revisar';
        if (pertence && item?.revisao_missao) tipo += ' (em revisão)';
        grupos.set(tipo, (grupos.get(tipo) || 0) + 1);
    }
    for (const [nome, quantidade] of grupos) {
        const li = document.createElement('li');
        li.textContent = nome + ' · ' + quantidade;
        lista.append(li);
    }
    const tentar = suiriEl('suiri-fila-tentar');
    tentar.disabled = !s.online || (!s.enviaveis && s.estado !== 'armazenamento') || !!suiriSincronizando;
}
window.atualizarIndicadorOffline = suiriRenderFila;
window.suiriAbrirFilaOffline = function() {
    const s = suiriStatusFila(), dialogo = suiriEl('suiri-fila-dialogo');
    if (!s.chave || !dialogo || dialogo.open) return;
    dialogo.dataset.chave = s.chave;
    dialogo.showModal();
    suiriRenderFila(s);
};
function suiriFalhaFila(chave, estado) {
    suiriEstadosFila.set(chave,{estado,tentativa:new Date().toISOString()});
}
window.processarFilaOffline = async function() {
    const contexto = suiriContextoFila();
    if (suiriSincronizando || !navigator.onLine || !contexto || !cliente) return;
    const {chave, user, empresa} = contexto;
    const ativa = () => suiriChaveFila() === chave;
    suiriSincronizando = chave;
    let enviadas = 0;
    suiriFalhaFila(chave,'pendente');
    suiriRenderFila();
    try {
        const lote = suiriLerFila(chave);
        const missoesEmRevisao = new Set(lote.filter(item => item?.user === user && String(item.empresa) === String(empresa) && item.revisao_missao)
            .map(suiriChaveMissaoFila).filter(Boolean));
        for (const item of lote) {
            if (!ativa() || !navigator.onLine) break;
            if (item?.user !== user || String(item?.empresa) !== String(empresa) || !item.idLocal || !item.payload) {
                suiriFalhaFila(chave,'revisao'); break;
            }
            const missao = suiriChaveMissaoFila(item);
            if (item.revisao_missao) continue;
            if (missao && missoesEmRevisao.has(missao)) {
                suiriRegistrarRevisaoMissao(chave,item,'acao_relacionada');
                continue;
            }
            const p = item.payload; let query;
            const inserts = {ponto:'livro_ponto',tarefa_insert:'tarefas',consumo_insert:'itens_comprados',vale_insert:'vales',fechamento_caixa_insert:'fechamento_caixa'};
            if (inserts[item.tipo]) query = cliente.from(inserts[item.tipo]).insert([p]);
            else if (item.tipo === 'consumo_rpc') query = cliente.rpc('suiri_lancar_consumo',p);
            else if (item.tipo === 'ponto_update') query = window.enviarSaidaPonto(p);
            else if (item.tipo === 'tarefa_concluir') query = window.enviarConclusaoTarefaSuiri(p);
            else if (item.tipo === 'tarefa_update') query = window.enviarAlteracaoTarefaSuiri(p);
            else if (item.tipo === 'tarefa_unir') query = cliente.rpc('suiri_unir_tarefa_v1', p);
            else if (item.tipo === 'aviso_leitura') query = cliente.rpc('suiri_ler_aviso',{p_id:String(p.id)});
            else { suiriFalhaFila(chave,'revisao'); break; }
            const r = await query;
            // Nunca iniciar uma segunda consulta nem emitir alertas na sessão que substituiu a original.
            if (r.error) {
                let repetida = false;
                if (ativa() && r.error.code === '23505' && p.suiri_operacao_id && inserts[item.tipo]) {
                    const v = await cliente.from(inserts[item.tipo]).select('suiri_operacao_id').eq('suiri_operacao_id',p.suiri_operacao_id).maybeSingle();
                    repetida = ativa() && !v.error && !!v.data;
                }
                if (!repetida) {
                    suiriFalhaFila(chave,!r.error.code && /fetch|network|timeout/i.test(r.error.message || '') ? 'rede' : 'revisao');
                    break;
                }
            }
            // Um resultado nulo/falso nas operações condicionais significa
            // ausência de confirmação, não sucesso. Jamais atribuir XP nem
            // apagar a evidência local apenas por ter conectado primeiro.
            if (!r.error && missao && !r.data) {
                suiriRegistrarRevisaoMissao(chave,item,'servidor_nao_confirmou');
                missoesEmRevisao.add(missao);
                if (!ativa()) break;
                continue;
            }
            // Re-read before removal so a concurrently added action is preserved.
            const atual = suiriLerFila(chave).filter(i => i?.idLocal !== item.idLocal);
            localStorage.setItem(chave,JSON.stringify(atual));
            enviadas++;
            if (!ativa()) break;
            if (item.tipo === 'tarefa_concluir' && !r.error && r.data) window.celebrarConclusaoSuiri(p.execucao);
        }
    } catch(e) {
        suiriFalhaFila(chave,/fetch|network|timeout/i.test(e?.message || '') ? 'rede' : 'revisao');
    }
    finally { suiriSincronizando = null; suiriRenderFila(); }
    if (!ativa()) return;
    if (enviadas) window.mostrarToast(`${enviadas} ação(ões) confirmada(s) pelo servidor.`);
    window.atualizarConsumoSuiri?.();
    if (suiriStatusFila().estado === 'ok' || suiriStatusFila().estado === 'conflito') {
        window.carregarStatusPonto?.();
        window.carregarTarefas?.();
        window.carregarAvisos?.();
    }
};
window.suiriFilaComPendencias = () => suiriStatusFila().estado !== 'ok';
window.suiriFecharFilaOffline = () => suiriEl('suiri-fila-dialogo')?.close();
suiriEl('suiri-fila-abrir')?.addEventListener('click',window.suiriAbrirFilaOffline);
suiriEl('suiri-fila-fechar')?.addEventListener('click',window.suiriFecharFilaOffline);
suiriEl('suiri-fila-tentar')?.addEventListener('click',() => void window.processarFilaOffline());
document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    const s = suiriStatusFila();
    if (s.online && ['rede','pendente'].includes(s.estado)) void window.processarFilaOffline();
    else suiriRenderFila(s);
});

const suiriTelas = [
    ['operacao','conteudo-operacional','☀','Missão'],
    ['central','conteudo-central','◈','Central de Comando'],
    ['painel','conteudo-painel-ao-vivo','♙','Ao vivo'],
    ['gestao','conteudo-gestao-compras-contas','▦','Gestão'],
    ['relatorios','conteudo-relatorios','▥','Relatórios'],
    ['admin','conteudo-admin','♙','Equipe'],
    ['perfil','conteudo-perfil','◉','Perfil'],
    ['configuracoes','conteudo-configuracoes','☷','Ajustes'],
    ['empresa','conteudo-minha-empresa','▥','Minha empresa']
];
const suiriTelasNaoConfiguraveis = ['configuracoes','empresa','central'];
const suiriPodeConsultarEquipe = () => ['ponto','financeiro'].some(window.podeSuiri);
let suiriTelaAtual = 'operacao';
function suiriTelasPermitidas() {
    return suiriTelas.filter(([id]) => ['operacao','central','perfil','configuracoes'].includes(id) ||
        (id === 'admin' ? !!perfilAtual?.is_admin || suiriPodeConsultarEquipe() || window.podeSuiri('setores') :
        id === 'empresa' ? !!perfilAtual?.is_admin || ['compras','gestao','contas'].some(window.podeSuiri) :
        id === 'painel' ? window.podeSuiri('inspecao') :
        id === 'relatorios' ? window.podeSuiri('relatorios') : ['gestao','compras','contas','fechar_caixa'].some(window.podeSuiri)));
}
function suiriAtualizarAcoes() {
    const turno = suiriTelaAtual === 'operacao';
    if (!turno) suiriEl('cartao-registro-ponto').open = false;
    const simples = !perfilAtual?.is_admin && !perfilAtual?.is_socio && !perfilAtual?.is_gerente
        && !['gestao','compras','contas','financeiro','fechar_caixa','relatorios'].some(window.podeSuiri);
    suiriEl('btn-tarefa-autonoma').classList.toggle('oculto',
        !turno || !simples || perfilAtual?.suiri_participa_missoes === false);
    suiriEl('tela-app').dataset.tela = suiriTelaAtual;
    suiriEl('turno-usuario').textContent = perfilAtual?.nome || '';
    document.querySelector('.turno-voltar').hidden = turno;
    document.querySelectorAll('[data-turno]').forEach(btn => btn.hidden = !turno);
    suiriEl('suiri-atualizar-dados').setAttribute('aria-label', suiriTelaAtual === 'central'
        ? 'Atualizar seção da Central' : 'Atualizar dados agora');
}

let suiriTransicaoTela;

function suiriCancelarTransicaoTela() {
    const estado = suiriTransicaoTela;
    suiriTransicaoTela = undefined;
    delete document.documentElement.dataset.suiriDeslize;
    estado?.transicao?.skipTransition();
}

window.alternarTelas = function(tela, secaoGestao) {
    window.suiriSeletores?.fechar();
    window.suiriVisao?.fecharTodos();
    if (tela === 'configuracoes' && secaoGestao) tela = window.suiriConfiguracoes?.areaDaSecao(secaoGestao) ?? tela;
    if (tela === 'gestao' && secaoGestao === 'vales') tela = 'admin';
    if (!suiriTransicaoTela?.atualizando) suiriCancelarTransicaoTela();
    if (!suiriTelasPermitidas().some(t => t[0] === tela)) { window.mostrarToast('Seu acesso não permite abrir esta tela.', 'erro'); return; }
    window.somPop?.();
    window.suiriRotas?.registrar(suiriTelaAtual, tela, secaoGestao);
    suiriTelaAtual = tela;
    for (const [nome,id] of suiriTelas) suiriEl(id)?.classList.toggle('oculto', nome !== tela);
    suiriEl('cabecalho-topo-usuario').classList.toggle('oculto',tela !== 'operacao');
    suiriAtualizarAcoes();
    if (tela === 'perfil') {
        suiriEl('perfil-pagina-nome').textContent = perfilAtual?.nome || 'Funcionário';
        suiriEl('input-meu-whatsapp').value = perfilAtual?.telefone_whatsapp || '';
        window.renderizarPainelPerfilCompleto?.();
    }
    if (tela === 'painel') window.carregarPainelAoVivo?.();
    if (tela === 'admin') window.prepararTelaAdministracao();
    suiriDesenharNav(); suiriAplicarPermissoes();
    if (tela === 'relatorios') window.suiriPrepararRelatorios?.();
    if (tela !== 'gestao') window.fecharLeitorCameraGestao?.();
    if (tela === 'central') window.suiriCentral?.abrirSecao(secaoGestao || 'resumo');
    else if (tela === 'operacao') window.suiriCentral?.carregar();
    if (tela === 'gestao') {
        suiriMostrarBlocoGestao(secaoGestao);
        if (window.podeSuiri('compras')) window.carregarItensComprasModal?.();
        if (window.podeSuiri('contas')) window.carregarContasPagar?.();
        if (window.podeSuiri('fechar_caixa')) window.carregarFechamentoCaixaAtual?.();
        if (suiriComercial()) window.carregarComercialSuiri();
    }
    if (['admin','empresa','configuracoes'].includes(tela)) {
        suiriAtualizarAjustes();
        window.suiriConfiguracoes?.mostrarArea(tela,secaoGestao);
    }
    if (tela === 'empresa') {
        window.suiriSegmentos?.abrirAjustes();
        window.suiriNavegacao?.abrirAjustes();
    }
    if (['perfil','empresa','configuracoes'].includes(tela)) window.suiriAtualizarRanking?.();
    window.scrollTo({top:0,behavior:'instant'});
};

function suiriNavegarComMovimento(tela) {
    const atualmente = suiriTelaAtual;
    const raiz = document.documentElement;
    const modo = raiz.dataset.visual;
    const menu = suiriTelasNoMenu();
    const origem = menu.findIndex(([id]) => id === atualmente);
    const destino = menu.findIndex(([id]) => id === tela);
    if (origem < 0 || destino < 0 || origem === destino || raiz.dataset.movimento === 'reduzido'
        || matchMedia('(prefers-reduced-motion: reduce)').matches
        || document.visibilityState === 'hidden' || document.querySelector('dialog[open], .modal-overlay:not(.oculto)')) {
        return window.alternarTelas(tela);
    }

    const direcao = destino > origem ? 1 : -1;
    if (!document.startViewTransition || modo === 'leve') {
        window.alternarTelas(tela);
        if (suiriTelaAtual === tela) {
            const leve = modo === 'leve';
            suiriEl(menu[destino][1])?.animate?.(
                [{transform: `translateX(${direcao * (leve ? 6 : 14)}px)`}, {transform: 'none'}],
                {duration: leve ? 110 : 180, easing: 'ease-out'});
        }
        return;
    }

    suiriCancelarTransicaoTela();
    const estado = {uid: usuarioAtual?.id, empresa: empresaAtualId};
    suiriTransicaoTela = estado;
    raiz.dataset.suiriDeslize = direcao > 0 ? 'avancar' : 'voltar';
    const concluir = () => {
        if (suiriTransicaoTela !== estado) return;
        suiriTransicaoTela = undefined;
        delete raiz.dataset.suiriDeslize;
    };
    try {
        estado.transicao = document.startViewTransition(() => {
            if (suiriTransicaoTela !== estado || usuarioAtual?.id !== estado.uid || empresaAtualId !== estado.empresa
                || document.querySelector('dialog[open], .modal-overlay:not(.oculto)')) {
                estado.transicao?.skipTransition();
                return;
            }
            estado.atualizando = true;
            try { window.alternarTelas(tela); }
            finally { estado.atualizando = false; }
        });
        estado.transicao.ready.catch(() => {});
        estado.transicao.finished.then(concluir, concluir);
    } catch {
        concluir();
        window.alternarTelas(tela);
    }
}

window.abrirPainelPerfil = () => window.alternarTelas('perfil');
window.abrirPainelAoVivo = () => window.alternarTelas('painel');
window.fecharPainelPerfil = window.fecharPainelAoVivo = () => window.alternarTelas('operacao');
function suiriOrdemPadraoNav() {
    const catalogo = suiriTelas.filter(([id]) => !suiriTelasNaoConfiguraveis.includes(id)).map(([id]) => id);
    const modelo = window.suiriSegmentos?.ordemTelas() || [];
    return [...new Set([...modelo.filter(id => catalogo.includes(id)), ...catalogo])];
}
function suiriTelasNoMenu() {
    const permitidas = suiriTelasPermitidas().filter(([id]) => !suiriTelasNaoConfiguraveis.includes(id) || id === 'central');
    const ordem = [...(window.suiriNavegacao?.atalhos() ?? suiriOrdemPadraoNav())].filter(id => id !== 'central');
    // A Central é estrutural: aparece mesmo em empresas com atalhos antigos personalizados.
    ordem.splice(Math.max(0, ordem.indexOf('operacao') + 1), 0, 'central');
    return ordem.map(id => permitidas.find(tela => tela[0] === id)).filter(Boolean);
}
function suiriDesenharNav() {
    window.atualizarAtalhosSuiri?.();
    const nav = suiriEl('suiri-nav'); if (!nav) return;
    const ranking = suiriEl('suiri-menu-ranking');
    nav.innerHTML = suiriTelasNoMenu().map(([id,,icone,nome]) => `<button type="button" data-tela-suiri="${id}" ${id === suiriTelaAtual ? 'aria-current="page"' : ''}><span aria-hidden="true">${icone}</span><span>${nome}</span></button>`).join('');
    const perfil = nav.querySelector('[data-tela-suiri="perfil"]');
    if (perfil && ranking) perfil.after(ranking);
    const ajustes = suiriEl('suiri-menu-ajustes');
    const empresa = suiriEl('suiri-menu-empresa');
    empresa.hidden = !suiriTelasPermitidas().some(([id]) => id === 'empresa');
    if (suiriTelaAtual === 'empresa') empresa.setAttribute('aria-current', 'page');
    else empresa.removeAttribute('aria-current');
    if (suiriTelaAtual === 'configuracoes') ajustes.setAttribute('aria-current', 'page');
    else ajustes.removeAttribute('aria-current');
    const nomeTela = suiriTelas.find(([id]) => id === suiriTelaAtual)[3];
    suiriEl('suiri-tela-nome').textContent = nomeTela;
    if(suiriEl('suiri-menu-contexto'))suiriEl('suiri-menu-contexto').textContent=nomeTela;
}
let suiriBlocoGestao = '';
function suiriSecoesGestao() {
    return [
        ['comercial','comercial-suiri',suiriComercial()],
        ['pagar','suiri-bloco-pagar',window.podeSuiri('contas')],
        ['compras','suiri-bloco-compras',window.podeSuiri('compras')],
        ['caixa','suiri-bloco-caixa',window.podeSuiri('fechar_caixa')]
    ];
}
function suiriMostrarBlocoGestao(escolha = suiriBlocoGestao) {
    const secoes = suiriSecoesGestao();
    const disponiveis = secoes.filter(([, , permitido]) => permitido);
    suiriBlocoGestao = disponiveis.some(([chave]) => chave === escolha) ? escolha : disponiveis[0]?.[0];
    if (suiriBlocoGestao !== 'pagar') window.fecharLeitorCameraGestao?.();
    for (const [chave,id,permitido] of secoes) {
        const aberto = permitido && chave === suiriBlocoGestao;
        suiriEl(id).hidden = !aberto;
        const botao = document.querySelector('[data-atalho-suiri="'+chave+'"]');
        botao.hidden = !permitido;
        botao.setAttribute('aria-pressed', String(aberto));
        botao.setAttribute('aria-controls', id);
    }
}
function suiriAplicarPermissoes() {
    const marcar = (sel,permitido) => document.querySelectorAll(sel).forEach(el => el.classList.toggle('suiri-sem-acesso',!permitido));
    marcar('#comercial-suiri',suiriComercial());
    marcar('[data-suiri-admin]',!!perfilAtual?.is_admin);
    marcar('[data-suiri-catalogo]',suiriCatalogo());
    document.querySelectorAll('[data-suiri-permissao]').forEach(el => {
        el.classList.toggle('suiri-sem-acesso', !window.podeSuiri(el.dataset.suiriPermissao));
    });
    suiriEl('suiri-bloco-compras')?.classList.toggle('suiri-sem-acesso',!window.podeSuiri('compras'));
    suiriEl('suiri-bloco-pagar')?.classList.toggle('suiri-sem-acesso',!window.podeSuiri('contas'));
    suiriEl('suiri-bloco-caixa')?.classList.toggle('suiri-sem-acesso',!window.podeSuiri('fechar_caixa'));
    // Replace broad staff role visibility with explicit capability checks.
    const checks = {'cartao-financeiro-gerencial':'financeiro','form-nova-tarefa':'tarefas','form-novo-aviso':'avisos','btn-toggle-form-aviso':'avisos','btn-toggle-form-tarefa':'tarefas'};
    for (const [id,perm] of Object.entries(checks)) suiriEl(id)?.classList.toggle('suiri-sem-acesso',!window.podeSuiri(perm));
}
const suiriIniciarOriginal = window.iniciarAppSeguro;
window.iniciarAppSeguro = async function() {
    await suiriIniciarOriginal();
    if (!perfilAtual?.empresa_id) return;
    suiriAplicarPermissoes(); suiriDesenharNav();
    window.atualizarConsumoSuiri?.();
    if (!suiriTelasPermitidas().some(t => t[0] === suiriTelaAtual)) window.alternarTelas('operacao');
    suiriAtualizarAjustes();
    window.suiriAtualizarRanking?.();
    if (localStorage.getItem('suiri_offline_queue')) suiriEl('fila-antiga-aviso')?.classList.remove('oculto');
};

window.suiriConferirAcessos = async function() {
    const uid = usuarioAtual?.id;
    const empresa = empresaAtualId;
    if (!uid || !empresa || !perfilAtual || window.inicializacaoSuiri) return;
    const {data, error} = await cliente.rpc('suiri_acesso_empresa_v1');
    let mudouParticipacao = false;
    if (!error && typeof perfilAtual?.suiri_participa_missoes === 'boolean' && uid === usuarioAtual?.id && empresa === empresaAtualId) {
        const p = await cliente.from('perfis').select('suiri_participa_missoes').eq('id',uid).eq('empresa_id',empresa).maybeSingle();
        mudouParticipacao = !p.error && typeof p.data?.suiri_participa_missoes === 'boolean'
            && p.data.suiri_participa_missoes !== perfilAtual?.suiri_participa_missoes;
    }
    if (error || uid !== usuarioAtual?.id || empresa !== empresaAtualId) return;
    const campos = ['is_admin', 'is_socio', 'is_gerente', 'permissoes_socio', 'permissoes_gerente',
        'suiri_permissoes_individuais', 'pode_fechar_caixa'];
    if (!data || mudouParticipacao || campos.some(campo => JSON.stringify(data[campo]) !== JSON.stringify(perfilAtual[campo]))) {
        if (!data || (perfilAtual.is_admin && !data.is_admin)
            || window.permissoesSuiri().some(chave => !window.permissoesSuiri(data).includes(chave))) {
            document.querySelectorAll('dialog[open]').forEach(dialogo => dialogo.close());
            document.querySelectorAll('.modal-overlay:not(.oculto)').forEach(modal => modal.classList.add('oculto'));
        }
        await window.iniciarApp();
        if (uid !== usuarioAtual?.id || empresa !== empresaAtualId) return;
        if (suiriTelaAtual === 'gestao') suiriMostrarBlocoGestao();
    }
};

// Existing dangerous actions now have server-checked counterparts and clear entry points.
window.excluirColaboradorModal = async function(id) {
    if (!perfilAtual?.is_admin) return suiriErro(new Error('Apenas administradores podem excluir membros.'));
    if(id === undefined) id = suiriEl('select-inspecionar-colab')?.value;
    if (!id) return suiriErro(new Error('Selecione o membro a excluir.'));
    if (String(id) === String(usuarioAtual.id)) return suiriErro(new Error('Para excluir seu próprio acesso, use Ajustes.'));
    const nome = mapaPerfis[id]?.nome || 'este membro';
    if (!confirm(`Excluir definitivamente o acesso de ${nome}? Os registros pessoais de ponto, tarefas autônomas pessoais, vales e consumo serão removidos. Vendas, contas e relatórios da empresa serão preservados.`)) return;
    try { await suiriLimparArquivos(id,false); } catch(e) { return suiriErro(e); }
    const {error} = await cliente.rpc('suiri_excluir_membro',{p_usuario:String(id)});
    if (error) return suiriErro(error);
    suiriEl('resultado-inspecao-colab')?.classList.add('oculto');
    window.mostrarToast('Membro excluído.'); await window.iniciarApp();
};
// A persistent confirmation makes mismatches and server failures visible on mobile.
let suiriExclusao = null;
function suiriDialogoExclusao() {
    let dialogo = suiriEl('confirmar-exclusao-suiri');
    if (dialogo) return dialogo;
    document.body.insertAdjacentHTML('beforeend', `<dialog id="confirmar-exclusao-suiri" aria-labelledby="exclusao-titulo" aria-describedby="exclusao-descricao">
        <form id="form-exclusao-suiri" class="suiri-form" novalidate>
            <div class="suiri-dialog-cabecalho"><h2 id="exclusao-titulo">Confirmar exclusão</h2><button type="button" id="exclusao-fechar" aria-label="Fechar confirmação">×</button></div>
            <p id="exclusao-descricao"></p>
            <div class="suiri-exclusao-aviso"><strong id="exclusao-alvo"></strong><p>Esta exclusão é definitiva e não pode ser desfeita.</p></div>
            <label for="exclusao-confirmacao" id="exclusao-instrucao"></label>
            <input id="exclusao-confirmacao" type="text" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" maxlength="80" aria-describedby="exclusao-exemplo exclusao-status">
            <small id="exclusao-exemplo"></small>
            <p id="exclusao-status" role="status" aria-live="polite" aria-atomic="true"></p>
            <div class="suiri-exclusao-acoes"><button type="button" id="exclusao-cancelar" class="btn-secundario">Cancelar</button><button type="submit" id="exclusao-executar" class="btn-erro">Excluir definitivamente</button></div>
        </form>
    </dialog>`);
    dialogo = suiriEl('confirmar-exclusao-suiri');
    const fechar = () => { if (!suiriExclusao?.ocupado) dialogo.close(); };
    suiriEl('exclusao-fechar').addEventListener('click', fechar);
    suiriEl('exclusao-cancelar').addEventListener('click', fechar);
    dialogo.addEventListener('cancel', e => { if (suiriExclusao?.ocupado) e.preventDefault(); });
    dialogo.addEventListener('close', () => { const foco=suiriExclusao?.foco; suiriExclusao=null; foco?.focus(); });
    suiriEl('exclusao-confirmacao').addEventListener('input', () => {
        if (suiriExclusao?.ocupado) return;
        suiriEl('exclusao-confirmacao').removeAttribute('aria-invalid');
        suiriExclusaoStatus('',false);
    });
    suiriEl('form-exclusao-suiri').addEventListener('submit', suiriConfirmarExclusao);
    return dialogo;
}
function suiriExclusaoStatus(texto,erro) {
    const status=suiriEl('exclusao-status');
    status.textContent=texto;
    status.classList.toggle('suiri-exclusao-erro',!!erro);
}
function suiriExclusaoOcupada(ocupado) {
    suiriExclusao.ocupado=ocupado;
    suiriEl('form-exclusao-suiri').setAttribute('aria-busy',String(ocupado));
    for(const id of ['exclusao-confirmacao','exclusao-executar','exclusao-fechar','exclusao-cancelar'])suiriEl(id).disabled=ocupado;
    suiriEl('exclusao-executar').textContent=ocupado?'Excluindo…':'Excluir definitivamente';
}
async function suiriConfirmarExclusao(evento) {
    evento.preventDefault();
    const pedido=suiriExclusao;
    if (!pedido || pedido.ocupado) return;
    const campo=suiriEl('exclusao-confirmacao');
    const texto=campo.value.trim().toUpperCase();
    const conferido=pedido.empresa?texto.replace(/^EXCLUIR\s+/,'').replace(/[.\/\-\s]/g,''):texto.replace(/\s+/g,' ');
    if (conferido !== pedido.confirmacao) {
        campo.setAttribute('aria-invalid','true');
        suiriExclusaoStatus(pedido.empresa?'A confirmação não confere. Confira o código ou CNPJ acima. Nenhuma exclusão foi iniciada.':'A confirmação não confere. Digite EXCLUIR MINHA CONTA. Nenhuma exclusão foi iniciada.',true);
        campo.focus();
        return;
    }
    if (!navigator.onLine) { suiriExclusaoStatus('Conecte-se à internet para excluir. Nenhuma exclusão foi iniciada.',true);return; }
    if (usuarioAtual?.id !== pedido.usuario || String(empresaAtualId) !== pedido.empresaId) {
        suiriExclusaoStatus('A sessão mudou. Cancele esta janela e entre novamente na conta antes de excluir.',true);return;
    }
    suiriExclusaoOcupada(true);
    let excluido=false;
    try {
        suiriExclusaoStatus('Verificando permissões e removendo as fotos vinculadas…',false);
        await suiriLimparArquivos(pedido.usuario,pedido.empresa);
        suiriExclusaoStatus(pedido.empresa?'Excluindo a empresa, os dados e os acessos…':'Excluindo sua conta e os registros pessoais…',false);
        const {error}=await cliente.rpc(pedido.empresa?'suiri_excluir_empresa':'suiri_excluir_minha_conta',pedido.empresa?{p_confirmacao:'EXCLUIR '+pedido.confirmacao}:{});
        if(error)throw error;
        excluido=true;
        const chave=suiriChaveFila();
        if(chave){try{localStorage.removeItem(chave);}catch{}}
        suiriExclusaoStatus('Exclusão concluída. Voltando à tela de entrada…',false);
        await window.fazerLogoff();
        suiriExclusaoOcupada(false);
        suiriEl('confirmar-exclusao-suiri').close();
        window.mostrarToast(pedido.empresa?'Empresa e acessos excluídos.':'Sua conta foi excluída.');
    } catch(e) {
        suiriExclusaoOcupada(false);
        if(excluido){
            suiriExclusaoStatus('A exclusão foi concluída, mas não foi possível voltar à entrada. Feche e abra o aplicativo novamente.',false);
            suiriEl('exclusao-confirmacao').disabled=true;
            suiriEl('exclusao-executar').disabled=true;
            suiriEl('exclusao-cancelar').textContent='Fechar';
        }else{
            const detalhe=e?.message || 'Não foi possível obter uma resposta do servidor.';
            const ausente=e?.code==='PGRST202'||e?.code==='42883';
            suiriExclusaoStatus((ausente?'A função necessária não foi encontrada no Supabase. ':'Não foi possível concluir a exclusão. ')+detalhe,true);
        }
    }
}
window.excluirContaSuiri = function(empresa) {
    if (!usuarioAtual?.id) return suiriErro(new Error('Entre na conta antes de excluir.'));
    if (empresa && !perfilAtual?.is_admin) return suiriErro(new Error('Apenas administradores podem excluir a empresa.'));
    const globalSemCnpj=dadosEmpresaAtual?.cnpj===null && dadosEmpresaAtual?.id===empresaAtualId;
    const cnpj=globalSemCnpj?'SUI'+String(empresaAtualId).replaceAll('-','').toUpperCase():window.normalizarCNPJ(dadosEmpresaAtual?.cnpj);
    if (empresa && !(globalSemCnpj?/^SUI[A-F0-9]{32}$/:/^[A-Z0-9]{12}\d{2}$/).test(cnpj)) return suiriErro(new Error('Não foi possível identificar o CNPJ da empresa. Reabra sua sessão antes de excluir.'));
    const dialogo=suiriDialogoExclusao();
    if(dialogo.open)return;
    suiriExclusao={empresa:!!empresa,confirmacao:empresa?cnpj:'EXCLUIR MINHA CONTA',usuario:usuarioAtual.id,empresaId:String(empresaAtualId),ocupado:false,foco:document.activeElement};
    suiriEl('form-exclusao-suiri').reset();
    suiriEl('exclusao-confirmacao').removeAttribute('aria-invalid');
    suiriEl('exclusao-cancelar').textContent='Cancelar';
    suiriEl('exclusao-titulo').textContent=empresa?'Excluir empresa e todos os acessos':'Excluir minha conta';
    suiriEl('exclusao-descricao').textContent=empresa?'Serão excluídos os dados do aplicativo desta empresa e as contas de todos os membros vinculados.':'Serão excluídos seu login e seus registros pessoais de ponto, tarefas autônomas, vales e consumo. A empresa e os registros comerciais serão preservados. Se você for o último administrador, transfira a administração antes.';
    suiriEl('exclusao-alvo').textContent=empresa?(dadosEmpresaAtual?.nome_fantasia||'Sua empresa')+' • CNPJ '+cnpj:(perfilAtual?.nome||'Sua conta');
    suiriEl('exclusao-instrucao').textContent=empresa?'Digite o CNPJ desta empresa para confirmar:':'Digite EXCLUIR MINHA CONTA para confirmar:';
    suiriEl('exclusao-exemplo').textContent=empresa?'CNPJ: '+cnpj+' — pode usar a pontuação habitual.':'A frase pode ser digitada em letras maiúsculas ou minúsculas.';
    if (empresa && globalSemCnpj) {
        suiriEl('exclusao-alvo').textContent=dadosEmpresaAtual.nome_fantasia;
        suiriEl('exclusao-instrucao').textContent='Para excluir a empresa, digite o identificador de exclusão mostrado abaixo.';
        suiriEl('exclusao-exemplo').textContent=cnpj;
    }
    suiriExclusaoStatus('',false);
    suiriExclusaoOcupada(false);
    dialogo.showModal();
    suiriEl('exclusao-confirmacao').focus();
};

window.retomarVinculo = async function() {
    if (window.suiriGlobal?.ativo && usuarioAtual && !empresaAtualId) return window.suiriGlobal.abrir(usuarioAtual);
    const cnpj = prompt('Informe o CNPJ da empresa para vincular sua conta:');
    if (!cnpj) return;
    if (!window.validarCNPJ(cnpj)) return suiriErro(new Error('CNPJ inválido.'));
    try {
        const info = await consultarDadosCNPJReceita(window.normalizarCNPJ(cnpj));
        if (!info) throw new Error('Não foi possível consultar o CNPJ. Tente novamente.');
        if (!confirm(`Vincular sua conta a ${info.nome_fantasia || info.razao_social}?`)) return;
        await suiriDB(cliente.rpc('suiri_vincular_empresa',{p_cnpj:window.normalizarCNPJ(cnpj),p_nome:usuarioAtual?.user_metadata?.nome || usuarioAtual?.user_metadata?.full_name || suiriEl('nome-cadastro').value || 'Colaborador',p_empresa:{nome_fantasia:info.nome_fantasia || info.razao_social,razao_social:info.razao_social || ''}}));
        await window.iniciarApp();
    } catch(e) { suiriErro(e); }
};
window.abrirRecuperacaoSuiri = function() {
    suiriEl('modal-recuperacao-suiri')?.classList.remove('oculto');
};
function suiriAtualizarAjustes() {
    suiriEl('ajustes-empresa-nome').textContent = dadosEmpresaAtual?.nome_fantasia || 'Sua empresa';
    suiriEl('ajustes-empresa-cnpj').textContent = dadosEmpresaAtual?.cnpj || '';
    suiriEl('suiri-gestos').checked = suiriGestoMenuAtivo();
    suiriAplicarPermissoes();
    window.suiriConfiguracoes?.atualizar();
}
let contextoComercial='',pedidoComercial=0;
let consultaAnterior;
function encerrarResumoVenda(){
    consultaAnterior=undefined;
    suiriEl('comercial-temporario').hidden=true;
    suiriEl('comercial-consulta').hidden=false;
    document.querySelectorAll('[data-resumo-venda]').forEach(b=>b.setAttribute('aria-pressed','false'));
}
function exibirResumoVenda(filtro){
    if (!suiriComercial() || contextoComercial!==JSON.stringify([usuarioAtual?.id,empresaAtualId])) return;
    if (!consultaAnterior) {
        const {pessoa,filtro,busca,inicio,fim}=suiriEstado;
        consultaAnterior={pessoa,filtro,busca,inicio,fim,modo:suiriEl('comercial-periodo').value};
    }
    // Os totais incluem vendas antigas. A consulta temporária não altera o período salvo.
    const consulta=filtro ? {filtro,pessoa:'',busca:'',modo:'todos'} : consultaAnterior;
    suiriEstado.filtro=suiriEl('comercial-situacao').value=consulta.filtro;
    suiriEstado.busca=suiriEl('comercial-busca').value=consulta.busca;
    suiriEstado.pessoa=consulta.pessoa;
    aplicarPeriodoComercial(consulta.modo,consulta);
    suiriEl('comercial-opcoes').open=consulta.modo==='personalizado';
    suiriEl('comercial-temporario').hidden=!filtro;
    suiriEl('comercial-consulta').hidden=!!filtro;
    suiriEl('comercial-exportar').setAttribute('aria-expanded','false');
    document.querySelectorAll('[data-resumo-venda]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.resumoVenda===filtro)));
    if (!filtro) consultaAnterior=undefined;
    suiriTab('receber');
    suiriRenderComercial();
}

function aplicarPeriodoComercial(modo,preferencia){
    const campo=suiriEl('comercial-periodo');
    if(!campo||!window.suiriVisao)return;
    campo.value=modo;
    const intervalo=modo==='todos'?['','']:modo==='personalizado'?[preferencia?.inicio||'',preferencia?.fim||'']:window.suiriVisao.periodo(modo,window.dataLocal());
    if(!intervalo)return;
    [suiriEstado.inicio,suiriEstado.fim]=intervalo;suiriEl('comercial-inicio').value=intervalo[0];suiriEl('comercial-fim').value=intervalo[1];
}
window.carregarComercialSuiri = async function() {
    if (!suiriComercial()) return;
    const ctx=JSON.stringify([usuarioAtual?.id,empresaAtualId]), pedido=++pedidoComercial;
    if(ctx!==contextoComercial){
        encerrarResumoVenda();
        suiriEl('comercial-opcoes').open=false;
        suiriEl('contato-busca').value='';
        suiriEl('contato-filtro').value='cliente';
        suiriTab('receber');
        contextoComercial=ctx;Object.assign(suiriEstado,{contatos:[],vendas:[],recebimentos:[],filtro:'aberto',pessoa:'',busca:''});
        suiriEl('comercial-situacao').value='aberto';suiriEl('comercial-busca').value='';suiriEl('filtro-comercial-pessoa').replaceChildren(new Option('Todos os clientes',''));
        const salvo=window.suiriVisao?.ler('comercial');
        aplicarPeriodoComercial(['hoje','semana','mes','ano','todos','personalizado'].includes(salvo?.modo)?salvo.modo:'mes',salvo);
        suiriRenderComercial();
    }
    const vigente=()=>pedido===pedidoComercial&&ctx===JSON.stringify([usuarioAtual?.id,empresaAtualId])&&suiriComercial();
    const loading = suiriEl('comercial-status'); loading.textContent = 'Atualizando dados…';
    try {
        const [contatos,vendas,recebimentos] = await Promise.all([
            suiriDB(window.todosRegistrosSuiri(cliente.from('suiri_contatos').select('*').order('nome').order('id'))),
            suiriDB(window.todosRegistrosSuiri(cliente.from('suiri_vendas').select('*').order('data_venda',{ascending:false}).order('id'))),
            suiriDB(window.todosRegistrosSuiri(cliente.from('suiri_recebimentos').select('*').order('data_recebimento',{ascending:false}).order('id')))
        ]);
        if(!vigente())return;
        suiriEstado.contatos=contatos||[]; suiriEstado.vendas=vendas||[]; suiriEstado.recebimentos=recebimentos||[];
        loading.textContent=''; suiriRenderComercial();
    } catch(e) { if(!vigente())return; loading.textContent='Não foi possível carregar o comercial. ' + e.message + ' Confira a atualização SQL do pacote.'; }
};
function suiriSaldo(venda) {
    return Number(venda.total_centavos) - suiriEstado.recebimentos.filter(r => String(r.venda_id) === String(venda.id) && !r.estornado_em).reduce((s,r)=>s+Number(r.valor_centavos),0);
}
function suiriStatusVenda(venda) {
    if (venda.cancelada_em) return 'cancelada';
    if (suiriSaldo(venda) <= 0) return 'paga';
    return venda.vencimento < window.dataLocal() ? 'atrasada' : 'aberta';
}
function suiriVendasFiltradas() {
    return suiriEstado.vendas.filter(v => {
        const s = suiriStatusVenda(v); const contato = suiriEstado.contatos.find(c=>String(c.id)===String(v.contato_id));
        return (!suiriEstado.pessoa || String(v.contato_id) === suiriEstado.pessoa) &&
            (!suiriEstado.inicio || v.data_venda >= suiriEstado.inicio) && (!suiriEstado.fim || v.data_venda <= suiriEstado.fim) &&
            (suiriEstado.filtro === 'todas' || (suiriEstado.filtro === 'aberto' ? ['aberta','atrasada'].includes(s) : s === suiriEstado.filtro)) &&
            (!suiriEstado.busca || `${contato?.nome || ''} ${v.observacao || ''} ${JSON.stringify(v.itens)}`.toLowerCase().includes(suiriEstado.busca.toLowerCase()));
    });
}
function suiriRenderComercial() {
    const clientes = suiriEstado.contatos.filter(c=>c.tipo==='cliente' && c.ativo);
    const listaOptions = '<option value="">Selecione um cliente…</option>' + clientes.map(c=>`<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('');
    const sel=suiriEl('venda-cliente'); const prev=sel.value; sel.innerHTML=listaOptions; sel.value=prev;
    suiriEl('filtro-comercial-pessoa').innerHTML='<option value="">Todos os clientes</option>'+suiriEstado.contatos.filter(c=>c.tipo==='cliente').map(c=>`<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('');
    suiriEl('filtro-comercial-pessoa').value=suiriEstado.pessoa;
    suiriEl('sugestoes-fornecedores').innerHTML=suiriEstado.contatos.filter(c=>c.tipo==='fornecedor' && c.ativo).map(c=>`<option value="${esc(c.nome)}"></option>`).join('');
    const abertas=suiriEstado.vendas.filter(v=>['aberta','atrasada'].includes(suiriStatusVenda(v)));
    suiriEl('suiri-total-receber').textContent=suiriMoeda(abertas.reduce((s,v)=>s+suiriSaldo(v),0));
    suiriEl('suiri-total-atrasado').textContent=suiriMoeda(abertas.filter(v=>suiriStatusVenda(v)==='atrasada').reduce((s,v)=>s+suiriSaldo(v),0));
    suiriEl('suiri-total-clientes').textContent=clientes.length;
    const vendas=suiriVendasFiltradas();
    suiriEl('comercial-quantidade').textContent=consultaAnterior
        ? vendas.length+(vendas.length===1?' venda':' vendas') : '';
    suiriEl('suiri-vendas-lista').innerHTML = vendas.length ? vendas.map(v=> {
        const cliente=suiriEstado.contatos.find(c=>String(c.id)===String(v.contato_id)); const status=suiriStatusVenda(v), saldo=suiriSaldo(v);
        const recs=suiriEstado.recebimentos.filter(r=>String(r.venda_id)===String(v.id));
        return `<article class="comercial-card"><div class="comercial-card-top"><div><strong>${esc(cliente?.nome || 'Cliente arquivado')}</strong><p>Venda em ${suiriData(v.data_venda)} · vence ${suiriData(v.vencimento)}</p></div><span class="situacao situacao-${status}">${{paga:'Recebida',aberta:'Em aberto',atrasada:'Em atraso',cancelada:'Cancelada'}[status]}</span></div><div class="comercial-valores"><span>Total <b>${suiriMoeda(v.total_centavos)}</b></span><span>Saldo <b>${suiriMoeda(v.cancelada_em?0:saldo)}</b></span></div><p>${esc(v.observacao || '')}</p><details><summary>Itens e histórico de pagamentos</summary><ul>${(v.itens || []).map(i=>`<li>${esc(i.quantidade)} × ${esc(i.descricao)} — ${suiriMoeda(i.valor_centavos)} por unidade</li>`).join('')}</ul>${recs.length?recs.map(r=>`<div class="historico-recebimento">${suiriData(r.data_recebimento)} · ${suiriMoeda(r.valor_centavos)} · ${esc(r.forma)} ${r.estornado_em?'<b>Estornado</b>':perfilAtual?.is_admin?`<button type="button" class="btn-texto" data-suiri-acao="estornar" data-id="${esc(r.id)}">Estornar</button>`:''}<p>${esc(r.observacao || '')}</p></div>`).join(''):'<p>Nenhum recebimento registrado.</p>'}${!v.cancelada_em && !recs.some(r=>!r.estornado_em) && perfilAtual?.is_admin?`<button type="button" class="btn-texto perigo" data-suiri-acao="cancelar-venda" data-id="${esc(v.id)}">Cancelar venda</button>`:''}</details>${!v.cancelada_em && saldo>0?`<button type="button" class="btn-principal" data-suiri-acao="receber" data-id="${esc(v.id)}">Registrar recebimento</button>`:''}</article>`;
    }).join('') : '<div class="suiri-vazio"><span>↗</span><strong>Nenhuma venda neste filtro</strong><p>Confira o período, o cliente e a situação da venda.</p></div>';
    suiriRenderContatos();
}
function suiriRenderContatos() {
    const busca=(suiriEl('contato-busca')?.value||'').toLowerCase(); const tipo=suiriEl('contato-filtro')?.value || 'cliente';
    const contatos=suiriEstado.contatos.filter(c=>c.tipo===tipo && `${c.nome} ${c.documento||''} ${c.telefone||''}`.toLowerCase().includes(busca));
    suiriEl('suiri-contatos-lista').innerHTML=contatos.length?contatos.map(c=>{
        const saldo=suiriEstado.vendas.filter(v=>String(v.contato_id)===String(c.id)&&!v.cancelada_em).reduce((s,v)=>s+suiriSaldo(v),0);
        return `<article class="contato-card"><div class="contato-avatar" aria-hidden="true">${esc(c.nome[0].toUpperCase())}</div><div><strong>${esc(c.nome)}</strong><p>${esc(c.documento || '')} ${esc(c.telefone || '')}</p><small>${c.tipo==='cliente'?'A receber: '+suiriMoeda(saldo):esc(window.suiriCategorias?.nome(c.categoria_fornecedor, 'fornecedor')||'Fornecedor')} ${c.ativo?'':' · Arquivado'}</small></div><div class="contato-acoes"><button type="button" class="btn-secundario" data-suiri-acao="editar-contato" data-id="${esc(c.id)}">Editar</button>${c.tipo==='cliente'?`<button type="button" class="btn-secundario" data-suiri-acao="historico" data-id="${esc(c.id)}">Histórico</button>`:''}<button type="button" class="btn-texto perigo" data-suiri-acao="arquivar-contato" data-id="${esc(c.id)}">${c.ativo?'Arquivar':'Reativar'}</button></div></article>`;
    }).join(''):'<div class="suiri-vazio"><span>♧</span><strong>Nenhum cadastro encontrado</strong><p>Adicione seus clientes e fornecedores aqui.</p></div>';
}
function suiriTab(tab) {
    suiriEstado.tab=tab;
    document.querySelectorAll('[data-comercial-painel]').forEach(p=>p.classList.toggle('oculto',p.dataset.comercialPainel!==tab));
    document.querySelectorAll('[data-comercial-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.comercialTab===tab)));
}
window.adicionarLinhaVendaSuiri = function(item={}) {
    const linha=document.createElement('div'); linha.className='venda-item-linha';
    linha.innerHTML=`<label>Produto ou serviço<input name="descricao" list="suiri-produtos" placeholder="Descrição do item" maxlength="180" required value="${esc(item.descricao||'')}"></label><label>Qtd.<input name="quantidade" inputmode="decimal" type="number" min="0.001" step="0.001" required value="${esc(item.quantidade||1)}"></label><label>Preço unitário<input name="valor" inputmode="decimal" placeholder="0,00" required value="${item.valor_centavos!=null?esc((item.valor_centavos/100).toFixed(2).replace('.',',')):''}"></label><button type="button" class="btn-secundario" data-suiri-acao="remover-linha" aria-label="Remover item">×</button>`;
    suiriEl('venda-itens').appendChild(linha);
};
function suiriObterItens() {
    return [...suiriEl('venda-itens').children].map(l=>{
        const descricao=l.querySelector('[name="descricao"]').value.trim();
        const quantidade=Number(l.querySelector('[name="quantidade"]').value);
        const valor_centavos=window.centavosSuiri(l.querySelector('[name="valor"]').value);
        if (!descricao || !Number.isFinite(quantidade) || quantidade<=0 || quantidade>1000000 || valor_centavos<=0) throw new Error('Confira descrição, quantidade e preço dos itens.');
        return {descricao,quantidade,valor_centavos};
    });
}
function suiriRecalcularVenda() { try { suiriEl('venda-total').textContent=suiriMoeda(suiriObterItens().reduce((s,i)=>s+Math.round(i.quantidade*i.valor_centavos),0)); } catch { suiriEl('venda-total').textContent='Preencha os itens'; } }
function suiriAbrirContato(id) {
    const c=suiriEstado.contatos.find(c=>String(c.id)===String(id)) || {tipo:suiriEl('contato-filtro').value};
    const f=suiriEl('form-contato-suiri'); f.reset();
    for(const nome of ['id','nome','tipo','documento','telefone','email','endereco','observacoes']) if(f.elements[nome]) f.elements[nome].value=c[nome]||'';
    window.suiriCategorias?.atualizarCampos();
    if (f.elements.categoria_fornecedor) f.elements.categoria_fornecedor.value = c.categoria_fornecedor || '';
    suiriEl('modal-contato-suiri').classList.remove('oculto'); f.elements.nome.focus();
}
async function suiriExportarCSV() {
    const linhas=[['Cliente','Data da venda','Vencimento','Total '+(window.suiriGlobal?.simbolo||'R$'),'Recebido '+(window.suiriGlobal?.simbolo||'R$'),'Saldo '+(window.suiriGlobal?.simbolo||'R$'),'Situação','Itens','Observação']];
    for(const v of suiriVendasFiltradas()) {
        const saldo=suiriSaldo(v); linhas.push([suiriEstado.contatos.find(c=>String(c.id)===String(v.contato_id))?.nome||'',v.data_venda,v.vencimento,(v.total_centavos/100).toFixed(2),((v.total_centavos-saldo)/100).toFixed(2),((v.cancelada_em?0:saldo)/100).toFixed(2),suiriStatusVenda(v),(v.itens||[]).map(i=>`${i.quantidade}x ${i.descricao}`).join(' / '),v.observacao||'']);
    }
    const campo=v=>{let texto=String(v);if(/^\s*[=+@-]/.test(texto))texto="'"+texto;return '"'+texto.replace(/"/g,'""')+'"';};
    const blob=new Blob(['\uFEFF'+linhas.map(l=>l.map(campo).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const nome = 'suiri-contas-a-receber-' + window.dataLocal() + '.csv';
    if (window.suiriAndroid?.salvarArquivo) {
        if (!await window.suiriAndroid.salvarArquivo(blob, nome, 'text/csv')) throw new Error('O Android não conseguiu salvar o CSV.');
        window.mostrarToast('CSV salvo.');
        return;
    }
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=nome;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
window.parseCardapioSuiri = function(texto) {
    const linhas=String(texto).split(/\r?\n/).filter(x=>x.trim()); const itens=[], erros=[], mapa=new Map();
    linhas.forEach((linha,i)=>{
        // Decimal comma; decimal dot; R$; semicolon, tab or dash separator.
        const m=linha.trim().match(/^(.+?)\s*(?:;|\t|\s[-–—]\s|\s+R\$\s*|\s+)\s*(?:R\$\s*)?(\d[\d.]*,\d{2}|\d+(?:\.\d{1,2})?)\s*$/);
        if(!m) { erros.push(i+1); return; }
        let nome=m[1].trim().replace(/\s*[-–—;]\s*$/,'');
        try { const valor=window.centavosSuiri(m[2]); if(!nome || valor<=0 || nome.length>180) throw new Error(); mapa.set(nome.toLocaleLowerCase('pt-BR'),{nome_item:nome,valor_padrao:valor/100,ativo:true}); } catch { erros.push(i+1); }
    });
    itens.push(...mapa.values());return {itens,erros};
};
let suiriImportacao=[];
function suiriPreviewImportacao() {
    const r=window.parseCardapioSuiri(suiriEl('cardapio-texto').value);suiriImportacao=r.itens;
    suiriEl('cardapio-preview').textContent=`${r.itens.length} itens válidos. ${r.erros.length?'Revise as linhas: '+r.erros.join(', '):'Pronto para importar.'}`;
    suiriEl('btn-importar-cardapio').disabled=!r.itens.length || !!r.erros.length;
}
window.salvarNovoItemCardapio = async function() {
    if (!suiriCatalogo()) return suiriErro(new Error('Você não tem permissão para editar o catálogo.'));
    try {
        const nome=suiriEl('input-novo-item-cardapio-nome').value.trim(); const valor=window.centavosSuiri(suiriEl('input-novo-item-cardapio-valor').value);
        if(!nome || !valor) throw new Error('Informe nome e preço.');
        await suiriDB(cliente.rpc('suiri_importar_cardapio',{p_itens:[{nome_item:nome,valor_padrao:valor/100}],p_atualizar:true}));
        await window.inicializarCardapioConsumo(); window.renderizarListaCardapioGerenciar();
        suiriEl('input-novo-item-cardapio-nome').value='';suiriEl('input-novo-item-cardapio-valor').value='';
        window.mostrarToast('Item salvo no catálogo.');
    }catch(e){suiriErro(e);}
};
function suiriProdutosDatalist() { suiriEl('suiri-produtos').innerHTML=cacheCardapioConsumo.map(i=>`<option value="${esc(i.nome_item)}"></option>`).join(''); }
window.abrirModalGerenciarCardapio = function() {
    if(!suiriCatalogo())return suiriErro(new Error('Você não tem permissão para editar o catálogo.'));
    window.renderizarListaCardapioGerenciar();suiriEl('modal-gerenciar-cardapio').classList.remove('oculto');
};
window.marcarAvisoLido = async function(id) {
    try {
        if (!navigator.onLine) {
            window.adicionarFilaOffline('aviso_leitura', {id});
            suiriEl('aviso-mural-' + id)?.remove();
            const total = suiriEl('lista-avisos').childElementCount;
            suiriEl('secao-quadro-avisos').hidden = !total;
            suiriEl('mural-contador').textContent = total || '';
            window.mostrarToast('Leitura salva para sincronizar.');
            return;
        }
        await suiriDB(cliente.rpc('suiri_ler_aviso',{p_id:String(id)}));
        await Promise.all([window.carregarAvisos(), window.atualizarNotificacoesSuiri?.()]);
    }catch(e){suiriErro(e);}
};

function suiriGestoMenuAtivo() {
    return localStorage.getItem('suiri_gesto_menu') !== 'nao';
}

// UI additions use the existing layout and all original modules.
function suiriMontarUI() {
    document.body.insertAdjacentHTML('beforeend',`<datalist id="suiri-produtos"></datalist><datalist id="sugestoes-fornecedores"></datalist>
    <div id="modal-contato-suiri" class="modal-overlay oculto" role="dialog" aria-modal="true" aria-labelledby="contato-titulo"><div class="modal-conteudo"><div class="modal-header"><h3 id="contato-titulo">Cadastro comercial</h3><button type="button" class="btn-secundario" data-fechar-suiri="modal-contato-suiri" aria-label="Fechar">×</button></div><form id="form-contato-suiri" class="suiri-form"><input type="hidden" name="id"><label>Tipo<select name="tipo"><option value="cliente">Cliente</option><option value="fornecedor">Fornecedor</option></select></label><label>Nome / razão social<input name="nome" required maxlength="180" autocomplete="organization"></label><div class="suiri-grid"><label>CPF / CNPJ (opcional)<input name="documento" maxlength="24"></label><label>Telefone<input name="telefone" type="tel" maxlength="30" autocomplete="tel"></label></div><label>E-mail<input name="email" type="email" maxlength="200" autocomplete="email"></label><label>Endereço<input name="endereco" maxlength="500"></label><label>Observações<textarea name="observacoes" maxlength="2000" rows="2"></textarea></label><button class="btn-principal" type="submit">Salvar cadastro</button></form></div></div>
    <div id="modal-venda-suiri" class="modal-overlay oculto" role="dialog" aria-modal="true" aria-labelledby="venda-titulo"><div class="modal-conteudo modal-grande"><div class="modal-header"><h3 id="venda-titulo">Nova venda / conta a receber</h3><button type="button" class="btn-secundario" data-fechar-suiri="modal-venda-suiri" aria-label="Fechar">×</button></div><form id="form-venda-suiri" class="suiri-form"><label>Cliente<select id="venda-cliente" required></select></label><div class="suiri-grid"><label>Data da venda<input type="date" id="venda-data" required></label><label>Vencimento<input type="date" id="venda-vencimento" required></label></div><div id="venda-itens"></div><button type="button" class="btn-secundario" data-suiri-acao="adicionar-linha">+ Adicionar item</button><label>Observação<textarea id="venda-observacao" rows="2" maxlength="2000"></textarea></label><div class="venda-total">Total da venda <strong id="venda-total">R$ 0,00</strong></div><small>Ao registrar, os novos produtos entram automaticamente no catálogo. O pagamento é lançado separadamente.</small><button class="btn-principal" type="submit">Registrar venda</button></form></div></div>
    <div id="modal-receber-suiri" class="modal-overlay oculto" role="dialog" aria-modal="true" aria-labelledby="receber-titulo"><div class="modal-conteudo"><div class="modal-header"><h3 id="receber-titulo">Registrar recebimento</h3><button type="button" class="btn-secundario" data-fechar-suiri="modal-receber-suiri" aria-label="Fechar">×</button></div><p id="receber-resumo"></p><form id="form-receber-suiri" class="suiri-form"><input type="hidden" id="receber-venda"><label>Valor recebido<input id="receber-valor" inputmode="decimal" required></label><label>Data<input id="receber-data" type="date" required></label><label>Forma<select id="receber-forma"><option>Pix</option><option>Dinheiro</option><option>Cartão</option><option>Transferência</option><option>Boleto</option><option>Outro</option></select></label><label>Observação<textarea id="receber-obs" maxlength="1000" rows="2"></textarea></label><small>Permite pagamentos parciais. O saldo será recalculado.</small><button type="submit" class="btn-principal">Confirmar recebimento</button></form></div></div>
    <div id="modal-recuperacao-suiri" class="modal-overlay oculto" role="dialog" aria-modal="true" aria-label="Criar nova senha"><div class="modal-conteudo"><h3>Escolha sua nova senha</h3><form id="form-recuperacao-suiri" class="suiri-form"><label>Nova senha<input id="recuperacao-nova-senha" type="password" minlength="8" autocomplete="new-password" required></label><label>Repita a senha<input id="recuperacao-confirmar" type="password" minlength="8" autocomplete="new-password" required></label><button type="submit" class="btn-principal">Salvar nova senha</button></form></div></div>`);
    suiriEl('tela-app').insertAdjacentHTML('beforeend',`<main id="conteudo-configuracoes" class="oculto"><section class="cartao-geral"><h2>Ajustes</h2><p class="status-texto">Versão ${esc(window.suiriConfig?.versaoApp || window.suiriConfig?.versao || 'fonte')}</p>${window.suiriConfig?.downloadApk && !window.SuiriAndroidNative ? `<div class="suiri-ajuste suiri-baixar-apk"><div><strong>Aplicativo Android</strong><p>${window.suiriConfig?.versao === 'fonte' ? 'APK 4.4.2 atualmente disponível' : 'APK da mesma versão do site'}</p></div><a class="btn-secundario" href="downloads/Suiri-Empresa.apk" download>Baixar APK para Android</a></div>` : ''}<div class="suiri-ajuste"><div><strong>Modo de cor</strong></div><select id="suiri-tema" aria-label="Modo de cor"><option value="sistema">Como o aparelho</option><option value="claro">Claro</option><option value="escuro">Escuro</option></select></div>
        <div class="suiri-visual-ajustes" id="suiri-visual">
            <div data-suiri-cena aria-hidden="true"></div>
        </div>
        <label class="suiri-ajuste"><div><strong>Abrir menu com um gesto</strong><p>Deslize para a direita para abrir o menu e para a esquerda para fechar.</p></div><input type="checkbox" id="suiri-gestos"></label><div class="suiri-ajuste"><div><strong id="ajustes-empresa-nome">Sua empresa</strong><p id="ajustes-empresa-cnpj"></p></div><button type="button" class="btn-secundario" data-suiri-admin onclick="window.abrirModalPerfilEmpresa()">Editar empresa</button></div><section id="suiri-ranking-ajustes" data-suiri-admin hidden><label class="suiri-ajuste"><strong>Progresso e ranking da equipe</strong><input id="suiri-ranking-habilitado" type="checkbox" aria-describedby="suiri-ranking-config-status" disabled></label><p id="suiri-ranking-config-status" class="status-texto" role="status"></p></section><button type="button" class="btn-secundario" onclick="confirmarSaidaContaSuiri()">Sair da conta</button><div class="suiri-zona-exclusao"><h3>Exclusões definitivas</h3><p>Leia a confirmação com atenção. O último administrador precisa transferir a administração antes de excluir somente sua conta.</p><button type="button" class="btn-erro" data-suiri-acao="excluir-conta">Excluir minha conta</button><div data-suiri-admin><p>Excluir a empresa remove os dados do aplicativo e as contas de todos os membros vinculados.</p><button type="button" class="btn-erro" data-suiri-acao="excluir-empresa">Excluir empresa e todos os acessos</button></div></div><p id="fila-antiga-aviso" class="oculto">Há dados de uma fila offline antiga neste aparelho. Eles foram preservados e não serão enviados automaticamente, pois não registravam o dono da conta.</p></section></main>`);
    suiriEl('conteudo-gestao-compras-contas').insertAdjacentHTML('afterbegin',`
        <section id="comercial-suiri" class="painel-unificado-bloco">
            <div class="comercial-cabecalho">
                <div><h2>Recebimentos</h2><small>Todo o período</small></div>
                <button type="button" class="btn-principal" data-suiri-acao="nova-venda">+ Nova venda</button>
            </div>
            <div class="suiri-kpis" role="group" aria-label="Ver vendas de todo o período">
                <button type="button" data-resumo-venda="aberto" aria-controls="suiri-vendas-lista">
                    <span>A receber</span><strong id="suiri-total-receber">—</strong>
                </button>
                <button type="button" data-resumo-venda="atrasada" aria-controls="suiri-vendas-lista">
                    <span>Em atraso</span><strong id="suiri-total-atrasado">—</strong>
                </button>
            </div>
            <div class="suiri-tabs" role="tablist" aria-label="Gestão comercial">
                <button type="button" role="tab" data-comercial-tab="receber" aria-selected="true">↗ Vendas</button>
                <button type="button" role="tab" data-comercial-tab="contatos" aria-selected="false">♧ Clientes e fornecedores</button>
            </div>
            <p id="comercial-status" role="status"></p>
            <div data-comercial-painel="receber">
                <div class="vendas-temporarias" id="comercial-temporario" hidden>
                    <button type="button" id="comercial-restaurar">Voltar</button>
                    <span role="status" id="comercial-quantidade"></span>
                    <button type="button" id="comercial-exportar" aria-controls="comercial-consulta" aria-expanded="false">Exportar</button>
                </div>
                <div class="vendas-consulta" id="comercial-consulta">
                    <input type="search" id="comercial-busca" placeholder="Buscar cliente ou produto" aria-label="Buscar vendas por cliente ou produto">
                    <select id="comercial-situacao" aria-label="Situação">
                        <option value="aberto">Em aberto</option><option value="atrasada">Em atraso</option>
                        <option value="paga">Recebidas</option><option value="cancelada">Canceladas</option>
                        <option value="todas">Todas</option>
                    </select>
                    <select id="comercial-periodo" aria-label="Período das vendas">
                        <option value="mes">Mês atual</option><option value="hoje">Hoje</option>
                        <option value="semana">Semana atual</option><option value="ano">Ano atual</option>
                        <option value="todos">Todo o período</option><option value="personalizado">Personalizado</option>
                    </select>
                    <select id="filtro-comercial-pessoa" aria-label="Cliente"></select>
                    <details class="suiri-detalhes" id="comercial-opcoes">
                        <summary>Datas e exportação</summary>
                        <div class="suiri-filtros">
                            <label>Vendas de<input type="date" id="comercial-inicio"></label>
                            <label>Até<input type="date" id="comercial-fim"></label>
                            <button type="button" class="btn-secundario" data-suiri-acao="csv">Baixar CSV</button>
                            <button type="button" class="btn-secundario" data-suiri-acao="pdf-comercial">Baixar PDF</button>
                        </div>
                    </details>
                </div>
                <div id="suiri-vendas-lista"></div>
            </div>
            <div data-comercial-painel="contatos" class="oculto">
                <p class="comercial-ativos">Clientes ativos <strong id="suiri-total-clientes">—</strong></p>
                <div class="suiri-filtros">
                    <select id="contato-filtro" aria-label="Tipo de cadastro"><option value="cliente">Clientes</option><option value="fornecedor">Fornecedores</option></select>
                    <input id="contato-busca" placeholder="Nome, documento ou telefone" aria-label="Buscar contato">
                    <button type="button" class="btn-principal" data-suiri-acao="novo-contato">+ Cadastrar</button>
                </div>
                <div id="suiri-contatos-lista"></div>
            </div>
        </section>
        <nav class="suiri-atalhos" aria-label="Seções de Gestão">
            <button type="button" data-atalho-suiri="comercial" aria-label="Vendas e recebimentos">Vendas</button>
            <button type="button" data-atalho-suiri="pagar" aria-label="Contas a pagar">A pagar</button>
            <button type="button" data-atalho-suiri="compras">Compras</button>
            <button type="button" data-atalho-suiri="caixa">Caixa</button>
        </nav>`);
    suiriEl('form-lancar-vale')?.addEventListener('submit', event => {
        event.preventDefault();
        window.lancarVale();
    });
    const blocos=suiriEl('conteudo-gestao-compras-contas').querySelectorAll(':scope > .painel-unificado-bloco');
    if(blocos[1])blocos[1].id='suiri-bloco-compras';if(blocos[2])blocos[2].id='suiri-bloco-pagar';
    const atalhos=suiriEl('conteudo-gestao-compras-contas').querySelector('.suiri-atalhos');
    atalhos.before(Object.assign(document.createElement('h2'),{textContent:'Gestão',className:'suiri-gestao-titulo'}));
    atalhos.after(suiriEl('comercial-suiri'));
    suiriEl('input-conta-fornecedor-gestao').setAttribute('list','sugestoes-fornecedores');
    suiriEl('modal-gerenciar-cardapio').querySelector('.modal-conteudo').insertAdjacentHTML('beforeend',`<details class="suiri-importar"><summary>Importar cardápio por texto ou arquivo</summary><p>Uma linha por produto: <b>Suco de uva; 12,50</b>. Você revisa antes de salvar. Máximo: 500 itens por envio.</p><label>Arquivo de texto (.txt ou .csv)<input type="file" id="cardapio-arquivo" accept=".txt,.csv,text/plain,text/csv"></label><label>Texto do cardápio<textarea id="cardapio-texto" rows="6" placeholder="Suco de uva; 12,50&#10;Água mineral; 5,00"></textarea></label><button type="button" class="btn-secundario" data-suiri-acao="preview-cardapio">Revisar texto</button><button type="button" class="btn-secundario" data-suiri-acao="cardapio-original">Carregar cardápio original do Sabor da Costa</button><p id="cardapio-preview" aria-live="polite"></p><label><input id="cardapio-atualizar" type="checkbox"> Atualizar preço dos itens já cadastrados</label><button type="button" class="btn-principal" data-suiri-acao="importar-cardapio" id="btn-importar-cardapio" disabled>Importar itens revisados</button></details>`);
    suiriEl('form-venda-suiri').addEventListener('submit',e=>{e.preventDefault();suiriExecutar(e.submitter,async()=>{
        const itens=suiriObterItens();if(!itens.length)throw new Error('Adicione pelo menos um item.');
        const form=e.currentTarget;form.dataset.operacao ||= suiriUID();
        const contato=suiriEl('venda-cliente').value;if(!contato)throw new Error('Selecione um cliente.');
        await suiriDB(cliente.rpc('suiri_registrar_venda',{p_contato:contato,p_itens:itens,p_data:suiriEl('venda-data').value,p_vencimento:suiriEl('venda-vencimento').value,p_observacao:suiriEl('venda-observacao').value.trim(),p_operacao:form.dataset.operacao}));
        delete form.dataset.operacao;suiriEl('modal-venda-suiri').classList.add('oculto');window.mostrarToast('Venda registrada. O saldo está em contas a receber.');await window.carregarComercialSuiri();await window.inicializarCardapioConsumo();
    });});
    suiriEl('form-contato-suiri').addEventListener('submit',e=>{e.preventDefault();const form=e.currentTarget;suiriExecutar(e.submitter,async()=>{
        const fd=new FormData(form);const dados=Object.fromEntries(fd);const id=dados.id;delete dados.id;dados.nome=dados.nome.trim();
        if (window.suiriCategorias?.disponivel()) {
            dados.categoria_fornecedor = dados.tipo === 'fornecedor' ? dados.categoria_fornecedor || null : null;
        } else delete dados.categoria_fornecedor;
        if(!dados.nome)throw new Error('Informe o nome.');
        if(id) await suiriDB(cliente.from('suiri_contatos').update(dados).eq('id',id));
        else {form.dataset.id ||= suiriUID();await suiriDB(cliente.from('suiri_contatos').upsert([{...dados,id:form.dataset.id}],{onConflict:'id'}));}
        delete form.dataset.id;suiriEl('modal-contato-suiri').classList.add('oculto');await window.carregarComercialSuiri();window.mostrarToast('Cadastro salvo.');
    });});
    suiriEl('form-receber-suiri').addEventListener('submit',e=>{e.preventDefault();const form=e.currentTarget;suiriExecutar(e.submitter,async()=>{
        form.dataset.operacao ||= suiriUID();
        await suiriDB(cliente.rpc('suiri_receber_venda',{p_venda:suiriEl('receber-venda').value,p_valor:window.centavosSuiri(suiriEl('receber-valor').value),p_data:suiriEl('receber-data').value,p_forma:suiriEl('receber-forma').value,p_observacao:suiriEl('receber-obs').value,p_operacao:form.dataset.operacao}));
        delete form.dataset.operacao;suiriEl('modal-receber-suiri').classList.add('oculto');await window.carregarComercialSuiri();window.mostrarToast('Recebimento registrado.');
    });});
    suiriEl('form-recuperacao-suiri').addEventListener('submit',e=>{e.preventDefault();suiriExecutar(e.submitter,async()=>{
        const senha=suiriEl('recuperacao-nova-senha').value;if(senha!==suiriEl('recuperacao-confirmar').value)throw new Error('As senhas não são iguais.');
        const {error}=await cliente.auth.updateUser({password:senha});if(error)throw error;
        suiriEl('modal-recuperacao-suiri').classList.add('oculto');window.mostrarToast('Nova senha salva. Entre com ela no próximo acesso.');
    });});
    suiriEl('suiri-gestos').addEventListener('change',e=>localStorage.setItem('suiri_gesto_menu',e.target.checked?'sim':'nao'));
    suiriEl('cardapio-arquivo').addEventListener('change',async e=>{
        const f=e.target.files[0];if(!f)return;if(f.size>1024*1024)return suiriErro(new Error('O arquivo deve ter até 1 MB.'));
        suiriEl('cardapio-texto').value=await f.text();suiriPreviewImportacao();
    });
    suiriEl('cardapio-texto').addEventListener('input',()=>{suiriImportacao=[];suiriEl('btn-importar-cardapio').disabled=true;suiriEl('cardapio-preview').textContent='Texto alterado. Revise novamente antes de importar.';});
    for(const id of ['contato-busca','contato-filtro'])suiriEl(id).addEventListener('input',suiriRenderContatos);
    for (const b of document.querySelectorAll('[data-resumo-venda]')) {
        b.addEventListener('click',()=>exibirResumoVenda(b.getAttribute('aria-pressed')==='true'?'':b.dataset.resumoVenda));
    }
    suiriEl('comercial-restaurar').addEventListener('click',()=>{
        if (consultaAnterior) exibirResumoVenda('');
    });
    suiriEl('comercial-exportar').addEventListener('click',e=>{
        if (!consultaAnterior || !suiriComercial()) return;
        const abrir=suiriEl('comercial-consulta').hidden;
        suiriEl('comercial-consulta').hidden=!abrir;
        suiriEl('comercial-opcoes').open=abrir;
        e.currentTarget.setAttribute('aria-expanded',String(abrir));
    });
    const filtros={'comercial-busca':'busca','comercial-situacao':'filtro','filtro-comercial-pessoa':'pessoa','comercial-inicio':'inicio','comercial-fim':'fim'};
    for(const [id,chave]of Object.entries(filtros))suiriEl(id).addEventListener('input',e=>{
        encerrarResumoVenda();
        suiriEstado[chave]=e.target.value;
        if(id==='comercial-inicio'||id==='comercial-fim'){suiriEl('comercial-periodo').value='personalizado';window.suiriVisao?.salvar('comercial',{modo:'personalizado',inicio:suiriEstado.inicio,fim:suiriEstado.fim});}
        suiriRenderComercial();
    });
    suiriEl('comercial-periodo').addEventListener('change',e=>{encerrarResumoVenda();const modo=e.target.value;if(modo!=='personalizado')aplicarPeriodoComercial(modo);else suiriEl('comercial-inicio').closest('details').open=true;window.suiriVisao?.salvar('comercial',{modo,inicio:suiriEstado.inicio,fim:suiriEstado.fim});suiriRenderComercial();});
    suiriEl('venda-itens').addEventListener('input',suiriRecalcularVenda);
    suiriEl('venda-itens').addEventListener('change',e=>{
        if(e.target.name!=='descricao')return;const item=cacheCardapioConsumo.find(i=>i.nome_item.toLowerCase()===e.target.value.trim().toLowerCase());
        if(item)e.target.closest('.venda-item-linha').querySelector('[name="valor"]').value=Number(item.valor_padrao).toFixed(2).replace('.',',');suiriRecalcularVenda();
    });
    // Show own consent dialogs with Escape, restore keyboard focus and contain Tab.
    let focoAnterior=null;
    const observer=new MutationObserver(records=>{for(const rec of records){const el=rec.target;if(!el.id?.startsWith('modal-'))continue;if(!el.classList.contains('oculto') && rec.oldValue?.includes('oculto')){focoAnterior=document.activeElement;el.querySelector('input:not([type="hidden"]),select:not(.suiri-select-nativo),button,textarea')?.focus();}}});
    document.querySelectorAll('.modal-overlay').forEach(m=>observer.observe(m,{attributes:true,attributeFilter:['class'],attributeOldValue:true}));
    document.addEventListener('keydown',e=>{
        if(document.getElementById('suiri-seletor-modal')?.open)return;
        const modal=[...document.querySelectorAll('.modal-overlay:not(.oculto)')].at(-1);if(!modal)return;
        if(e.key==='Escape' && modal.id!=='modal-recuperacao-suiri'){modal.classList.add('oculto');focoAnterior?.focus();}
        if(e.key==='Tab'){const nodes=[...modal.querySelectorAll('button,input,select,textarea,summary,[tabindex="0"]')].filter(n=>!n.disabled && n.tabIndex>=0 && n.offsetParent!==null);const i=nodes.indexOf(document.activeElement);if((e.shiftKey&&i<=0)||(!e.shiftKey&&i===nodes.length-1)){e.preventDefault();nodes[e.shiftKey?nodes.length-1:0]?.focus();}}
    });
    const menu = suiriEl('suiri-menu-lateral');
    const abrirMenu = suiriEl('suiri-menu-abrir');
    const telaApp = suiriEl('tela-app');
    if ('IntersectionObserver' in window) {
        let observadorOrigem;
        function observarOrigemDoMenu() {
            observadorOrigem?.disconnect();
            const topo = Number.parseFloat(getComputedStyle(abrirMenu).top) || 0;
            observadorOrigem = new IntersectionObserver(([origem]) => {
                abrirMenu.classList.toggle('suiri-menu-no-canto',
                    !telaApp.classList.contains('oculto') && !origem.isIntersecting
                    && origem.boundingClientRect.bottom <= topo);
            }, {rootMargin: `-${topo}px 0px 0px 0px`});
            observadorOrigem.observe(suiriEl('suiri-menu-origem'));
        }
        observarOrigemDoMenu();
        window.addEventListener('resize', observarOrigemDoMenu);
    }
    const haJanelaAberta = () => document.querySelector('dialog[open], .modal-overlay:not(.oculto)');
    const ajustes = suiriEl('suiri-menu-ajustes');
    const secoes = suiriEl('suiri-menu-configuracoes');
    const expandirAjustes = aberto => {
        secoes.hidden = !aberto;
        ajustes.setAttribute('aria-expanded', String(aberto));
    };
    let arrastoMenu;
    const mostrarMenu = () => {
        if (haJanelaAberta() || !usuarioAtual || telaApp.classList.contains('oculto')) return;
        window.suiriConfiguracoes?.prepararMenu();
        expandirAjustes(suiriTelaAtual === 'configuracoes');
        window.prepararBuscaMenu?.();
        menu.showModal();
        abrirMenu.setAttribute('aria-expanded', 'true');
    };
    abrirMenu.addEventListener('click', mostrarMenu);
    ajustes.addEventListener('click', () => expandirAjustes(secoes.hidden));
    suiriEl('suiri-menu-ranking').addEventListener('click', () => {
        menu.close();
        window.suiriAbrirRanking?.();
    });
    abrirMenu.addEventListener('pointerdown', evento => {
        if (evento.pointerType === 'touch' || evento.button !== 0 || !suiriGestoMenuAtivo()) return;
        arrastoMenu = {id: evento.pointerId, x: evento.clientX, y: evento.clientY};
        abrirMenu.setPointerCapture?.(evento.pointerId);
    });
    abrirMenu.addEventListener('pointerup', evento => {
        if (arrastoMenu?.id !== evento.pointerId) return;
        const dx = evento.clientX - arrastoMenu.x;
        const dy = evento.clientY - arrastoMenu.y;
        arrastoMenu = undefined;
        if (dx >= 25 && dx >= Math.abs(dy) * 1.25) mostrarMenu();
    });
    abrirMenu.addEventListener('lostpointercapture', () => { arrastoMenu = undefined; });
    suiriEl('suiri-menu-fechar').addEventListener('click', () => menu.close());
    menu.addEventListener('click', evento => { if (evento.target === menu) menu.close(); });
    menu.addEventListener('close', () => {
        if (menu.open) return;
        abrirMenu.setAttribute('aria-expanded', 'false');
        if (!telaApp.classList.contains('oculto') && !document.querySelector('dialog[open]')
            && (document.activeElement === document.body || menu.contains(document.activeElement))) {
            abrirMenu.focus({preventScroll:true});
        }
    });
    const observarSessaoDoMenu = new MutationObserver(() => {
        if (menu.open && telaApp.classList.contains('oculto')) menu.close();
    });
    observarSessaoDoMenu.observe(telaApp, {attributes:true, attributeFilter:['class']});

    function ouvirDeslize(superficie, direcao, disponivel, concluir) {
        let deslize;
        const edicao = 'input, textarea, select, canvas, video, [contenteditable], [draggable="true"], .modal-overlay, .autocomplete-container';
        superficie.addEventListener('touchstart', evento => {
            deslize = undefined;
            if (evento.touches.length !== 1 || !perfilAtual || !suiriGestoMenuAtivo()
                || !disponivel() || evento.target.closest(edicao)) return;
            for (let elemento = evento.target; elemento && elemento !== superficie; elemento = elemento.parentElement) {
                const rolagem = getComputedStyle(elemento).overflowX;
                if (['auto', 'scroll'].includes(rolagem) && elemento.scrollWidth > elemento.clientWidth + 4) return;
            }
            const toque = evento.touches[0];
            deslize = {id: toque.identifier, x: toque.clientX, y: toque.clientY, inicio: evento.timeStamp};
        }, {passive:true});
        superficie.addEventListener('touchmove', evento => {
            if (!deslize) return;
            const toque = evento.touches[0];
            if (evento.touches.length !== 1 || toque.identifier !== deslize.id) {
                deslize = undefined;
                return;
            }
            const horizontal = direcao * (toque.clientX - deslize.x);
            const vertical = Math.abs(toque.clientY - deslize.y);
            if (horizontal < -20 || (vertical >= 22 && vertical > Math.abs(horizontal) * 1.25)) {
                deslize = undefined;
            } else if (horizontal >= 16 && horizontal >= vertical * 1.25 && evento.cancelable) {
                evento.preventDefault();
            }
        }, {passive:false});
        superficie.addEventListener('touchend', evento => {
            const origem = deslize;
            deslize = undefined;
            if (!origem || evento.timeStamp - origem.inicio > 1200 || !suiriGestoMenuAtivo() || !disponivel()) return;
            const toque = Array.from(evento.changedTouches).find(item => item.identifier === origem.id);
            if (!toque) return;
            const horizontal = direcao * (toque.clientX - origem.x);
            const vertical = Math.abs(toque.clientY - origem.y);
            if (horizontal < 46 || horizontal < vertical * 1.25) return;
            // Um deslize começado em um botão não deve disparar também o toque.
            if (evento.cancelable) evento.preventDefault();
            concluir();
        }, {passive:false});
        superficie.addEventListener('touchcancel', () => { deslize = undefined; }, {passive:true});
    }
    ouvirDeslize(telaApp, 1, () => !haJanelaAberta(), mostrarMenu);
    ouvirDeslize(menu, -1, () => haJanelaAberta() === menu, () => menu.close());
}
suiriMontarUI();

document.addEventListener('click',e=>{
    const nav=e.target.closest('[data-tela-suiri]');
    if(nav) {
        const menu = suiriEl('suiri-menu-lateral');
        if (menu.open) menu.close();
        return suiriNavegarComMovimento(nav.dataset.telaSuiri);
    }
    const close=e.target.closest('[data-fechar-suiri]');if(close){suiriEl(close.dataset.fecharSuiri).classList.add('oculto');return;}
    const tab=e.target.closest('[data-comercial-tab]');if(tab)return suiriTab(tab.dataset.comercialTab);
    const atalho=e.target.closest('[data-atalho-suiri]');if(atalho)return suiriMostrarBlocoGestao(atalho.dataset.atalhoSuiri);
    const btn=e.target.closest('[data-suiri-acao]');if(!btn)return;
    suiriExecutar(btn,async()=>{
        const acao=btn.dataset.suiriAcao,id=btn.dataset.id;
        if(acao==='nova-venda'){
            if(!suiriEstado.contatos.some(c=>c.tipo==='cliente'&&c.ativo)){suiriTab('contatos');suiriAbrirContato();window.mostrarToast('Cadastre um cliente para registrar a venda.','info');return;}
            suiriEl('form-venda-suiri').reset();delete suiriEl('form-venda-suiri').dataset.operacao;suiriEl('venda-data').value=suiriEl('venda-vencimento').value=window.dataLocal();suiriEl('venda-itens').innerHTML='';window.adicionarLinhaVendaSuiri();suiriRecalcularVenda();suiriEl('modal-venda-suiri').classList.remove('oculto');
        }else if(acao==='novo-contato')suiriAbrirContato();
        else if(acao==='editar-contato')suiriAbrirContato(id);
        else if(acao==='arquivar-contato'){
            const c=suiriEstado.contatos.find(c=>String(c.id)===String(id));if(!confirm(`${c.ativo?'Arquivar':'Reativar'} ${c.nome}? Seu histórico será preservado.`))return;
            await suiriDB(cliente.from('suiri_contatos').update({ativo:!c.ativo}).eq('id',id));await window.carregarComercialSuiri();
        }else if(acao==='historico'){
            encerrarResumoVenda();suiriEstado.pessoa=id;suiriEstado.filtro='todas';suiriEstado.busca='';suiriEstado.inicio='';suiriEstado.fim='';
            suiriEl('comercial-situacao').value='todas';suiriEl('comercial-periodo').value='todos';for(const campo of ['comercial-inicio','comercial-fim','comercial-busca'])suiriEl(campo).value='';suiriTab('receber');suiriRenderComercial();
        }else if(acao==='adicionar-linha')window.adicionarLinhaVendaSuiri();
        else if(acao==='remover-linha'){btn.closest('.venda-item-linha').remove();suiriRecalcularVenda();}
        else if(acao==='receber'){
            const v=suiriEstado.vendas.find(v=>String(v.id)===String(id));const f=suiriEl('form-receber-suiri');f.reset();delete f.dataset.operacao;
            suiriEl('receber-venda').value=id;suiriEl('receber-valor').value=(suiriSaldo(v)/100).toFixed(2).replace('.',',');suiriEl('receber-data').value=window.dataLocal();suiriEl('receber-resumo').textContent='Saldo desta venda: '+suiriMoeda(suiriSaldo(v));suiriEl('modal-receber-suiri').classList.remove('oculto');
        }else if(acao==='estornar'||acao==='cancelar-venda'){
            const motivo=prompt(acao==='estornar'?'Motivo do estorno (preserva o histórico):':'Motivo do cancelamento da venda:');if(!motivo?.trim())return;
            await suiriDB(cliente.rpc(acao==='estornar'?'suiri_estornar_recebimento':'suiri_cancelar_venda',{p_id:id,p_motivo:motivo.trim()}));await window.carregarComercialSuiri();
        }else if(acao==='csv')await suiriExportarCSV();
        else if(acao==='pdf-comercial')await suiriPDFComercial();
        else if(acao==='excluir-conta')await window.excluirContaSuiri(false);
        else if(acao==='excluir-empresa')await window.excluirContaSuiri(true);
        else if(acao==='preview-cardapio')suiriPreviewImportacao();
        else if(acao==='cardapio-original'){
            suiriEl('cardapio-texto').value=(window.cardapioOriginalSaborDaCosta||[]).map(i=>`${i.nome_item}; ${Number(i.valor_padrao).toFixed(2).replace('.',',')}`).join('\n');suiriPreviewImportacao();
        }else if(acao==='importar-cardapio'){
            if(!suiriImportacao.length || suiriImportacao.length>500)throw new Error('Revise o texto e envie entre 1 e 500 itens.');
            await suiriDB(cliente.rpc('suiri_importar_cardapio',{p_itens:suiriImportacao,p_atualizar:suiriEl('cardapio-atualizar').checked}));
            await window.inicializarCardapioConsumo();window.renderizarListaCardapioGerenciar();window.mostrarToast('Cardápio importado.');suiriImportacao=[];suiriEl('btn-importar-cardapio').disabled=true;
        }
    });
});
async function suiriPDFComercial() {
    if(typeof html2pdf==='undefined')throw new Error('O gerador de PDF não carregou. Confira sua conexão.');
    const vendas=suiriVendasFiltradas();
    const el=document.createElement('div');el.className='suiri-pdf';
    el.innerHTML=`<h1>${esc(dadosEmpresaAtual?.nome_fantasia || 'Suiri')}</h1><p>CNPJ: ${esc(dadosEmpresaAtual?.cnpj || '')}</p><h2>Contas a receber</h2><p>Emissão: ${suiriData(window.dataLocal())}. Filtros: ${esc(suiriEstado.filtro)} · vendas de ${suiriData(suiriEstado.inicio)} até ${suiriData(suiriEstado.fim)}.</p>${vendas.length?vendas.map(v=>`<section><h3>${esc(suiriEstado.contatos.find(c=>String(c.id)===String(v.contato_id))?.nome || 'Cliente')}</h3><p>Venda: ${suiriData(v.data_venda)} | Vencimento: ${suiriData(v.vencimento)} | ${esc(suiriStatusVenda(v))}</p><p>Total: ${suiriMoeda(v.total_centavos)} | Saldo: ${suiriMoeda(v.cancelada_em?0:suiriSaldo(v))}</p><p>${(v.itens||[]).map(i=>`${esc(i.quantidade)} × ${esc(i.descricao)} (${suiriMoeda(i.valor_centavos)})`).join(' · ')}</p><p>${esc(v.observacao || '')}</p></section>`).join(''):'<p>Nenhuma venda corresponde aos filtros.</p>'}`;
    const nome = 'suiri-receber-' + window.dataLocal() + '.pdf';
    const pdf = html2pdf().set({margin:12,filename:nome,html2canvas:{scale:2},jsPDF:{unit:'mm',format:'a4'},pagebreak:{mode:['css','legacy']}}).from(el);
    if (window.suiriAndroid?.salvarArquivo) {
        if (!await window.suiriAndroid.salvarArquivo(await pdf.outputPdf('blob'), nome, 'application/pdf')) {
            throw new Error('O Android não conseguiu salvar o PDF.');
        }
        window.mostrarToast('PDF salvo.');
    } else {
        await pdf.save();
    }
}

async function suiriLimparArquivos(usuario,todaEmpresa) {
    const arquivos=await suiriDB(cliente.rpc('suiri_arquivos_exclusao',{p_usuario:usuario,p_toda_empresa:todaEmpresa}));
    for(let i=0;i<(arquivos||[]).length;i+=50){
        const lote=arquivos.slice(i,i+50); const {error}=await cliente.storage.from('sistema-imagens').remove(lote.map(f=>f.nome));
        if(error)throw new Error('Não foi possível remover as fotos: '+error.message+'. A conta ainda não foi excluída.');
    }
}

let suiriInstalacao=null;
window.addEventListener('beforeinstallprompt',e=>{
    e.preventDefault();suiriInstalacao=e;
    if(sessionStorage.getItem('suiri_instalar_depois')!=='sim')suiriEl('pwa-install-card')?.classList.remove('oculto');
});
window.addEventListener('appinstalled',()=>{suiriInstalacao=null;suiriEl('pwa-install-card')?.classList.add('oculto');});
suiriEl('btn-pwa-cancelar')?.addEventListener('click',()=>{sessionStorage.setItem('suiri_instalar_depois','sim');suiriEl('pwa-install-card').classList.add('oculto');});
suiriEl('btn-pwa-instalar')?.addEventListener('click',e=>suiriExecutar(e.currentTarget,async()=>{
    if(!suiriInstalacao)return;await suiriInstalacao.prompt();await suiriInstalacao.userChoice;suiriInstalacao=null;suiriEl('pwa-install-card').classList.add('oculto');
}));
