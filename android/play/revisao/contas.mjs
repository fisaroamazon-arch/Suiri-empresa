// Executar em estação de administração privada, fora do build e do aplicativo.
import {readFileSync,writeFileSync,openSync,closeSync,realpathSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {resolve,dirname,basename,sep} from 'node:path';
import {documentosTeste} from '../../../validacao/dados-ficticios.mjs';
const env=process.env, url=env.SUIRI_REVISAO_URL, chave=env.SUIRI_REVISAO_PUBLICAVEL;
const segredo=env.SUIRI_REVISAO_ADMIN;
const raiz=realpathSync(new URL('../../../',import.meta.url));
if(!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url||'') || readFileSync(raiz+'/suiri-config.js','utf8').includes(url)
    || !/^sb_publishable_/.test(chave||'') || !/^sb_secret_/.test(segredo||''))
    throw Error('Confira a configuração de revisão. O projeto deve ser exclusivo.');
async function requisicao(caminho,body,admin=false,token){
    const headers={apikey:admin?segredo:chave,'Content-Type':'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    const r=await fetch(url+caminho,{method:body?'POST':'GET',headers,
        body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(20000)});
    if(!r.ok)throw Error('Operação de revisão falhou. HTTP '+r.status+'. Confira a etapa no painel privado.');
    return r.status===204?null:r.json();
}
const pasta=realpathSync(dirname(resolve(process.argv[2]||'.')));
const destino=resolve(pasta,basename(process.argv[2]||'.'));
if(!process.argv[2]||pasta===raiz||pasta.startsWith(raiz+sep))throw Error('Escolha um arquivo privado fora do repositório.');
const inventario=await requisicao('/auth/v1/admin/users?page=1&per_page=1',null,true);
if(inventario.users?.length!==0)throw Error('Somente um projeto novo e sem usuários pode receber as contas.');
const ident=randomBytes(8).toString('hex');
const perfis=['gestao','equipe'].map(tipo=>({email:tipo+'-'+ident+'@revisao.example.com',password:randomBytes(24).toString('base64url')}));
const arquivo=openSync(destino,'wx',0o600);
try{writeFileSync(arquivo,JSON.stringify(perfis,null,2));}finally{closeSync(arquivo);}
for(const [i,perfil] of perfis.entries()){
    const conta=await requisicao('/auth/v1/admin/users',{...perfil,email_confirm:true,app_metadata:{finalidade:'revisao_suiri'}},true);
    const sessao=await requisicao('/auth/v1/token?grant_type=password',perfil);
    if(!conta.id||sessao.user?.id!==conta.id||!sessao.access_token)throw Error('Confira o login de teste.');
    await requisicao('/rest/v1/rpc/suiri_vincular_empresa',{p_cnpj:documentosTeste.principal,
        p_nome:i?'Caio • Equipe':'Marina • Gestão',p_empresa:{nome_fantasia:'Café Lagoa • Testes online'}},false,sessao.access_token);
    await requisicao('/auth/v1/logout?scope=local',{},false,sessao.access_token);
}
console.log('Perfis de avaliação provisionados. Confirme os papéis e aplique a restauração no projeto de revisão.');
