// Apenas o servidor Família conhece a chave de sincronização. A página recebe só o número do pedido.
const origem = 'https://fisaroamazon-arch.github.io';
const familia = 'https://apbqjbrqwulgohcjkxae.supabase.co/functions/v1/suiri-empresa';
const hex = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const cabecalhos = {
    'Access-Control-Allow-Origin': origem, 'Access-Control-Allow-Methods':'POST, OPTIONS',
    'Access-Control-Allow-Headers':'authorization, content-type', 'Cache-Control':'no-store',
    'Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff'
};
function responder(status:number, dados:unknown) {
    return new Response(JSON.stringify(dados), {status,headers:cabecalhos});
}
async function resumo(chave:string) {
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(chave));
    return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}

// O JWT público legado usado entre servidores pode diferir da chave de ambiente
// usada pelo Auth. Na rotação, atualize esta impressão SHA-256 e o cofre do Família juntos.
const shaAnonEmpresa = '2b77e4e1c9f7ea2e31364ddf8663df4b445047f09e11007f6c5d66fc85693d9b';
export function criarServico(url:string,servico:string,publica:string,consultar=fetch,shaAnon=shaAnonEmpresa) {
    async function enviar(acao:string,hash:string,dados:Record<string,unknown>) {
        const r=await consultar(url+'/rest/v1/rpc/suiri_familia_troca_v1',{
            method:'POST',redirect:'error',signal:AbortSignal.timeout(17500),
            headers:{apikey:servico,Authorization:'Bearer '+servico,'Content-Type':'application/json'},
            body:JSON.stringify({p_acao:acao,p_hash:hash,p_dados:dados})
        });
        if (!r.ok) return responder(r.status>=500?503:403,{erro:'operacao_indisponivel'});
        return responder(200,await r.json());
    }
    return async (req:Request) => {
        const origemReq=req.headers.get('origin');
        if (origemReq && origemReq!==origem) return responder(403,{erro:'origem'});
        if (req.method==='OPTIONS') return responder(200,{});
        if (req.method!=='POST') return responder(405,{erro:'metodo'});
        if (!(req.headers.get('Content-Type')||'').startsWith('application/json')
            || Number(req.headers.get('content-length'))>4096) return responder(400,{erro:'formato'});
        try {
            const raw=await req.text();
            if (raw.length>4096) return responder(400,{erro:'formato'});
            const b=JSON.parse(raw);
            if (b?.acao==='sincronizar'||b?.acao==='desvincular') {
                // O gateway valida o JWT. Aqui exigimos o JWT exato do contrato e a
                // chave individual de 256 bits do vínculo, sem admitir chamadas do navegador.
                const auth=req.headers.get('authorization')||'';
                if (origemReq || !hex(b.chave) || !hex(shaAnon) || !auth.startsWith('Bearer ')
                    || await resumo(auth.slice(7))!==shaAnon) return responder(401,{erro:'chave'});
                return await enviar(b.acao,await resumo(b.chave),{});
            }
            if (!['conferir','autorizar'].includes(b?.acao)||!hex(b.pedido))
                return responder(400,{erro:'pedido'});
            const jwt=req.headers.get('authorization')||'';
            if (!/^Bearer [^ ]+$/.test(jwt)) return responder(401,{erro:'login'});
            const conta=await consultar(url+'/auth/v1/user',{
                headers:{apikey:publica,Authorization:jwt},redirect:'error',signal:AbortSignal.timeout(7000)
            });
            if (!conta.ok) return responder(401,{erro:'login'});
            const usuario=await conta.json();
            const idade=Date.now()-Date.parse(usuario.last_sign_in_at);
            if (!usuario.id || usuario.is_anonymous || !Number.isFinite(idade) || idade>600000 || idade < -30000)
                return responder(401,{erro:'login'});
            // Endereço fixo. Nunca repassar JWT, e-mail ou senha da empresa ao Família.
            const pedido=await consultar(familia,{
                method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),
                headers:{'Content-Type':'application/json'},
                body:JSON.stringify({acao:'consultar_pedido',pedido:b.pedido})
            });
            if (!pedido.ok) return responder(409,{erro:'pedido_expirado'});
            const p=await pedido.json();
            const expira=Date.parse(p.expira_em)-Date.now();
            if (!hex(p.desafio)||typeof p.cnpj!=='string'||!(/^[A-Z0-9]{12}[0-9]{2}$/.test(p.cnpj))
                ||typeof p.destino!=='string'||!p.destino.trim()||p.destino.length>80||
                !Number.isFinite(expira)||expira<=0||expira>610000) return responder(409,{erro:'pedido_expirado'});
            const dados={cnpj:p.cnpj,usuario:usuario.id,destino:p.destino};
            const revisao=await resumo(JSON.stringify([b.pedido,p.desafio,p.cnpj,p.destino,usuario.id]));
            if (b.acao==='conferir') {
                const r=await enviar('conferir',p.desafio,dados);
                if (!r.ok) return r;
                return responder(200,{...await r.json(),cnpj:p.cnpj,destino:p.destino,revisao});
            }
            if (b.revisao!==revisao || !Array.isArray(b.campos) || b.campos.length>8 ||
                !b.campos.every((x:unknown)=>typeof x==='string')) return responder(409,{erro:'revisar'});
            return await enviar('autorizar',p.desafio,{...dados,campos:b.campos});
        } catch(e) {
            return e instanceof SyntaxError ? responder(400,{erro:'formato'}) : responder(503,{erro:'indisponivel'});
        }
    };
}
if (typeof Deno!=='undefined') {
    Deno.serve(criarServico(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
        Deno.env.get('SUPABASE_ANON_KEY')!));
}
