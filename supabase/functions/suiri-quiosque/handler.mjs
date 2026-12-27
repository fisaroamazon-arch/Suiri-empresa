export async function handle(req,env,request) {
    const base=env.get('SUPABASE_URL'), key=env.get('SUPABASE_ANON_KEY'), admin=env.get('SUPABASE_SERVICE_ROLE_KEY');
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST,OPTIONS',
        'Access-Control-Allow-Headers':'authorization,x-client-info,apikey,content-type','Cache-Control':'no-store'};
    const deny=()=>Response.json({error:'Acesso indisponível'},{status:403,headers});
    if(req.method==='OPTIONS')return new Response(null,{headers});
    const bearer=req.headers.get('Authorization');
    if(req.method!=='POST'||!bearer?.startsWith('Bearer ')||!base||!admin||!key)return deny();
    try{
        const {destino,senha}=await req.json();
        if(typeof destino!=='string'||!/^[0-9a-f-]{36}$/i.test(destino)||typeof senha!=='string'||!senha||senha.length>1024)return deny();
        async function call(path,token,body,api=key){
            const res=await request(base+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),
                headers:{apikey:api,Authorization:token,'Content-Type':'application/json'},body:JSON.stringify(body)});
            if(!res.ok)throw Error('negado');
            return res.json();
        }
        const {id}=await call('/auth/v1/user',bearer);
        if(!id||id===destino)return deny();
        const email=await call('/rest/v1/rpc/suiri_autorizar_quiosque_v1','Bearer '+admin,{origem:id,destino},admin);
        if(!email)return deny();
        const session=await call('/auth/v1/token?grant_type=password','Bearer '+key,{email,password:senha});
        if(session.user?.id!==destino||!session.access_token||!session.refresh_token)return deny();
        const access=t=>call('/rest/v1/rpc/suiri_acesso_empresa_v1',t,{});
        const [a,b]=await Promise.all([access(bearer),access('Bearer '+session.access_token)]);
        if(!a?.empresa_id||a.usuario_id!==id||b?.usuario_id!==destino||a.empresa_id!==b.empresa_id)return deny();
        return Response.json({access_token:session.access_token,refresh_token:session.refresh_token},{headers});
    }catch{return deny()}
}
