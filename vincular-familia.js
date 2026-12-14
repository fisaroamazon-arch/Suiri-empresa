(() => {
    'use strict';
    const el=id=>document.getElementById(id);
    const acesso=el('acesso-familia'), consentimento=el('consentimento'), aviso=el('estado');
    const ui=window.suiriFamilia;
    const op=window.suiriConfig;
    const pedido=new URLSearchParams(location.hash.slice(1)).get('pedido');
    document.documentElement.dataset.tema=matchMedia('(prefers-color-scheme: dark)').matches?'escuro':'claro';
    history.replaceState(null,'',location.pathname);
    if (window.self!==window.top || !/^[a-f0-9]{64}$/.test(pedido||'') ||
        op?.supabaseUrl!=='https://xmtgkqecouemctfzstvg.supabase.co'||!window.supabase) {
        aviso.textContent='Inicie uma nova vinculação pelo perfil do Suíri Família.';
        return;
    }
    // Sessão isolada para o portal. Não usar a sessão do quiosque ou persistir tokens no navegador.
    const auth=window.supabase.createClient(op.supabaseUrl,op.supabaseKey,{auth:{
        persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'suiri-autorizacao-familia'
    }}).auth;
    let revisao,ocupado=false,encerrado=false;
    const fim=setTimeout(()=>encerrar('Solicitação expirada. Inicie outra no Suíri Família.'),600000);
    function encerrar(texto) {
        encerrado=true;
        clearTimeout(fim);
        acesso.reset();
        acesso.hidden=consentimento.hidden=true;
        el('escolhas').replaceChildren();
        el('empresa').textContent=el('destino').textContent='';
        aviso.textContent=texto;
        void auth.signOut({scope:'local'}).catch(()=>{});
    }
    async function executar(fn) {
        if (ocupado||encerrado) return;
        ocupado=true;
        document.querySelectorAll('button').forEach(b=>b.disabled=true);
        aviso.textContent='Aguarde…';
        try {await fn();}
        catch {if(!encerrado) aviso.textContent='Não foi possível confirmar. Verifique a conexão e tente de novo.';}
        finally {ocupado=false;document.querySelectorAll('button').forEach(b=>b.disabled=false);}
    }
    async function chamada(acao,campos) {
        const token=(await auth.getSession()).data?.session?.access_token;
        if (!token||encerrado) throw new Error();
        const r=await fetch(op.supabaseUrl+'/functions/v1/suiri-familia',{
            method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(18000),
            headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
            body:JSON.stringify({acao,pedido,revisao,campos})
        });
        if (encerrado) return;
        if (r.status===409 || r.status===401) return encerrar('Pedido expirado ou alterado. Comece de novo pelo Família.');
        if (r.status===403) return encerrar('Não foi possível confirmar o vínculo. Confira a conta profissional, o CNPJ e as permissões.');
        if (!r.ok) throw new Error();
        return await r.json();
    }
    function usarCodigo(sim) {
        el('senha-rotulo').hidden=el('senha').disabled=sim;
        el('codigo-rotulo').hidden=el('codigo').disabled=!sim;
        el('codigo').required=sim;
        el('email').readOnly=sim;
        el('senha').value=el('codigo').value='';
        el('alternativa').textContent=sim?'Usar senha':'Receber código por e-mail';
    }
    el('alternativa').addEventListener('click',()=>{
        if (!el('codigo').disabled) {usarCodigo(false);aviso.textContent='';return;}
        if (!el('email').reportValidity()) return;
        executar(async()=>{
            const {error}=await auth.signInWithOtp({email:el('email').value.trim(),options:{shouldCreateUser:false}});
            if (error) {aviso.textContent='Código indisponível. Entre com a senha profissional ou tente mais tarde.';return;}
            usarCodigo(true);
            aviso.textContent='Confira o e-mail da sua conta. Se a mensagem tiver apenas um link, use a opção de senha.';
        });
    });
    acesso.addEventListener('submit',event=>{
        event.preventDefault();
        executar(async()=>{
            const email=el('email').value.trim();
            const credencial=el('codigo').disabled ?
                auth.signInWithPassword({email,password:el('senha').value}) :
                auth.verifyOtp({email,token:el('codigo').value.trim(),type:'email'});
            el('senha').value=el('codigo').value='';
            const {data,error}=await credencial;
            if (encerrado) return;
            if (error||!data?.session) {aviso.textContent='Confira os dados de acesso da conta profissional.';return;}
            const r=await chamada('conferir');
            if (!r||encerrado) return;
            if (r.estado==='vinculado') return encerrar('Já existe um vínculo. Para trocar de conta, desvincule a atual pelos ajustes.');
            if (r.estado!=='disponivel') return encerrar('A empresa ainda não liberou o compartilhamento.');
            revisao=r.revisao;
            el('empresa').textContent=r.empresa+' · '+r.cnpj;
            el('destino').textContent='Perfil de destino no Família • '+r.destino;
            el('escolhas').replaceChildren(ui.opcoes(r.permitido,r.preferencia));
            acesso.hidden=true;
            consentimento.hidden=false;
            aviso.textContent='';
        });
    });
    consentimento.addEventListener('submit',event=>{
        event.preventDefault();
        const campos=ui.selecionados(consentimento);
        if(!ui.temDados(campos)) {aviso.textContent='Selecione o que deseja compartilhar.';return;}
        executar(async()=>{
            const r=await chamada('autorizar',campos);
            if(!encerrado && r?.estado==='vinculado') encerrar('Vínculo autorizado. Volte ao Suíri Família para acompanhar a sincronização.');
        });
    });
    el('cancelar').addEventListener('click',()=>encerrar('Vinculação cancelada.'));
    window.addEventListener('pagehide',()=>{if(!encerrado) encerrar('Sessão encerrada.');});
    acesso.hidden=false;
})();
