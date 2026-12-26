import fs from 'node:fs';
import {criarBanco,como} from '../../validacao/test-db.mjs';
import {documentosTeste} from '../../validacao/dados-ficticios.mjs';
// Only the in-memory test fixture is available to this build step.
const db=await criarBanco();
const out=process.argv[2];
try {
  await db.exec("create role service_role; create schema cron; create function cron.schedule(text,text,text) returns integer language sql as 'select 1';");
  const migrar=async n=>{
    const f=fs.readdirSync('banco').find(s=>s.startsWith(String(n).padStart(2,'0')+'_'));
    await db.exec(fs.readFileSync('banco/'+f,'utf8').replace('create extension if not exists pg_cron;', ''));
  };
  for (const n of [6,7,2,15,9,10,11,12,13,14,16,17,18,19,20,25,26,27,3,4,21,22,23,28,30,32,33,34,36,37]) await migrar(n);
  for(const name of ['20261219154809_execucao_missoes_por_participante','20261219212000_participacao_missoes_central'])
    await db.exec(fs.readFileSync('supabase/migrations/'+name+'.sql','utf8'));
  const ids=[];
  for (const name of ['Marina Lima','Caio Reis','Ana Rosa']) {
    const id='00000000-0000-4000-8000-00000000000'+(ids.length+1);
    ids.push(id);
    await db.query('insert into auth.users(id,email) values($1,$2)',[id,'demo'+ids.length+'@example.invalid']);
    await como(db,id,'select suiri_vincular_empresa($1,$2,$3)',[documentosTeste.principal,name,JSON.stringify({nome_fantasia:'Café Lagoa • Demonstração'})]);
  }
  const [admin,staff]=ids;
  await como(db,admin,`insert into tarefas(titulo,criado_por,prioridade,categoria,subitens,aguardando_aprovacao)
    values ('Preparar o salão',$1,'1','abertura','[{"id":"a","texto":"Conferir as mesas","concluido":false},{"id":"b","texto":"Organizar os cardápios","concluido":false}]',false),
    ('Repor bebidas',$1,'2','bonus','[]',false),('Guardar os utensílios',$1,'3','fechamento','[]',false)`,[admin]);
  await como(db,admin,"insert into avisos(titulo,mensagem,criado_por) values('Boas-vindas ao Café Lagoa','Registre sua entrada no Ponto e escolha uma missão. Todos os dados desta equipe são fictícios.',$1)",[admin]);
  await como(db,admin,"insert into vales(perfil_id,criado_por,valor,data_vale,observacao) values($1,$2,25,current_date,'Transporte')",[staff,admin]);
  await db.exec(fs.readFileSync('supabase/migrations/20261225220000_convivencia.sql','utf8'));
  await como(db,admin,"insert into contas_pagar(fornecedor_descricao,valor,data_vencimento,status,criado_por) values('Café em grãos • Exemplo',85,current_date+3,'pendente',$1)",[admin]);
  const archive=await db.dumpDataDir('gzip');
  fs.writeFileSync(out+'/cafe.tgz',new Uint8Array(await archive.arrayBuffer()));
  fs.writeFileSync(out+'/pessoas.json',JSON.stringify(ids.map((id,i)=>({id,email:'demo'+(i+1)+'@example.invalid',user_metadata:{}}))));
} finally {await db.close()}
