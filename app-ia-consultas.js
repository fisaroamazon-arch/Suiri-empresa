/* Catálogo local. Apenas operações conhecidas, nunca SQL ou instruções vindas do modelo. */
((root)=>{
'use strict';
const norm=x=>String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[?!]+$/,'').trim();
const months='janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');
const iso=d=>d.toISOString().slice(0,10);
const move=(s,n)=>iso(new Date(Date.parse(s+'T12:00:00Z')+86400000*n));
const month=(year,i)=>[iso(new Date(Date.UTC(year,i,1))),iso(new Date(Date.UTC(year,i+1,0)))];
const display=d=>d.split('-').reverse().join('/');
const label=r=>r[0]===r[1]?display(r[0]):display(r[0])+' a '+display(r[1]);
const today=()=>root.dataLocal?.()||new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
function periods(n,now){
 const y=+now.slice(0,4),m=+now.slice(5,7)-1;
 const bad=()=>{throw Error('Informe o período com mês e ano ou duas datas no formato DD/MM/AAAA.');};
 if(/\b\d{1,2}\/\d{4}\b/.test(n)&&!/\b\d{1,2}\/\d{1,2}\/\d{4}\b/.test(n))bad();
 const named=[...n.matchAll(new RegExp('\\b('+months.join('|')+')(?: (?:de )?(20\\d{2}))?\\b','g'))];
 const dates=[...n.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/g)];
 const result=[];
 if(dates.length){
   if(named.length||dates.length>2||/\b(hoje|ontem|semana|mes|ano)\b/.test(n))bad();
   const ds=dates.map(([,d,mm,ano])=>{
     const yr=ano||(+mm>m+1?y-1:y);
     let s=[yr,mm.padStart(2,'0'),d.padStart(2,'0')].join('-');
     if(!Number.isFinite(Date.parse(s))||move(s,0)!==s)bad();
     return s;
   });
   if(ds[0]>ds.at(-1)||Date.parse(ds.at(-1))-Date.parse(ds[0])>366*86400000)bad();
   return [[ds[0],ds.at(-1)]];
 }
 if(named.length){
   if(named.length>2||/\b(hoje|ontem|semana|trimestre|quinzena|dia \d+|\d{1,2} de |desde|ate )/.test(n)||/\b\d{1,2} (?:de )?(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)/.test(n))bad();
   if(named.length===2&&!/compar|versus|\bvs\b|diferenca/.test(n))bad();
   const common=named.length===2&&months.indexOf(named[0][1])<months.indexOf(named[1][1])?named[1][2]:null;
   for(const [,nome,ano] of named){
     const i=months.indexOf(nome);
     result.push(month(ano?+ano:common?+common:(i>m?y-1:y),i));
   }
 }else if(/\b(hoje|ontem|anteontem|amanha)\b/.test(n)){
   if((n.match(/\b(hoje|ontem|anteontem|amanha)\b/g)||[]).length!==1)bad();
   const d=move(now,/anteontem/.test(n)?-2:/ontem/.test(n)?-1:/amanha/.test(n)?1:0);
   result.push([d,d]);
 }else if(/\bsemana\b/.test(n)){
   if(/proxima|seguinte/.test(n))bad();
   const last=/passada|anterior|ultima/.test(n),start=move(now,-((new Date(now+'T12:00Z').getUTCDay()+6)%7)-(last?7:0));
   result.push([start,last?move(start,6):now]);
 }else if(/\bmes\b/.test(n)){
   if(/proximo|seguinte/.test(n))bad();
   result.push(/passado|anterior|ultimo/.test(n)?month(y,m-1):[month(y,m)[0],now]);
 }else if(/\bultimos (\d{1,3}) dias\b/.test(n)){
   const count=+n.match(/ultimos (\d+) dias/)[1];if(!count||count>366)bad();
   result.push([move(now,1-count),now]);
 }else if(/\b(ano|dia|periodo|meses|dias|semanas|trimestre|quinzena|segunda|terca|quarta|quinta|sexta|sabado|domingo|passad[oa]|desde|anterior|20\d\d)\b|\d[-/]\d/.test(n))bad();
 if(/compar|versus|\bvs\b|diferenca/.test(n)&&result.length!==2)throw Error('Quais dois meses quer comparar? Exemplo: compare o consumo de novembro e dezembro.');
 return result;
}
const map={
 consumo:['Consumo','cash','consumo'],vales:['Vales','cash','financeiro'],acerto:['Acerto estimado','cash','financeiro'],
 caixa:['Fechamento de caixa','cash','fechamento_caixa'],horas:['Horas trabalhadas','point','frequencia'],
 missoes:['Missões concluídas','tasks','produtividade'],contas:['Contas por vencimento','bills','contas'],
 vendas:['Vendas','cash','vendas']
};
function route(text,last,now=today()){
 let n=norm(text);
 const group=/\bpor (?:item|produto)|\bitem mais consumido/.test(n)?'item':/\bpor dia|dia a dia/.test(n)?'dia':'';
 if(group&&/consumo|consumido|gastos?|^e /.test(n)){
    n=n.replace(/(?:qual (?:foi )?o )?item mais consumido/,'consumo').replace(/(?:por (?:item|produto|dia)|dia a dia)/g,'').replace(/\s+/g,' ').trim();
    if(n==='e')n='e agora';
 }

 if(/^(?:suiri[, ]+)?(?:crie|criar|adicione|delegue|cadastre|prepare|leia|interprete|digitalize|escaneie|transcreva)\b/.test(n)&&!/relatorio|pdf/.test(n))return null;
 if(/^(?:como (?:funciona|faco|usar|uso|criar|registrar)|onde (?:fica|posso)|o que significa|explique)\b/.test(n)&&!/quem|quanto|meu |minha |\d/.test(n))return guides.some(([re])=>re.test(n))?{type:'manual',msg:guide(n)}:null;
 const follow=last?.type==='report'&&/^(e |tambem |agora |compare |em |gere |gerar |pdf|export)/.test(n);
 const pdf=/\b(pdf|relatorio)\b/.test(n);
 let kind=/\b(acerto|salario|salarios)\b|(?:quanto|valor).*(?:devo pagar|a receber|tem para receber|tenho para receber)/.test(n)?'acerto':
 /\bvales?\b/.test(n)?'vales':
 /\b(consum\w*|gastou|gastaram|gastei|gastos?|gastado|gastando|descontos?)\b/.test(n)?'consumo':
 /\b(caixa|fechamentos?)\b/.test(n)?'caixa':
 /\b(vendas?|vendemos|vendido)\b/.test(n)?'vendas':
 /\b(horas?|jornada)\b/.test(n)&&/trabalh|jornada|ponto/.test(n)&&!/que horas/.test(n)?'horas':
 /\b(miss(?:ao|oes)|tarefas?)\b/.test(n)&&/conclu|finaliz|termin|desempenho|produtividade|mais|relatorio|pdf/.test(n)&&!/(penden|nao concl|nao termin)/.test(n)?'missoes':
 /\b(contas?|boletos?)\b/.test(n)?'contas':'';
 if(!kind&&follow)kind=last.kind;
 const business=kind||/\b(?:fez|realizou|executou|concluiu|terminou|finalizou)\b|funcionario|colaborador|ponto|empresa|trabalhou|equipe|tarefas?|miss(?:ao|oes)|pedidos|compras|faturamento|desempenho|clientes|lucro/.test(n);
 if(!business&&!pdf)return null;
 if(/\b(foto|imagem|digitalize|escaneie|fotografe)\b/.test(n))return null;
 let ranges;
 try{ranges=periods(n,now);}catch(e){return {type:'clarify',msg:e.message};}
 if(ranges.length===1&&(/^(?:quem|quando|o que|que dia|em que dia)\b.*\b(?:fez|concluiu|terminou|realizou|executou|finalizou)\b/.test(n))&&!/\b(hoje|ontem)\b/.test(n)){
   const clean=n.replace(new RegExp(' (?:em |no mes de |no |na |neste |nesta |de )?(?:'+months.join('|')+'|este mes|mes passado|mes anterior|semana passada|semana anterior|semana|mes|anteontem|(?:\\d{1,2}/){1,2}\\d{1,4})(?: (?:de )?20\\d{2})?$'),'');
   const match=clean.match(/^(?:quando|em que dia|que dia|o que) (?:a |o )?(.+?) (?:fez|concluiu|terminou|realizou|executou|finalizou)(?: (?:a |o )?(.+))?$/);
   const byTask=clean.match(/^quem (?:fez|concluiu|terminou|realizou|executou|finalizou) (?:a |o )?(.+)$/);
   if(clean!==n&&(match||byTask)&&!pdf&&!/mais|menos/.test(n))return {type:'history',range:ranges[0],person:match?.[1]||'',task:match?.[2]||byTask?.[1]||''};
   if(!/mais|menos/.test(n))return {type:'clarify',msg:'Peça uma tarefa e um mês, como “Quem fez a limpeza em dezembro?”'};
 }
 if(!kind){
   if(ranges.length&&!/\b(hoje|ontem|amanha)\b/.test(n))return {type:'clarify',msg:'Para esse período, peça horas trabalhadas, missões concluídas ou um relatório específico.'};
   if(pdf||/faturamento/.test(n))return {type:'clarify',msg:'Escolha o relatório: consumo, acerto, caixa, vendas, horas ou missões concluídas.'};
   return null;
 }
 if(!pdf&&!follow&&['caixa','contas','missoes'].includes(kind)&&(!ranges.length||/\b(hoje|ontem|amanha)\b/.test(n))&&!months.some(m=>n.includes(m)))return null;
 const clarify=msg=>({type:'clarify',msg});
 if(kind==='caixa'&&/saldo|lucro|pix|cartao|sangria|troco|dinheiro|debito|credito/.test(n))return clarify('Consigo somar as entradas declaradas. Para uma forma de pagamento, abra Fechamento de caixa.');
 if(kind==='contas'&&/pagas|pagos|paguei|vencidas|atrasad|pendentes/.test(n))return clarify('Para filtrar por situação, use Contas. Para o total por vencimento, informe o mês.');
 if(group&&kind!=='consumo')return clarify('Escolha consumo para agrupar por item ou dia.');
 if(/\b(setor|cozinha|copa|salao|turno da|manha|tarde|noite|produto|produtos)\b/.test(n))return clarify('Esse filtro precisa ser escolhido na tela de Relatórios.');
 if(/\b(vales?)\b/.test(n)&&/consumo|gastou/.test(n)&&kind!=='acerto')return clarify('Para reunir vales e consumo, peça o acerto de uma pessoa.');
 if(follow&&!ranges.length)ranges=last.ranges;
 if(!ranges.length)ranges=[kind==='caixa'?[now,now]:[month(+now.slice(0,4),+now.slice(5,7)-1)[0],now]];
 const team=/cada|equipe|todos|funcionarios|colaboradores|por pessoa|quem|ranking|empresa inteira/.test(n);
 const own=/\b(meu|minha|meus|minhas|eu|gastei|consumi|trabalhei|tenho para receber|devo de vale)\b/.test(n);
 let person='';
 const names=n.match(/quanto (?:de )?vales? (?:o |a )?(.+?) (?:deve|pegou)\b/)||
 n.match(/quanto (?:o |a )?(.+?) (?:deve|pegou|recebeu) (?:de |em )?vales?\b/)||
 n.match(/(?:quantas|quais) (?:missoes|tarefas) (?:o |a )?(.+?) (?:terminou|concluiu|finalizou)\b/)||
 n.match(/(?:consumo|gastos?|vales?|acerto|salario|horas trabalhadas|missoes concluidas) (?:do|da|de|para) (?:o |a )?(.+?)(?= (?:em|no mes|na semana|hoje|ontem|neste|nesta|esse|este|entre|de \d|no dia|mes passado|semana passada|em pdf)\b|$)/)||
 n.match(/(?:quanto |quantas horas |quantas missoes )(?:o |a )?(.+?) (?:gastou|consumiu|trabalhou|concluiu|tem para receber)\b/)||
 n.match(/^e (?:o |a |do |da )(.+?)\??$/);
 if(names&&!team&&!own){
   const val=names[1].trim();
   if(!months.some(m=>val===m||val.startsWith(m+' '))&&!/^(?:hoje|ontem|agora|este mes|mes passado|semana passada|\d|pdf)/.test(val))person=val;
 }
 if(!person&&!team&&!own&&['consumo','vales','horas','missoes'].includes(kind)){
   const residue=n.replace(/\b(?:[0-9]+|a|as|o|os|quantos?|quantas?|quais|qual|foi|foram|de|do|da|das|dos|para|por|favor|me|mostre|diga|quero|ver|saber|total|valor|em|na|no|nos|nas|durante|entre|e|compare|comparar|comparacao|gere|gerar|relatorio|pdf|celular|computador|detalhado|analitico|resumido|consumo|gastos?|vales?|horas?|trabalhadas?|jornada|missoes|tarefas?|concluidas|finalizadas|aberto|este|neste|esse|nesse|nesta|nessa|essa|esta|agora|hoje|ontem|anteontem|passad[ao]|atual|ultim[ao]s?|anterior|mes|semana|dias?|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/g,'').replace(/[\s/.,-]/g,'');
   if(residue)return clarify('Informe o nome, por exemplo “consumo da Ana em dezembro”, ou peça o total da equipe.');
 }
 if(follow&&!own&&!team&&!person)person=last.person;
 if(own)person='@self';
 if(person&&['caixa','contas','vendas'].includes(kind))return clarify('O filtro individual não está disponível para esta consulta.');
 if(kind==='acerto'&&ranges.some(([a,b])=>a.slice(0,7)!==b.slice(0,7)||!a.endsWith('-01')||b!==now&&!move(b,1).endsWith('-01')))return clarify('Escolha um mês para o acerto. O salário mensal não pode ser estimado por dia ou por semana.');
 if(kind==='acerto'&&!person)return clarify('De quem é o acerto? Exemplo: acerto de Maria em dezembro.');
 if(!person&&!team&&!own&&/\b(funcionario|colaborador|gastou|consumiu|trabalhou|concluiu|para o|para a)\b/.test(n))return clarify('Qual é o nome completo? Para consultar a equipe toda, diga “por pessoa”.');
 return {type:'report',kind,ranges,person,pdf,group:group||(follow&&kind===last.kind?last.group:''),layout:/computador|impressao|a4/.test(n)?'computador':'celular',mode:/analitico|detalhado/.test(n)?'analitico':'resumido'};
}
const guides=[
 [/ponto|jornada|turno/,'Livro ponto: entrada, pausas, retorno e saída. Horas dos turnos encerrados descontam descansos. Não altere horários.'],
 [/missao|tarefas?|prioridade|ranking|\bxp\b/,'Missões: título, responsável, setor, prioridade e subtarefas. Urgente, moderada e leve. Subtarefas obrigatórias precisam ser cumpridas. Peça “Crie uma tarefa” e confira o rascunho antes de salvar.'],
 [/financeiro|acerto|salario|consumo|vale|desconto/,'Acerto: base cadastrada ou diárias registradas, menos vales em aberto e consumo com desconto. Vales quitados não são descontados novamente. Peça “Acerto de Ana em dezembro” para conferir a estimativa.'],
 [/caixa|venda|pedido|compra|conta/,'Entradas declaradas no caixa, vendas, recebimentos, pedidos e contas são registros diferentes. Indique o período e a situação, por exemplo “Contas vencidas”.'],
 [/relatorio|pdf/,'Relatórios: selecione módulo, período, colaborador, formato resumido ou analítico, celular ou computador.'],
 [/documento|cupom|boleto|nota fiscal/,'Vision lê textos e valores visíveis. Confira fornecedor, total e vencimento antes de preencher qualquer campo.'],
 [/equipe|cadastro|empresa|setor|perfil/,'Equipe reúne pessoas, vínculos e permissões. Minha Empresa controla o cadastro. Nenhuma solicitação de acesso equivale a uma autorização.']
];
const guide=text=>guides.find(([r])=>r.test(norm(text)))?.[1]||'Ajude a organizar e revisar o texto. Não alegue ter consultado registros.';
const lib={route,periods,label,map,guide,today,norm};
if(typeof module!=='undefined'&&module.exports)module.exports=lib;else root.suiriIaConsultas=lib;
})(globalThis);
