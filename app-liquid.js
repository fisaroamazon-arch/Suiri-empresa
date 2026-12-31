/* Suíri Inteligente local — Empresa. Consultas com escopo explícito; modelo não tem ferramentas nem acesso ao banco. */
(function(root){
'use strict';
const normal=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const catalog={
 essential:{name:'Essencial',detail:'350M · comandos curtos e reserva econômica. Recomendado para aparelhos de entrada.'},
 plus:{name:'Plus',detail:'1.2B · textos e extração mais elaborados; português deve ser validado.'},
 advanced:{name:'Avançado',detail:'1.7B · conversação e instruções complexas; maior consumo.'},
 vision:{name:'Vision',detail:'2B · complemento visual: cupons, contas, anotações, documentos. Não substitui o modelo textual.'}
};
function parse(q){const n=normal(q), raw=String(q||'').trim();
 const create=raw.match(/^(?:por favor[, ]+)?(?:crie|criar|adicione|delegue|prepare)\s+(?:(?:uma?|a)\s+)?(?:tarefa|miss[aã]o)\s*[:\-]?\s*(.+)$/iu);
 if(create)return {type:'draft',title:create[1].trim().slice(0,160)};
 const history=raw.match(/^(?:quando|em que dia)\s+(.+?)\s+(?:fez|realizou|concluiu|executou)\s+(.+?)[?]?$/iu);
 if(history)return {type:'history',person:history[1].trim(),task:history[2].trim()};
 if(/(?:quem|quais|quantos).*(?:nao (?:termin|conclu)|penden|faltam).*|(?:tarefas|missoes).*(?:penden|abertas|andamento|concluidas)|^(tarefas|missoes)( hoje)?$/.test(n)&&/(taref|miss)/.test(n))return {type:'tasks',filter:/concluidas|terminadas/.test(n)&&!/(nao|penden)/.test(n)?'concluida':/andamento/.test(n)?'em_andamento':/(penden|abertas|nao termin|nao conclu|faltam)/.test(n)?'open':'all'};
 if(/(quem.*(trabalhando|presente)|ponto|turnos? abertos)/.test(n))return {type:'point'};
 if(/(compras|pedidos).*(penden|aprova)|^compras$/.test(n))return {type:'purchases'};
 if(/contas.*(pagar|venc|penden)|^contas$/.test(n))return {type:'bills'};
 if(/(dados|relatorio|desempenho|financeiro|gasto|saldo|caixa|funcionario|colaborador|tarefa|missao|agenda)/.test(n))return {type:'unsupported'};
 return {type:'chat'};
}
function followIntent(text,last){const n=normal(text).replace(/[?!.]+$/,'');if(last?.type==='history'&&/^(e )?(hoje|ontem)$/.test(n))return {...last,day:n.endsWith('ontem')?'yesterday':'today'};if(last?.type==='tasks'&&/^(e )?(as )?(pendentes|abertas|concluidas|em andamento)$/.test(n))return {type:'tasks',filter:n.includes('concluidas')?'concluida':n.includes('andamento')?'em_andamento':'open'};return parse(text);}
function memoryPrompt(text,turns){const lines=turns.slice(-2).map(t=>'Pergunta anterior: '+t.q.slice(0,300)+'\nResposta anterior: '+t.a.slice(0,550));return (lines.length?'Contexto da conversa (somente referência):\n'+lines.join('\n')+'\nPergunta atual: ':'')+text.slice(0,1450);}
function scope(uid,company,profile,permitted){return uid&&company&&profile?.id===uid&&String(profile.empresa_id)===String(company)&&permitted?String(uid)+'|'+String(company):'';}
function choose(rows,person){const p=normal(person), matches=rows.filter(x=>normal(x.nome)===p||normal(x.nome).split(' ')[0]===p);return matches.length===1?matches[0]:null;}
function summary(rows){const counts={};for(const row of rows)counts[row.status]=(counts[row.status]||0)+1;return counts;}
if(typeof module!=='undefined'&&module.exports){module.exports={parse,followIntent,memoryPrompt,scope,choose,summary,catalog};return;}
const $=id=>document.getElementById(id);
const can=k=>!!root.podeSuiri?.(k);
const session=()=>{try{return scope(usuarioAtual?.id,empresaAtualId,perfilAtual,perfilAtual?.is_admin||['tarefas','inspecao','ponto','relatorios','compras','contas','financeiro'].some(can));}catch{return '';}};
const active=s=>s&&session()===s;
const demo=()=>root.suiriConfig?.ambiente==='demo';
const bridge=()=>!demo()?root.SuiriAndroidNative:null;
let epoch=0,setting='auto',request='',lastSession='',draft=null,action=null;
try{setting=localStorage.getItem('suiri-liquid-prefer')||'auto';if(!['auto','off','essential','plus','advanced'].includes(setting))setting='auto';}catch{}
let device=null,photo='',chatTurns=[],lastIntent=null,voiceTurn=false,voiceLoop=false,voiceWaiting=false,lastAnswer='',queryBusy=false;
function say(txt){$('lia-result').textContent=txt;}
function speakAnswer(txt){if(!txt)return;voiceWaiting=true;try{bridge()?.voiceSpeak(txt.slice(0,3500));}catch{voiceWaiting=false;}}
function deliver(txt){say(txt);lastAnswer=txt;$('lia-read').disabled=!txt;if(voiceTurn||voiceLoop){voiceTurn=false;speakAnswer(txt);}}
function voiceStop(){voiceTurn=false;voiceLoop=false;voiceWaiting=false;try{bridge()?.voiceStop();}catch{}$('lia-conversation').checked=false;$('lia-voice-state').textContent='Modo de voz parado.';}
function listen(){if(!session()||!bridge()?.voiceListen||queryBusy||request)return;const d=JSON.parse(bridge().voiceStatus());if(d.phase==='listening'){bridge().voiceFinish();return;}if(d.phase!=='idle')return;voiceTurn=true;bridge().voiceListen($('lia-online').checked);$('lia-voice-state').textContent='Iniciando microfone…';}
function voiceRefresh(){const b=bridge();if(!b?.voiceStatus){$('lia-mic').disabled=true;$('lia-read').disabled=true;$('lia-voice-state').textContent='Voz disponível no aplicativo Android.';return;}try{const d=JSON.parse(b.voiceStatus());$('lia-mic').textContent=d.phase==='listening'?'Concluir fala':'Falar';$('lia-mic').disabled=!!request||queryBusy||!['idle','listening'].includes(d.phase);if(d.phase==='listening')$('lia-voice-state').textContent='Ouvindo…';else if(d.phase==='speaking')$('lia-voice-state').textContent='Suíri falando…';else if(d.phase==='recognizing')$('lia-voice-state').textContent='Reconhecendo voz…';for(let i=0;i<12;i++){const raw=b.voiceTake();if(!raw)break;const e=JSON.parse(raw);if(e.type==='ready')$('lia-voice-state').textContent=e.value==='offline'?'Ouvindo no aparelho…':'Ouvindo com serviço online autorizado…';if(e.type==='transcript'){if(!session()||!$('lia-dialog').open)continue;$('lia-input').value=e.value;voiceTurn=true;run();}if(e.type==='spoken'){voiceWaiting=false;$('lia-voice-state').textContent='Resposta lida.';if(voiceLoop&&!request&&!queryBusy)listen();}if(e.type==='error'){voiceWaiting=false;voiceTurn=false;voiceLoop=false;$('lia-conversation').checked=false;$('lia-voice-state').textContent=e.value;}}}catch{$('lia-voice-state').textContent='Não foi possível acessar o serviço de voz.';}}
function clear(){++epoch;request='';draft=null;action=null;photo='';chatTurns=[];lastIntent=null;lastAnswer='';queryBusy=false;voiceStop();$('lia-online').checked=false;$('lia-read').disabled=true;$('lia-image').value='';$('lia-input').value='';$('lia-result').textContent='';$('lia-review').hidden=true;try{bridge()?.liquidClear();}catch{}}
function close(){clear();if($('lia-dialog').open)$('lia-dialog').close();}
function open(){if(!session())return;clear();$('lia-preference').value=setting;$('lia-dialog').showModal();refresh();}
function getRows(r){if(r.error||!Array.isArray(r.data))throw Error('Consulta não disponível. Confira a conexão e as permissões.');return r.data;}
async function query(q,s){
 const uid=usuarioAtual.id,company=empresaAtualId;
 if(demo())return 'A demonstração usa dados fictícios. Para consultas reais entre na sua empresa.';
 const auth=await cliente.auth.getUser();if(auth.error||auth.data?.user?.id!==uid||!active(s))throw Error('Sessão não confirmada.');
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 if(q.type==='history'){
 if(!can('tarefas')&&!can('relatorios')&&!can('inspecao'))throw Error('Sem permissão para consultar o histórico da equipe.');
 const dir=getRows(await cliente.rpc('suiri_equipe_basica'));if(!active(s))throw Error('Sessão alterada.');
 const who=choose(dir,q.person);if(!who)return 'Não encontrei um funcionário inequívoco. Informe o nome completo exatamente como está no cadastro.';
 const term=q.task.replace(/[%_\\]/g,'').slice(0,120);if(!term)return 'Informe o nome da tarefa.';
 const rows=getRows(await cliente.from('suiri_historico_tarefas').select('concluida_em,registro').eq('empresa_id',company).eq('registro->>assumido_por',who.id).ilike('registro->>titulo','%'+term+'%').order('concluida_em',{ascending:false}).limit(20));
 const cur=getRows(await cliente.from('tarefas').select('titulo,hora_fim,status,assumido_por').eq('empresa_id',company).eq('assumido_por',who.id).eq('status','concluida').ilike('titulo','%'+term+'%').limit(20));
 const list=[...rows.map(x=>({title:x.registro?.titulo,date:x.concluida_em})),...cur.map(x=>({title:x.titulo,date:x.hora_fim}))].filter(x=>x.title&&Number.isFinite(Date.parse(x.date)));
 const dateFilter=q.day==='yesterday'?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()-86400000)):q.day==='today'?today:null;
 const filtered=dateFilter?list.filter(x=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(x.date))===dateFilter):list;
 const uniq=[...new Map(filtered.map(x=>[x.title+'|'+x.date,x])).values()].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,10);
 return who.nome+' — registros encontrados (até 10 mais recentes):\n'+(uniq.length?uniq.map(x=>x.title+' · '+new Date(x.date).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})).join('\n'):'Nenhuma conclusão encontrada com esse nome de tarefa. Isso não prova que ela não foi realizada.');
 }
 if(q.type==='tasks'){
 if(!can('tarefas')&&!can('relatorios')&&!can('inspecao'))throw Error('Sem permissão para dados da equipe.');
 const rows=getRows(await cliente.from('tarefas').select('titulo,status,setor_destinado,assumido_por,destinado_a').eq('empresa_id',company).limit(201));if(rows.length>200)return 'Mais de 200 tarefas. Use o relatório completo para evitar totais parciais.';
 const selected=rows.filter(x=>q.filter==='all'||!q.filter||q.filter==='open'?(q.filter==='open'?['pendente','em_andamento'].includes(x.status):true):x.status===q.filter);
 const directory=getRows(await cliente.rpc('suiri_equipe_basica'));const names=new Map(directory.map(x=>[x.id,x.nome]));if(!active(s))throw Error('Sessão alterada.');
 return 'Missões no estado atual: '+selected.length+'\n'+(Object.entries(summary(selected)).map(([k,v])=>k.replaceAll('_',' ')+': '+v).join('\n')||'Nenhuma encontrada.')+'\n'+selected.slice(0,12).map(x=>x.titulo+' · '+(names.get(x.assumido_por||x.destinado_a)||x.setor_destinado||'sem responsável indicado')).join('\n');
 }
 if(q.type==='point'){
 if(!can('ponto')&&!can('inspecao'))throw Error('Sem permissão para consultar o ponto da equipe.');
 const rows=getRows(await cliente.from('livro_ponto').select('perfil_id,horario_entrada,horario_saida,status_turno').eq('empresa_id',company).eq('data_registro',today).limit(201));if(rows.length>200)return 'Há mais de 200 registros; consulte o Livro Ponto.';
 const dir=getRows(await cliente.rpc('suiri_equipe_basica'));const names=new Map(dir.map(x=>[x.id,x.nome]));
 const open=rows.filter(x=>x.horario_entrada&&!x.horario_saida);
 return 'Turnos sem saída registrada hoje: '+open.length+'\n'+open.slice(0,20).map(x=>(names.get(x.perfil_id)||'Colaborador')+' · '+(x.status_turno||'aberto')).join('\n')+'\nNão equivale a presença física confirmada.';
 }
 if(q.type==='purchases'||q.type==='bills'){
 const purchase=q.type==='purchases';if(!can(purchase?'compras':'contas'))throw Error('Sem permissão para este módulo.');
 const rows=getRows(await cliente.from(purchase?'pedidos_compra':'contas_pagar').select('id,status').eq('empresa_id',company).limit(201));if(rows.length>200)return 'Mais de 200 registros; consulte o módulo para obter o total exato.';
 return (purchase?'Pedidos de compra':'Contas')+' — registros por status:\n'+(Object.entries(summary(rows)).map(([k,v])=>k+': '+v).join('\n')||'Nenhum encontrado.');
 }
 return 'Esse tipo de consulta ainda não tem uma regra de dados validada. Use os relatórios existentes. O modelo de linguagem não receberá dados empresariais automaticamente.';
}
function nativeAsk(model,prompt,img='',kind='chat'){const b=bridge();if(!b)return deliver('A IA local está disponível apenas no aplicativo Android compatível.');if(!b.liquidAsk(model,prompt,img,request=crypto.randomUUID())){request='';action=null;voiceLoop=false;$('lia-conversation').checked=false;deliver(b.liquidLastError?.()||'Modelo não disponível. Confira Configurações da IA.');$('lia-settings').open=true;return;}action={kind,model,scope:session(),question:kind==='chat'?$('lia-input').value.trim():''};say('Processando no aparelho…');}
async function run(){const s=session();if(!s||request||queryBusy)return;const n=++epoch;draft=null;$('lia-review').hidden=true;const text=$('lia-input').value.trim();if(!text)return;
 const q=followIntent(text,lastIntent);if(q.type!=='chat'&&q.type!=='unsupported')lastIntent=q;if(q.type==='draft'){if(!can('tarefas'))return deliver('Sem permissão para delegar tarefas.');draft={title:q.title,s};$('lia-review').hidden=false;return deliver('Rascunho de tarefa: '+q.title+'\nNada foi criado. Abra o formulário, escolha setor, responsável e horários e confirme.');}
 if(q.type==='chat'){if(setting==='off')return deliver('IA local desativada. As consultas diretas continuam disponíveis.');return nativeAsk(setting,memoryPrompt(text,chatTurns));}
 queryBusy=true;say('Consultando registros autorizados…');try{const r=await query(q,s);if(active(s)&&n===epoch){queryBusy=false;deliver(r);}}catch(e){if(active(s)&&n===epoch){queryBusy=false;deliver(e.message||'Consulta indisponível.');}}finally{if(n===epoch)queryBusy=false;}
}
function review(){if(!draft||!active(draft.s)||!can('tarefas'))return;const title=draft.title;close();root.alternarTelas?.('operacao');const form=$('form-nova-tarefa');if(!form||!root.toggleFormDelegar)return;
 if(!form.classList.contains('oculto'))root.toggleFormDelegar();
 root.toggleFormDelegar();if(form.classList.contains('oculto')||form.dataset.tarefaId)return;
 $('input-tarefa').value=title;$('check-tarefa-recorrente').checked=false;$('box-horario-reinicio').classList.add('oculto');$('input-tarefa').focus();}
