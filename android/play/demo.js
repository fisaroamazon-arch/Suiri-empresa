// Origin dedicated to the in-memory demonstration. No Supabase client or credentials.
(() => {
  'use strict';
  const storage = () => {
    const data = new Map();
    return {get length(){return data.size}, key:i=>Array.from(data.keys())[i]??null,
      clear:()=>data.clear(), getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,String(v)), removeItem:k=>data.delete(k)};
  };
  for(const name of ['localStorage','sessionStorage']) Object.defineProperty(window,name,{value:storage()});
  Object.defineProperty(navigator,'onLine',{value:true});
  let user,db;
  const ready = (async()=>{
    const [{PGlite},loadDataDir,people] = await Promise.all([import('./pg/index.js'),
        fetch('/cafe.tgz').then(r=>r.blob()), fetch('/pessoas.json').then(r=>r.json())]);
    user=people[location.search==='?equipe'?1:0];
    db=await PGlite.create({loadDataDir});
    await db.exec("set timezone to 'America/Sao_Paulo'");
  })();
  // ADAPTER
  const unavailable=async()=>({data:null,error:{message:'Recurso externo indisponível na demonstração.'}});
  let queue=Promise.resolve();
  const qaFetch=(path,req)=>{
    const run=async()=>{
      try {
        await ready;
        if(path==='query')return await query({...req,user:user.id});
        if(path!=='rpc')return unavailable();
        const entries=Object.entries(req.params||{});
        const args=entries.map(([key],i)=>escId(key)+'=> $'+(i+1)).join(',');
        const values=entries.map(([,v])=>v && typeof v==='object'?JSON.stringify(v):v);
        const many=['suiri_modulos_v1','suiri_modulos_v2'].includes(req.name);
        const call='public.'+escId(req.name)+'('+args+')';
        const response=await como(db,user.id,many?'select * from '+call:'select '+call+' as result',values);
        return {data:many?response.rows:response.rows[0].result,error:null};
      }catch(e){return {data:null,error:{code:e.code,message:e.message}}}
    };
    return queue=queue.then(run,run);
  };
  window.supabase={createClient:()=>({
    from:table=>new Query(table),rpc:(name,params)=>qaFetch('rpc',{name,params}),
    auth:{async getSession(){await ready;return {data:{session:{user}}}},onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
      signInWithPassword:unavailable,signUp:unavailable,resetPasswordForEmail:unavailable,updateUser:unavailable,
      signOut:async()=>{location.href='/sair';return {}}},
    storage:{from:()=>({remove:unavailable,upload:unavailable,createSignedUrl:unavailable})}
  })};
})();
