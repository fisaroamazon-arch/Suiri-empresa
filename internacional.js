(() => {
'use strict';
const config=window.suiriConfig||{}, i18n=window.suiriIdiomas;
const ativo=['producao','homologacao'].includes(config.ambiente)&&config.cadastroGlobal===true;
const el=id=>document.getElementById(id), t=i18n.t;
const make=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e};
function aviso(key){
    const out=el('msg-erro');
    out.textContent=t(key);out.classList.remove('oculto');
}
async function cadastrar({email,senha,nome}){
    if(window.cadastroEmAndamento)return;
    window.cadastroEmAndamento=true;
    const button=el('btn-entrar');
    button.disabled=true;
    try{
        const {data,error}=await cliente.auth.signUp({email,password:senha,options:{
            emailRedirectTo:config.siteAuth,data:{nome,suiri_locale:i18n.escolha}}});
        if(error)throw error;
        el('senha').value='';
        if(!data.session){
            if(modoCadastro)window.alternarModoCadastro();
            aviso('Confirme o e-mail e entre para continuar.');
        }else{
            usuarioAtual=data.user;
            await window.iniciarApp();
        }
    }catch{aviso('Não foi possível concluir. Tente novamente.')}
    finally{window.cadastroEmAndamento=false;button.disabled=false}
}
function abrir(user){
    if(!ativo||el('global-suiri')?.open)return;
    el('senha').value='';
    i18n.entrar(user);
    const id=user.id, dialog=make('dialog'), form=make('form'), status=make('p');
    dialog.id='global-suiri';dialog.setAttribute('aria-labelledby','global-titulo');
    const title=make('h2',t('Como você vai usar o Suíri?'));title.id='global-titulo';
    status.setAttribute('role','status');dialog.append(title,form);document.body.append(dialog);
    const current=()=>dialog.open&&usuarioAtual?.id===id;
    const wrap=(field,key,name)=>{
        field.name=name;field.id='global-'+name;
        const label=make('label',t(key));label.htmlFor=field.id;
        const box=make('div');box.append(label,field);form.append(box);return field;
    };
    function list(key,name,values){
        const s=make('select');s.dataset.suiriNativo='';
        for(const [k,v] of values)s.add(new Option(v,k));
        return wrap(s,key,name);
    }
    function input(key,name,len,required=true){
        const e=make('input');e.maxLength=len;e.required=required;e.autocomplete='off';
        return wrap(e,key,name);
    }
    function show(e,visible){e.parentNode.hidden=!visible;e.disabled=!visible}
    function action(key,kind='button'){
        const b=make('button',t(key));b.type=kind;b.className=kind==='submit'?'btn-principal':'btn-secundario';form.append(b);return b;
    }
    if(window.suiriGoogle && (user.app_metadata?.provider==='google' || user.identities?.some(i=>i.provider==='google'))){
        const aviso=make('p', 'A conta '+(user.email || 'Google')+' ainda não está vinculada a uma empresa. Já tem cadastro? Escolha o mesmo e-mail que usou no Suíri.');
        const trocar=action('Escolher outra conta Google');
        form.prepend(aviso);
        trocar.onclick=async()=>{
            if(busy || !current())return;
            busy=true;
            trocar.disabled=true;
            try{
                await window.suiriGoogle.entrar();
                if(current() && !el('msg-erro').classList.contains('oculto')) aviso.textContent=el('msg-erro').textContent;
            }finally{busy=false;trocar.disabled=false}
        };
    }
    const type=list('Como você vai usar o Suíri?','tipo',[
        ['equipe',t('Entrar em uma equipe')],['empresa',t('Criar uma empresa')],['autonomo',t('Trabalhar por conta própria')],['convite',t('Entrar por convite')]]);
    type.parentNode.firstChild.hidden=true;type.setAttribute('aria-label',title.textContent);
    const referencia=input('Código da empresa ou CNPJ','referencia',32);
    referencia.placeholder='SUI-XXXX-XXXXXX';
    const invite=input('Cole o link do convite','convite',600);
    const person=input('Seu nome','nome',180);
    person.value=String(user.user_metadata?.nome||user.user_metadata?.full_name||user.user_metadata?.name||'').slice(0,180);
    const regions={BR:['CNPJ','BRL','America/Sao_Paulo'],US:['EIN','USD','America/New_York'],PT:['NIPC','EUR','Europe/Lisbon'],
      ES:['NIF','EUR','Europe/Madrid'],MX:['RFC','MXN','America/Mexico_City'],FR:['SIREN','EUR','Europe/Paris'],
      DE:['Handelsregisternummer','EUR','Europe/Berlin'],GB:['Company number','GBP','Europe/London'],
      CA:['BN','CAD','America/Toronto'],AR:['CUIT','ARS','America/Argentina/Buenos_Aires'],CL:['RUT','CLP','America/Santiago'],
      CO:['NIT','COP','America/Bogota'],PE:['RUC','PEN','America/Lima'],UY:['RUT','UYU','America/Montevideo'],
      CH:['UID','CHF','Europe/Zurich'],AU:['ABN','AUD','Australia/Sydney']};
    const dn=typeof Intl.DisplayNames==='function'?new Intl.DisplayNames([i18n.locale],{type:'region'}):null;
    const country=list('País de operação','pais',[['',t('Escolha o país')],...Object.keys(regions).map(k=>[k,dn?.of(k)||k]).sort((a,b)=>a[1].localeCompare(b[1],i18n.locale))]);
    country.required=true;
    const reg=input('Registro da empresa','registro',64,false),note=make('small');
    reg.parentNode.append(note);const find=action('Consultar');
    const business=input('Nome da empresa','negocio',180);
    const sectors=list('Ramo de atividade','setor',[['',t('Escolha o ramo')],['other',t('Outro')],['later',t('Escolher depois')]]);
    sectors.required=true;
    const custom=input('Ramo de atividade','outro',100);
    const currency=list('Moeda da empresa','moeda',[...new Set(Object.values(regions).map(r=>r[1]))].map(k=>[k,k]));
    const zones=[...new Set(['UTC',...Object.values(regions).map(r=>r[2]),...(Intl.supportedValuesOf?.('timeZone')||[])])].sort();
    const zone=list('Fuso horário','fuso',zones.map(k=>[k,k.replaceAll('_',' ')]));
    form.append(status);
    const send=action('Confirmar e criar','submit'), check=action('Verificar aprovação'),leave=action('Sair');
    check.hidden=true;
    check.onclick=()=>{if(!busy && current()){dialog.close();window.recarregarSessaoSuiri()}};
    let found=null,query=0,busy=false;
    const reset=()=>{found=null;query++;status.textContent='';find.disabled=false};
    function refresh(){
        reset();
        const equipe=type.value==='equipe',join=type.value==='convite'||equipe,org=type.value==='empresa',cc=country.value;
        show(referencia,equipe);
        check.hidden=!equipe;
        show(invite,type.value==='convite');
        for(const f of [person,country,business,sectors,currency,zone])show(f,!join);
        show(custom,!join&&sectors.value==='other');
        show(reg,org&&!!cc);
        reg.parentNode.firstChild.textContent=(regions[cc]?.[0]||'')+' · '+t('Opcional');
        note.textContent=t('Somente registro empresarial. Não informe dados pessoais.');
        business.parentNode.firstChild.textContent=t(org?'Nome da empresa':'Nome profissional');
        find.hidden=!org||!['BR','FR'].includes(cc);
        if(equipe){
            send.textContent=t('Solicitar acesso');
            status.textContent=t('A empresa receberá seu e-mail para aprovar sua entrada. Já tem o link? Escolha “Entrar por convite”.');
            return;
        }
        send.textContent=t(join?'Continuar':'Confirmar e criar');
        status.textContent=join?t('Use o convite da empresa. Você não precisa informar documentos nem escolher o ramo.'):
            !org?t('Comece com seu nome profissional, sem documento pessoal.'):'';
    }
    type.onchange=()=>{reg.value='';business.value='';refresh()};
    country.onchange=()=>{
        reg.value='';business.value='';
        if(country.value){currency.value=regions[country.value][1];zone.value=regions[country.value][2]}
        refresh();
    };
    reg.oninput=()=>{if(found)business.value='';reset()};sectors.onchange=()=>show(custom,sectors.value==='other');
    refresh();
    async function populate(){
        try{
            const {data,error}=await cliente.from('suiri_modelos_segmento').select('codigo,nome').order('nome');
            if(!current()||error)return;
            const simple={restaurante:'Restaurante',mercado:'Mercado',hotelaria:'Hotelaria'};
            for(const row of data)sectors.add(new Option(t(simple[row.codigo]||row.nome),row.codigo),sectors.options[sectors.length-2]);
        }catch{ /* O ramo personalizado continua disponível. */ }
    }
    find.onclick=async()=>{
        const seq=++query,cc=country.value;
        find.disabled=true;found=null;status.textContent='…';
        try{
            let record;
            if(cc==='BR'){
                if(!/^[A-Za-z0-9./ -]+$/.test(reg.value)||!window.validarCNPJ(reg.value))throw Error();
                record=await consultarDadosCNPJReceita(window.normalizarCNPJ(reg.value));
            }else if(cc==='FR'){
                const siren=reg.value.trim();
                if(!/^\d{9}$/.test(siren))throw Error();
                const response=await fetch('https://recherche-entreprises.api.gouv.fr/search?q='+siren,
                    {referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
                if(!response.ok)throw Error();
                const item=(await response.json()).results?.find(x=>x.siren===siren);
                record={razao_social:item?.nom_complet};
            }
            if(!current()||seq!==query)return;
            const name=String(record?.nome_fantasia||record?.razao_social||'').trim();
            if(!name)throw Error();
            found=record;business.value=name.slice(0,180);status.textContent=name;
        }catch{if(current()&&seq===query)status.textContent=t('Não foi possível consultar. Confira o registro.')}
        finally{if(seq===query)find.disabled=false}
    };
    leave.onclick=async()=>{if(!busy){dialog.close();await window.fazerLogoff()}};
    dialog.oncancel=e=>e.preventDefault();
    dialog.onclose=()=>dialog.remove();
    form.onsubmit=async e=>{
        e.preventDefault();if(busy||!current())return;
        if(type.value==='equipe'){
            const ref=referencia.value.toUpperCase().replace(/[. /-]/g,'');
            if(!/^SUI[A-F0-9]{10}$/.test(ref) && !(ref.length===14 && window.validarCNPJ(ref))){
                status.textContent=t('Confira o código ou o CNPJ da empresa.');return;
            }
            busy=true;send.disabled=type.disabled=referencia.disabled=true;
            try{
                const {data,error}=await cliente.rpc('suiri_entrada_equipe_v1',{acao:'pedir',referencia:ref});
                if(!current())return;
                if(error||!data?.recebido)throw Error();
                status.textContent=t('Se os dados corresponderem a uma empresa, o administrador receberá o pedido. Após a aprovação, toque em Verificar aprovação.');
            }catch{status.textContent=t('Não foi possível enviar o pedido. Confira sua conta ou peça um convite.')}
            finally{busy=false;send.disabled=type.disabled=referencia.disabled=false}
            return;
        }
        if(type.value==='convite'){
            const match=invite.value.trim().match(/(?:^|#convite=)([a-f0-9]{64})$/);
            if(!match){status.textContent=t('Abra o convite enviado pela empresa.');return}
            location.hash='convite='+match[1];location.reload();return;
        }
        const data=Object.fromEntries(new FormData(form));
        if(!data.nome.trim()||!data.negocio.trim()||(data.setor==='other'&&!data.outro.trim())){
            status.textContent=t('Confira os dados ou use um convite.');return;
        }
        if(data.pais==='BR'&&data.registro?.trim()&&!found){await find.onclick();return}
        data.ramo=data.setor==='other'?data.outro:data.setor;
        data.modelo=['later','other'].includes(data.setor)?null:data.setor;
        if(found){
            data.legal=found.razao_social;
            data.telefone=found.ddd_telefone_1;
            data.endereco=[found.logradouro,found.numero,found.bairro,found.municipio,found.uf].filter(Boolean).join(', ');
        }
        busy=true;const controls=[...form.elements].filter(e=>!e.disabled);controls.forEach(e=>e.disabled=true);
        try{
            const {data:empresa,error}=await cliente.rpc('suiri_criar_espaco_v1',{p:data});
            if(!current())return;
            if(error||!empresa)throw Error();
            // A criação já foi confirmada. Uma falha ao consultar o código
            // não deve levar a uma segunda tentativa de criação.
            let codigo;
            try{
                const resposta=await cliente.rpc('suiri_entrada_equipe_v1',{acao:'codigo'});
                codigo=resposta.data?.codigo;
            }catch{}
            if(!current())return;
            const continuar=()=>{dialog.close();window.recarregarSessaoSuiri()};
            if(!/^SUI-[A-F0-9]{4}-[A-F0-9]{6}$/.test(codigo)){continuar();return}
            title.textContent=t('Código da empresa');
            form.replaceChildren();
            form.onsubmit=evt=>evt.preventDefault();
            const valor=make('strong',codigo);
            valor.id='global-codigo';
            form.append(valor,make('p',t('Você também encontra esse código em Convites. Cada pedido de entrada precisa da aprovação de um administrador.')));
            const pronto=action('Continuar');
            pronto.onclick=continuar;
            pronto.focus();
        }catch{status.textContent=t('Confira os dados ou use um convite.')}
        finally{busy=false;controls.forEach(e=>e.disabled=false)}
    };
    dialog.showModal();void populate();
}
let regional;
async function regiao(id){
    if(!ativo||!id)return;
    regional=null;
    try{
        const {data,error}=await cliente.rpc('suiri_regiao_v1');
        if(error || empresaAtualId!==id)throw Error();
        el('global-info')?.remove();
        if(data===null)return; // código de todas as empresas disponível em Convites
        if(data?.empresa_id!==id || !/^[A-Z]{3}$/.test(data.moeda))throw Error();
        new Intl.DateTimeFormat('en',{timeZone:data.fuso});
        regional=data;
        const sym=data.moeda==='BRL'?'R$':data.moeda;
        for(const e of document.querySelectorAll('[data-moeda-suiri]')){
            for(const n of e.childNodes)if(n.nodeType===3&&n.data.includes('R$'))n.data=n.data.replace('R$',sym);
        }
        for(const e of document.querySelectorAll('input[data-moeda-suiri]'))e.placeholder=e.placeholder.replace('R$',sym);

        const area=document.querySelector('#suiri-config-conta .suiri-config-corpo');
        if(!area)return;
        el('global-info')?.remove();
        const block=make('p');block.id='global-info';
        block.textContent=[data.pais,data.moeda,data.fuso].join(' · ');
        area.append(block);
    }catch{regional=null;throw new Error(t('Não foi possível concluir. Tente novamente.'))}
}
const formats=new Map();
function format(id,build){
    const key=[i18n.locale,regional?.moeda,regional?.fuso,id].join('/');
    if(!formats.has(key))formats.set(key,build());
    return formats.get(key);
}
function moeda(n){
    const currency=regional?.moeda||'BRL';
    return format('moeda',()=>new Intl.NumberFormat(i18n.locale,{style:'currency',currency,
        minimumFractionDigits:2,maximumFractionDigits:2})).format(n);
}
function data(iso){
    const day=new Date(iso+'T00:00:00Z');
    if(!Number.isFinite(+day))return '—';
    return format('dia',()=>new Intl.DateTimeFormat(i18n.locale,{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit'})).format(day);
}
function instante(value,onlyTime=false){
    return format(onlyTime?'hora':'instante',()=>new Intl.DateTimeFormat(i18n.locale,{
        timeZone:regional?.fuso,dateStyle:onlyTime?undefined:'short',timeStyle:'short'
    })).format(new Date(value));
}
window.suiriGlobal={ativo,abrir,cadastrar,regiao,moeda,data,instante,
    get simbolo(){return regional && regional.moeda!=='BRL'?regional.moeda:'R$'},
    get regiaoAtual(){return regional}};
})();