function refresh(){const b=bridge();if(!b){$('lia-dialog').querySelectorAll('[data-download],[data-remove],[data-test]').forEach(x=>x.disabled=true);$('lia-device').textContent=demo()?'Demonstração: nenhum modelo real será carregado.':'Instale o aplicativo Android para usar a IA local.';return;}
 try{device=JSON.parse(b.liquidStatus());if(!device.engine){$('lia-dialog').querySelectorAll('[data-download],[data-remove],[data-test]').forEach(x=>x.disabled=true);$('lia-device').textContent=(device.engineDetail||'Motor indisponível neste aparelho.')+' Consultas diretas permanecem disponíveis.';return;}
 const d=device;$('lia-pack').textContent=d.models?.find(m=>m.id==='essential')?.installed?'Essencial pronto para verificação.':(d.packState||'Aguardando entrega')+(d.packTotal?' · '+Math.round(d.packProgress/1000000)+' / '+Math.round(d.packTotal/1000000)+' MB':'');$('lia-retry-pack').disabled=!!d.busy||!!d.models?.find(m=>m.id==='essential')?.installed;$('lia-diagnostic').textContent=d.catalogError||d.diagnostic||d.engineDetail||'';$('lia-device').textContent=(d.paused?'IA pausada: '+d.reason:d.economic?'Modo econômico: '+d.reason:'Condições normais')+' · RAM '+(d.ram/1073741824).toFixed(1)+' GB · bateria '+(d.battery<0?'?':d.battery+'%');
 $('lia-progress').textContent=d.busy?(d.phase==='downloading'?'Baixando '+Math.round(d.progress/1000000)+' / '+Math.round(d.total/1000000)+' MB':'Processando '+(catalog[d.active]?.name||'')):'';$('lia-cancel').hidden=!d.busy;
 $('lia-send').disabled=!!d.busy||queryBusy;$('lia-vision-run').disabled=!!d.busy;
 for(const m of d.models||[]){const host=$('lia-model-'+m.id);if(!host)continue;host.querySelector('[data-status]').textContent=(m.installed?'Baixado (verificação ao usar)':'Não baixado')+' · '+m.mb+' MB'+(m.compatible?'':' · memória insuficiente agora');
 const dl=host.querySelector('[data-download]'),rm=host.querySelector('[data-remove]'),test=host.querySelector('[data-test]');dl.disabled=d.busy||m.installed||!d.wifi||d.economic||d.paused;rm.disabled=d.busy||!m.installed;test.disabled=d.busy||!m.installed||!m.compatible||d.paused;}
 if(request&&!d.busy){const value=b.liquidTake(request);if(!value)return;const out=JSON.parse(value),a=action;request='';action=null;if(!a||!active(a.scope))return;
 if(out.error){voiceLoop=false;$('lia-conversation').checked=false;$('lia-settings').open=true;return deliver(out.error);}
 if(a.kind==='test'){if(out.model!==a.model)return say('O aparelho usou outro modelo. A preferência não foi alterada.');setting=a.model;$('lia-preference').value=setting;localStorage.setItem('suiri-liquid-prefer',setting);if((setting==='plus'||setting==='advanced')&&confirm('Modelo testado. Remover o outro modelo textual maior e preservar o Essencial?'))b.liquidRemove(setting==='advanced'?'plus':'advanced');say('Modelo ativado: '+catalog[setting].name+'\nTeste: '+out.answer);return;}
 if(a.kind==='chat'){chatTurns.push({q:a.question,a:out.answer});chatTurns=chatTurns.slice(-2);}deliver((a.kind==='download'?'':(catalog[out.model]?.name||'IA local')+' · resposta a conferir\n')+out.answer);}
 }catch(e){$('lia-device').textContent='Não foi possível ler o estado da IA local.';}
}
function download(id){if(!bridge()||!session())return;if(!confirm('Baixar '+catalog[id].name+' pela rede Wi-Fi? Os arquivos ocuparão armazenamento local. Uso comercial condicionado à licença Liquid AI.'))return;request=crypto.randomUUID();action={kind:'download',model:id,scope:session()};if(!bridge().liquidFetch(id,request)){request='';action=null;say(bridge().liquidLastError?.()||'Download indisponível. Verifique Wi-Fi, energia e armazenamento.');}else say('Download iniciado.');refresh();}
function remove(id){if(!bridge()||!session()||!confirm('Excluir '+catalog[id].name+' deste aparelho?'))return;if(bridge().liquidRemove(id)){if(setting===id){setting='auto';localStorage.setItem('suiri-liquid-prefer',setting);$('lia-preference').value=setting;}say('Solicitação de remoção enviada.');}refresh();}
async function image(file){if(!file||!file.type.startsWith('image/')||file.size>25000000)throw Error('Escolha uma imagem de até 25 MB.');const u=URL.createObjectURL(file);try{const img=new Image();img.src=u;await img.decode();const ratio=Math.min(1,1280/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*ratio));c.height=Math.max(1,Math.round(img.height*ratio));c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c.toDataURL('image/jpeg',0.85).split(',')[1];}finally{URL.revokeObjectURL(u);}}
function setup(){
 if(!$('lia-dialog'))return;
 for(const [id,m] of Object.entries(catalog)){const a=document.createElement('article');a.id='lia-model-'+id;a.className='lia-model';a.innerHTML='<strong></strong><p></p><small data-status>Consultando…</small><div><button type="button" data-download>Baixar</button><button type="button" data-test>Testar e ativar</button><button type="button" data-remove>Remover</button></div>';a.querySelector('strong').textContent=m.name;a.querySelector('p').textContent=m.detail;a.querySelector('[data-download]').onclick=()=>download(id);a.querySelector('[data-remove]').onclick=()=>remove(id);a.querySelector('[data-test]').onclick=()=>nativeAsk(id,'Responda apenas: Suíri funcionando.','','test');if(id==='vision')a.querySelector('[data-test]').hidden=true;$('lia-models').append(a);}
 $('lia-launch').onclick=open;$('lia-central').onclick=open;$('lia-config').onclick=()=>{open();if($('lia-dialog').open)$('lia-settings').open=true;};$('lia-close').onclick=close;$('lia-dialog').addEventListener('close',clear);$('lia-send').onclick=run;$('lia-review').onclick=review;
 $('lia-mic').onclick=listen;$('lia-voice-stop').onclick=voiceStop;$('lia-read').onclick=()=>{if(lastAnswer){voiceStop();speakAnswer(lastAnswer);}};
 $('lia-conversation').onchange=()=>{voiceLoop=$('lia-conversation').checked;if(voiceLoop){if(!request&&!queryBusy)listen();}else voiceStop();};
 $('lia-online').onchange=()=>{if($('lia-online').checked&&!confirm('Usar serviço de reconhecimento online nesta sessão? O provedor de voz do Android poderá processar o áudio. A leitura das respostas continua local.'))$('lia-online').checked=false;};
 $('lia-retry-pack').onclick=()=>{if(!bridge()?.liquidRetryPack?.())say('Entrega Google Play indisponível. Use Baixar no Essencial.');else say('Solicitação ao Google Play enviada.');};
 document.addEventListener('visibilitychange',()=>{if(document.hidden){voiceStop();chatTurns=[];lastIntent=null;}});
 $('lia-cancel').onclick=()=>{bridge()?.liquidCancel();say('Cancelamento solicitado.');};
 $('lia-preference').onchange=()=>{setting=$('lia-preference').value;localStorage.setItem('suiri-liquid-prefer',setting);};
 $('lia-vision-run').onclick=async()=>{const s=session(),n=++epoch;try{if(!s||setting==='off')return say('IA local desativada.');const img=await image($('lia-image').files[0]);if(!active(s)||n!==epoch)return;nativeAsk('vision','Leia a imagem. Transcreva os dados visíveis, produtos, valores, datas, estabelecimento e vencimento se houver. Não invente dados. Indique campos ilegíveis. Não faça lançamentos.',img,'vision');}catch(e){if(active(s))say(e.message);}};
 document.querySelectorAll('[data-lia-example]').forEach(b=>b.onclick=()=>{$('lia-input').value=b.dataset.liaExample;run();});
 const sync=()=>{const s=session();for(const id of ['lia-launch','lia-central','lia-config'])$(id).hidden=!s;if(s!==lastSession){lastSession=s;close();}if($('lia-dialog').open){refresh();voiceRefresh();}};sync();setInterval(sync,1000);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup);else setup();
})(typeof window==='undefined'?globalThis:window);
