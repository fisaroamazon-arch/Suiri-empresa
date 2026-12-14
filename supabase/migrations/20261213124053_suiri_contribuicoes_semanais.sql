-- Complemento da integração v1. A permissão de resumo semanal começa desligada.
begin;
create or replace function suiri_private.familia_semanas(
    pessoa public.perfis, desde timestamptz, ate timestamptz
) returns jsonb language sql stable security invoker set search_path='' as $$
with calendario as (
    select dia::date as inicio,dia::date+6 as fim,
        dia at time zone 'America/Sao_Paulo' as abre,
        (dia+interval '7 days') at time zone 'America/Sao_Paulo' as fecha
    from generate_series(date_trunc('week',desde at time zone 'America/Sao_Paulo'),
        date_trunc('week',ate at time zone 'America/Sao_Paulo'),interval '7 days') dia
    where desde<=ate
), semanas as (
    select c.*,tstzmultirange(tstzrange(greatest(c.abre,desde),least(c.fecha,ate),'[)')) as faixa
    from calendario c
), turnos as (
    -- Trabalho entre missões também faz parte da jornada. Não presumir saídas.
    select p.suiri_descansos,greatest(desde,p.horario_entrada) as entrada,p.horario_saida as saida
    from public.livro_ponto p
    where p.empresa_id=pessoa.empresa_id and p.perfil_id=pessoa.id
        and p.status_turno in ('presente','diaria_aprovada')
        and p.horario_entrada<p.horario_saida and p.horario_saida>desde and p.horario_saida<=ate
), intervalos as (
    select t.entrada,t.saida,coalesce((
        select range_agg(tstzrange(x.inicio,x.fim,'[)'))
        from (
            select greatest(t.entrada,(item->>'inicio')::timestamptz) inicio,
                least(t.saida,(item->>'fim')::timestamptz) fim
            from jsonb_array_elements(case when jsonb_typeof(t.suiri_descansos)='array'
                then t.suiri_descansos else '[]' end) item where item->>'inicio' is not null
        ) x where x.inicio<x.fim
    ),'{}'::tstzmultirange) as pausas
    from turnos t where t.entrada<t.saida
), jornada as (
    select coalesce(range_agg(tstzrange(entrada,saida,'[)')),'{}'::tstzmultirange) as registrada,
        coalesce(range_agg(pausas),'{}'::tstzmultirange) as descansos
    from intervalos
), incompletos as (
    select p.horario_entrada as inicio,
        coalesce(p.horario_saida,least(ate,p.horario_entrada + interval '1 day')) fim
    from public.livro_ponto p where p.empresa_id=pessoa.empresa_id and p.perfil_id=pessoa.id
        and p.horario_entrada<=ate and p.horario_entrada>=desde-interval '1 day'
        and (p.status_turno='aguardando_aprovacao_diaria' or
            (p.status_turno in ('presente','diaria_aprovada') and (p.horario_saida is null or p.horario_saida>ate)))
), execucoes as (
    -- Um ajudante, o responsável e quem finalizou podem ser a mesma pessoa.
    select coalesce(nullif(h.registro->>'suiri_execucao_pontos',''),h.id::text) chave,
        max(h.concluida_em) as conclusao
    from public.suiri_historico_tarefas h
    where h.empresa_id=pessoa.empresa_id and h.concluida_em>=desde and h.concluida_em<=ate
        and (h.registro->>'assumido_por'=pessoa.id::text or (h.registro->'ajudantes') ? pessoa.id::text
            or h.registro->>'suiri_finalizado_por'=pessoa.id::text)
    group by 1
), contagem as (
    select date_trunc('week',conclusao at time zone 'America/Sao_Paulo')::date inicio,count(*) total
    from execucoes group by 1
)
select coalesce(jsonb_agg(jsonb_build_object(
    'inicio',s.inicio,'fim',s.fim,
    'parcial',s.abre<desde or s.fecha>ate or exists (
        select 1 from incompletos i where i.inicio<s.fecha and i.fim>s.abre and i.fim>desde),
    'segundos_trabalhados',case when j.registrada && s.faixa then
        suiri_private.segundos_faixas((j.registrada - j.descansos) * s.faixa) end,
    'missoes_concluidas',coalesce(m.total,0)
) order by s.inicio desc),'[]'::jsonb)
from semanas s cross join jornada j left join contagem m using(inicio)
$$;
revoke all on function suiri_private.familia_semanas(public.perfis,timestamptz,timestamptz)
    from public,anon,authenticated;

