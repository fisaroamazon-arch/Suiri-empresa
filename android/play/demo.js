// Origin dedicated to the on-device demonstration. No Supabase client or credentials.
(() => {
  'use strict';
  const storage = () => {
    const data = new Map();
    return {get length(){return data.size}, key:i=>Array.from(data.keys())[i]??null,
      clear:()=>data.clear(), getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,String(v)), removeItem:k=>data.delete(k)};
  };
  // Esta Activity usa uma origem exclusiva. As sessões reais pertencem a outra origem.
  for(const name of ['localStorage','sessionStorage']) {
    try { window[name].getItem('suiri'); } catch { Object.defineProperty(window,name,{value:storage()}); }
  }
  Object.defineProperty(navigator,'onLine',{value:true});
  let user,db;
  const ready = (async()=>{
    const [{PGlite},loadDataDir,people] = await Promise.all([import('./pg/index.js'),
        fetch('/cafe.tgz').then(r=>r.blob()), fetch('/pessoas.json').then(r=>r.json())]);
    user=people[location.search==='?equipe'?1:0];
    const dataDir='idb://suiri-cafe-v1';
    try {
      const existe=localStorage.getItem('cafe-iniciado')==='1';
      if(existe){
        db=await PGlite.create({dataDir});
      }else{
        try { db=await PGlite.create({dataDir,loadDataDir}); }
        catch(e){
          if(!String(e.message).includes('Database already exists')) throw e;
          db=await PGlite.create({dataDir});
        }
      }
      const equipe=(await db.query('select id from public.perfis where id=any($1)',[people.slice(0,2).map(p=>p.id)])).rows;
      if(equipe.length!==2) throw Error('Perfis indisponíveis');
      localStorage.setItem('cafe-iniciado','1');
    } catch(e){
      if(db) await db.close().catch(()=>{});
      db=await PGlite.create({loadDataDir});
      const aviso=document.createElement('p');
      aviso.textContent='Armazenamento local indisponível. Esta sessão é temporária.';
      aviso.setAttribute('role','alert');
      document.getElementById('tela-app').prepend(aviso);
    }
    await db.exec("set timezone to 'America/Sao_Paulo'");
  })();
  // Uma transação por operação. O perfil autenticado vale apenas nesta transação.
  async function como(banco,id,sql,params=[]){
    return banco.transaction(tx=>executarComo(tx,id,sql,params));
  }
  async function executarComo(tx,id,sql,params){
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);
    await tx.exec('set local role authenticated');
    return tx.query(sql,params);
  }
  // ADAPTER
  const unavailable=async()=>({data:null,error:{message:'Recurso externo indisponível na demonstração.'}});
  let queue=Promise.resolve();
  // O PostgreSQL da demonstração roda na mesma thread da interface.
  // Ceder entre consultas mantém a ordem e não interrompe transações.
  let inicioLote=performance.now();
  async function liberarTela(){
    if(performance.now()-inicioLote<12)return;
    if(window.scheduler?.yield)await window.scheduler.yield();
    else await new Promise(resolve=>setTimeout(resolve,0));
    inicioLote=performance.now();
  }
  const qaFetch=(path,req)=>{
    const run=async()=>{
      try {
        await ready;
        await liberarTela();
        if(path==='adicionar'){
          const gestor=(await db.query('select empresa_id from public.perfis where id=$1 and is_admin',[user.id])).rows[0];
          if(!gestor) throw Error('Apenas a gestão pode criar perfis.');
          const empresa=(await db.query('select cnpj from public.empresas where id=$1',[gestor.empresa_id])).rows[0];
          const n=(await db.query('select count(*) n from public.perfis')).rows[0].n;
          if(n>=16) throw Error('A demonstração já tem 16 pessoas.');
          const id=crypto.randomUUID();
          await db.transaction(async tx=>{
            await tx.query('insert into auth.users(id,email) values($1,$2)',[id,id+'@example.invalid']);
            await executarComo(tx,id,'select suiri_vincular_empresa($1,$2,$3)',[empresa.cnpj,req.nome,'{}']);
          });
          await db.close();
          return {data:true};
        }
        if(path==='query'){
          const resposta=await query({...req,user:user.id});
          if(req.table==='livro_ponto' && req.method!=='select')await db.syncToFs();
          return resposta;
        }
        if(path!=='rpc')return unavailable();
        const entries=Object.entries(req.params||{});
        const args=entries.map(([key],i)=>escId(key)+'=> $'+(i+1)).join(',');
        const values=entries.map(([,v])=>v && typeof v==='object'?JSON.stringify(v):v);
        const many=['suiri_modulos_v1','suiri_modulos_v2','suiri_avisos_operacionais_v1'].includes(req.name);
        const call='public.'+escId(req.name)+'('+args+')';
        const response=await como(db,user.id,many?'select * from '+call:'select '+call+' as result',values);
        return {data:many?response.rows:response.rows[0].result,error:null};
      }catch(e){return {data:null,error:{code:e.code,message:e.message}}}
    };
    return queue=queue.then(run,run);
  };
  document.addEventListener('DOMContentLoaded',()=>{
    if(location.search==='?equipe')return;
    const area=document.getElementById('suiri-equipe-cartao');
    const adicionar=document.createElement('button');
    adicionar.type='button';adicionar.id='demo-adicionar';adicionar.className='btn-secundario';
    adicionar.textContent='Adicionar funcionário fictício';
    const msg=document.createElement('p');msg.setAttribute('role','status');
    adicionar.onclick=async()=>{
      const nome=window.prompt('Nome fictício para a equipe','')?.trim();
      if(!nome)return;
      if(nome.length>40||!/^[\p{L}\p{M} .'-]+$/u.test(nome)||window.suiriFiltroMural?.ofensivo(nome)){
        msg.textContent='Use um nome fictício adequado, com até 40 letras.';return;
      }
      adicionar.disabled=true;
      const r=await qaFetch('adicionar',{nome});
      if(r.error){msg.textContent=r.error.message;adicionar.disabled=false;return;}
      location.reload();
    };
    area?.append(adicionar,msg);
  });
  window.supabase={createClient:()=>({
    from:table=>new Query(table),rpc:(name,params)=>qaFetch('rpc',{name,params}),
    auth:{async getSession(){await ready;return {data:{session:{user}}}},onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
      signInWithPassword:unavailable,signUp:unavailable,resetPasswordForEmail:unavailable,updateUser:unavailable,
      signOut:async()=>{location.href='/sair';return {}}},
    storage:{from:()=>({remove:unavailable,upload:unavailable,createSignedUrl:unavailable})}
  })};
})();