-- Lista central das categorias que podem, sozinhas, constituir um vínculo.
create or replace function suiri_private.familia_categorias()
returns text[] language sql immutable security invoker set search_path='' as $$
    select array['missoes','tempo','xp','financeiro','folgas','contribuicoes']::text[]
$$;
revoke all on function suiri_private.familia_categorias() from public,anon,authenticated;

create or replace function suiri_private.familia_campos(p_escolha jsonb,p_limite text[])
returns text[] language sql immutable set search_path='' as $$
    select array(select campo from unnest(suiri_private.familia_categorias() || array['retroativo','estatisticas']) campo
        where campo = any(p_limite) and jsonb_typeof(p_escolha)='array' and p_escolha ? campo)
$$;
create or replace function suiri_private.familia_preferencias(p_acao text,p_dados jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
    eu uuid := auth.uid();
    emp public.empresas.id%type;
    admin boolean;
    opcoes constant text[] := suiri_private.familia_categorias() || array['retroativo','estatisticas'];
    c suiri_private.familia_empresa%rowtype;
    v suiri_private.familia_pessoa%rowtype;
    selecao text[];
    agenda int;
begin
    select empresa_id,is_admin into emp,admin from suiri_private.perfil_vinculado where id=eu;
    if eu is null or emp is null then raise exception 'Vínculo necessário' using errcode='42501'; end if;
    if p_acao='empresa' then
        if admin is not true then raise exception 'Apenas o administrador' using errcode='42501'; end if;
        agenda:=nullif(p_dados->>'dia','')::int;
        selecao:=suiri_private.familia_campos(p_dados->'campos',opcoes);
        if 'financeiro'=any(selecao) and agenda is null then raise exception 'Defina o dia do pagamento'; end if;
        insert into suiri_private.familia_empresa(empresa_id,permitido,dia,seguinte)
        values(emp,selecao,agenda,coalesce((p_dados->>'seguinte')::boolean,true))
        on conflict(empresa_id) do update set permitido=excluded.permitido,dia=excluded.dia,seguinte=excluded.seguinte;
        -- Reduções são permanentes. Reativar uma opção exige nova concessão.
        update suiri_private.familia_pessoa f set
            autorizado=suiri_private.familia_campos(to_jsonb(f.autorizado),selecao),
            preferencia=suiri_private.familia_campos(to_jsonb(f.preferencia),selecao)
            where f.empresa_id=emp;
        update suiri_private.familia_pessoa set desafio=null,destino=null,conectado_em=null,autorizado='{}'
            where empresa_id=emp and not (autorizado && suiri_private.familia_categorias());
    elsif p_acao='pessoal' or p_acao='desvincular' then
        select * into c from suiri_private.familia_empresa where empresa_id=emp for share;
        selecao:=case when p_acao='desvincular' then '{}'::text[]
            else suiri_private.familia_campos(p_dados->'campos',c.permitido) end;
        if not (selecao && suiri_private.familia_categorias()) then selecao:='{}'; end if;
        insert into suiri_private.familia_pessoa(empresa_id,perfil_id,preferencia) values(emp,eu,selecao)
        on conflict(empresa_id,perfil_id) do update set preferencia=excluded.preferencia,
            autorizado=suiri_private.familia_campos(to_jsonb(familia_pessoa.autorizado),selecao);
        update suiri_private.familia_pessoa set desafio=null,destino=null,conectado_em=null,autorizado='{}'
            where empresa_id=emp and perfil_id=eu and not (autorizado && suiri_private.familia_categorias());
    elsif p_acao is distinct from 'consultar' then raise exception 'Ação inválida';
    end if;
    select * into c from suiri_private.familia_empresa where empresa_id=emp;
    select * into v from suiri_private.familia_pessoa where empresa_id=emp and perfil_id=eu;
    return jsonb_build_object('admin',coalesce(admin,false),'dia',c.dia,'seguinte',coalesce(c.seguinte,true),
        'resumo_semanal',case when 'contribuicoes'=any(v.autorizado) and 'contribuicoes'=any(c.permitido)
            then (select suiri_private.familia_semanas(p,
                greatest((date_trunc('week',now() at time zone 'America/Sao_Paulo')-interval '7 days') at time zone 'America/Sao_Paulo',
                    case when 'retroativo'=any(v.autorizado) then '-infinity'::timestamptz else v.conectado_em end),
                now()) from public.perfis p where p.empresa_id=emp and p.id=eu) end,
        'permitido',coalesce(c.permitido,'{}'),'preferencia',coalesce(v.preferencia,'{}'),
        'autorizado',coalesce(v.autorizado,'{}'),'conectado_em',v.conectado_em,'destino',v.destino);
end $$;
create or replace function suiri_private.familia_troca(p_acao text,p_hash text,p_dados jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
    c suiri_private.familia_empresa%rowtype;
    v suiri_private.familia_pessoa%rowtype;
    pessoa public.perfis%rowtype;
    emp public.empresas%rowtype;
    campos text[];
    hoje date := (now() at time zone 'America/Sao_Paulo')::date;
    desde timestamptz;
    resposta jsonb;
begin
    if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then raise exception 'Pedido inválido'; end if;
    if p_acao in ('conferir','autorizar') then
        select p.* into pessoa from public.perfis p join public.empresas e on e.id=p.empresa_id
        join suiri_private.vinculos_empresa a on a.empresa_id=p.empresa_id and a.usuario_id=p.id and a.ativo
        where p.id=(p_dados->>'usuario')::uuid and regexp_replace(upper(e.cnpj),'[^0-9A-Z]','','g')=p_dados->>'cnpj'
        for share of a;
        if not found then raise exception 'Verifique sua conta e o CNPJ' using errcode='42501'; end if;
        select * into c from suiri_private.familia_empresa where empresa_id=pessoa.empresa_id for share;
        select * into emp from public.empresas where id=pessoa.empresa_id;
        select * into v from suiri_private.familia_pessoa where perfil_id=pessoa.id and empresa_id=pessoa.empresa_id for update;
        if not coalesce(c.permitido && suiri_private.familia_categorias(),false) then
            return jsonb_build_object('estado','indisponivel');
        end if;
        if p_acao='conferir' then
            return jsonb_build_object('estado',case when v.desafio is null then 'disponivel' else 'vinculado' end,
                'empresa',emp.nome_fantasia,'dia',c.dia,'permitido',c.permitido,
                'preferencia',coalesce(v.preferencia,'{}'));
        end if;
        if v.desafio=p_hash then return jsonb_build_object('estado','vinculado'); end if;
        if v.desafio is not null then raise exception 'Desvincule a conta anterior'; end if;
        campos:=suiri_private.familia_campos(p_dados->'campos',c.permitido);
        if not (campos && suiri_private.familia_categorias())
            or cardinality(campos)<>jsonb_array_length(p_dados->'campos') then
            raise exception 'Confira as permissões'; end if;
        delete from suiri_private.familia_pedidos_usados where criado_em < now()-interval '1 day';
        insert into suiri_private.familia_pedidos_usados(desafio) values(p_hash);
        insert into suiri_private.familia_pessoa(empresa_id,perfil_id,preferencia,autorizado,desafio,conectado_em,destino)
        values(pessoa.empresa_id,pessoa.id,campos,campos,p_hash,now(),left(p_dados->>'destino',80))
        on conflict(empresa_id,perfil_id) do update set preferencia=excluded.preferencia,
            autorizado=excluded.autorizado,desafio=excluded.desafio,conectado_em=excluded.conectado_em,
            destino=excluded.destino where familia_pessoa.desafio is null;
        if not found then raise exception 'Reveja a vinculação existente'; end if;
        return jsonb_build_object('estado','vinculado');
    end if;
    if p_acao='desvincular' then
        update suiri_private.familia_pessoa set preferencia='{}',autorizado='{}',desafio=null,
            conectado_em=null,destino=null where desafio=p_hash;
        return jsonb_build_object('estado','desvinculado');
    end if;
    if p_acao is distinct from 'sincronizar' then raise exception 'Ação inválida'; end if;
    select * into v from suiri_private.familia_pessoa where desafio=p_hash;
    if not found then return jsonb_build_object('estado','sem_vinculo'); end if;
    select p.* into pessoa from public.perfis p join suiri_private.vinculos_empresa a
        on a.usuario_id=p.id and a.empresa_id=p.empresa_id and a.ativo
        where p.id=v.perfil_id and p.empresa_id=v.empresa_id;
    if not found then return jsonb_build_object('estado','sem_vinculo'); end if;
    select * into c from suiri_private.familia_empresa where empresa_id=v.empresa_id;
    campos:=suiri_private.familia_campos(to_jsonb(v.autorizado),c.permitido);
    if not exists (select 1 from suiri_private.catalogo_modulos m
        left join suiri_private.configuracao_modulos cm on cm.modulo=m.codigo and cm.empresa_id=v.empresa_id
        where m.codigo='ranking' and coalesce(cm.habilitado,m.habilitado_por_padrao))
        or exists(select 1 from suiri_private.recompensas_empresa where empresa_id=v.empresa_id and configuracao->>'modo'='ranking') then
        campos:=array_remove(campos,'xp');
    end if;
    desde:=(hoje-89)::timestamp at time zone 'America/Sao_Paulo';
    if not ('retroativo'=any(campos)) then desde:=greatest(desde,v.conectado_em); end if;
    resposta:=jsonb_build_object('versao',1,'estado','vinculado','origem',v.origem,
        'empresa',(select nome_fantasia from public.empresas where id=v.empresa_id),
        'gerado_em',now(),'desde',desde,'hoje',hoje,'campos',campos);
    if campos && array['missoes','tempo','xp'] then
        resposta:=resposta || suiri_private.familia_jornada(pessoa,campos,desde,now());
    end if;
    if 'financeiro'=any(campos) and c.dia is not null then
        resposta:=resposta || jsonb_build_object('financeiro',
            suiri_private.familia_financeiro(pessoa,c,(desde at time zone 'America/Sao_Paulo')::date,hoje));
    end if;
    if 'folgas'=any(campos) then
        resposta:=resposta || jsonb_build_object('folgas',suiri_private.familia_folgas(pessoa,hoje));
    end if;
    if 'contribuicoes'=any(campos) then
        resposta:=resposta || jsonb_build_object('semanas',suiri_private.familia_semanas(pessoa,desde,now()));
    end if;
    return resposta;
end $$;

-- As funções públicas continuam com as permissões originais.
revoke all on function suiri_private.familia_campos(jsonb,text[]),suiri_private.familia_troca(text,text,jsonb)
    from public,anon,authenticated;
revoke all on function suiri_private.familia_preferencias(text,jsonb) from public,anon;
grant execute on function suiri_private.familia_preferencias(text,jsonb) to authenticated;
grant execute on function suiri_private.familia_troca(text,text,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
