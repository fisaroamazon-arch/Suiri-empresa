-- Suíri Empresa. Aplicar depois das atualizações 11, 19, 25, 30, 34 e 37.
-- Nenhum vínculo ou compartilhamento é criado pela instalação.
begin;
do $$
declare tipo text := (select format_type(atttypid,atttypmod) from pg_attribute
    where attrelid='public.empresas'::regclass and attname='id');
begin
    if tipo is null or tipo not in ('integer','bigint','uuid') then raise exception 'ID de empresa inválido'; end if;
    execute format('create table if not exists suiri_private.familia_empresa (
        empresa_id %s primary key references public.empresas(id) on delete cascade,
        permitido text[] not null, dia integer check (dia between 1 and 31),
        seguinte boolean not null default true
    )',tipo);
    execute format('create table if not exists suiri_private.familia_pessoa (
        empresa_id %s not null, perfil_id uuid not null,
        origem uuid unique not null default gen_random_uuid(),
        preferencia text[] not null, autorizado text[] not null default array[]::text[],
        desafio text unique, conectado_em timestamptz, destino text,
        primary key(empresa_id,perfil_id),
        foreign key(perfil_id,empresa_id) references suiri_private.vinculos_empresa(usuario_id,empresa_id) on delete cascade
    )',tipo);
end $$;
alter table suiri_private.familia_empresa enable row level security;
alter table suiri_private.familia_pessoa enable row level security;
revoke all on suiri_private.familia_empresa,suiri_private.familia_pessoa from public,anon,authenticated;

-- A data prevista permanece fixa mesmo se o dia padrão da empresa mudar.
create table if not exists suiri_private.familia_folha (
    fechamento uuid primary key references suiri_private.fechamentos_pagamento(id) on delete cascade,
    vencimento date not null
);
alter table suiri_private.familia_folha enable row level security;
revoke all on suiri_private.familia_folha from public,anon,authenticated;
-- Impede reuso do mesmo pedido durante os dez minutos da autorização web.
create table if not exists suiri_private.familia_pedidos_usados (
    desafio text primary key, criado_em timestamptz not null default now()
);
alter table suiri_private.familia_pedidos_usados enable row level security;
revoke all on suiri_private.familia_pedidos_usados from public,anon,authenticated;

create or replace function suiri_private.familia_data(mes date,dia integer,seguinte boolean)
returns date language sql immutable strict set search_path='' as $$
    select least(inicio + (dia-1), (inicio + interval '1 month')::date - 1)
    from (select (date_trunc('month',mes::timestamp) + case when seguinte then interval '1 month'
        else interval '0' end)::date inicio) m
$$;
create or replace function suiri_private.familia_guardar_data()
returns trigger language plpgsql security definer set search_path='' as $$
begin
    insert into suiri_private.familia_folha(fechamento,vencimento)
    select new.id, suiri_private.familia_data(new.fim,c.dia,c.seguinte)
        from suiri_private.familia_empresa c where c.empresa_id::text=new.empresa and c.dia is not null
        on conflict do nothing;
    return new;
end $$;
create or replace trigger familia_guardar_data after insert on suiri_private.fechamentos_pagamento
    for each row execute function suiri_private.familia_guardar_data();

create or replace function suiri_private.familia_inativar()
returns trigger language plpgsql security definer set search_path='' as $$
begin
    -- Uma readmissão nunca restaura a permissão anterior.
    update suiri_private.familia_pessoa set preferencia='{}',autorizado='{}',desafio=null,
        conectado_em=null,destino=null where empresa_id=new.empresa_id and perfil_id=new.usuario_id;
    return new;
end $$;
create or replace trigger familia_inativar after update of ativo on suiri_private.vinculos_empresa
    for each row when (new.ativo is not true) execute function suiri_private.familia_inativar();

create or replace function suiri_private.familia_campos(p_escolha jsonb,p_limite text[])
returns text[] language sql immutable set search_path='' as $$
    select array(select campo from unnest(array['missoes','tempo','xp','financeiro','folgas','retroativo','estatisticas']) campo
        where campo = any(p_limite) and jsonb_typeof(p_escolha)='array' and p_escolha ? campo)
$$;
create or replace function suiri_private.familia_preferencias(p_acao text,p_dados jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
    eu uuid := auth.uid();
    emp public.empresas.id%type;
    admin boolean;
    opcoes constant text[] := array['missoes','tempo','xp','financeiro','folgas','retroativo','estatisticas'];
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
            where empresa_id=emp and not (autorizado && opcoes[1:5]);
    elsif p_acao='pessoal' or p_acao='desvincular' then
        select * into c from suiri_private.familia_empresa where empresa_id=emp for share;
        selecao:=case when p_acao='desvincular' then '{}'::text[]
            else suiri_private.familia_campos(p_dados->'campos',c.permitido) end;
        if not (selecao && opcoes[1:5]) then selecao:='{}'; end if;
        insert into suiri_private.familia_pessoa(empresa_id,perfil_id,preferencia) values(emp,eu,selecao)
        on conflict(empresa_id,perfil_id) do update set preferencia=excluded.preferencia,
            autorizado=suiri_private.familia_campos(to_jsonb(familia_pessoa.autorizado),selecao);
        update suiri_private.familia_pessoa set desafio=null,destino=null,conectado_em=null,autorizado='{}'
            where empresa_id=emp and perfil_id=eu and not (autorizado && opcoes[1:5]);
    elsif p_acao is distinct from 'consultar' then raise exception 'Ação inválida';
    end if;
    select * into c from suiri_private.familia_empresa where empresa_id=emp;
    select * into v from suiri_private.familia_pessoa where empresa_id=emp and perfil_id=eu;
    return jsonb_build_object('admin',coalesce(admin,false),'dia',c.dia,'seguinte',coalesce(c.seguinte,true),
        'permitido',coalesce(c.permitido,'{}'),'preferencia',coalesce(v.preferencia,'{}'),
        'autorizado',coalesce(v.autorizado,'{}'),'conectado_em',v.conectado_em,'destino',v.destino);
end $$;
create or replace function public.suiri_familia_preferencias_v1(p_acao text default 'consultar',p_dados jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
    select suiri_private.familia_preferencias(p_acao,p_dados)
$$;
revoke all on function suiri_private.familia_preferencias(text,jsonb),public.suiri_familia_preferencias_v1(text,jsonb)
    from public,anon,authenticated;
grant execute on function suiri_private.familia_preferencias(text,jsonb),public.suiri_familia_preferencias_v1(text,jsonb)
    to authenticated;

-- O fechamento é a fonte final. Um item tem a mesma chave antes e depois da baixa.
-- Usamos centavos e omitimos dados de colegas, observações livres e credenciais.
create or replace function suiri_private.familia_financeiro(
    pessoa public.perfis, cfg suiri_private.familia_empresa, desde date, hoje date
) returns jsonb language sql stable set search_path='' as $$
with fechados as (
    select f.id, f.inicio, f.fim, f.resumo, f.conta_id is not null as pago,
        coalesce(d.vencimento,(f.fechado_em at time zone 'America/Sao_Paulo')::date) as data
    from suiri_private.fechamentos_pagamento f
    left join suiri_private.familia_folha d on d.fechamento=f.id
    where f.empresa=pessoa.empresa_id::text and f.perfil_id=pessoa.id
), previstos as (
    select 'vale' tipo, v.id::text item, v.data_vale dia, v.valor valor
    from public.vales v where v.empresa_id=pessoa.empresa_id and v.perfil_id=pessoa.id
        and v.pago is not true and v.suiri_fechamento_pagamento is null
        and v.data_vale between desde and hoje
    union all
    select 'consumo', i.id::text, i.data_compra, i.valor_final
    from public.itens_comprados i where i.empresa_id=pessoa.empresa_id and i.perfil_id=pessoa.id
        and i.suiri_fechamento_pagamento is null and i.data_compra between desde and hoje
), debitos as (
    select p.tipo,p.item,p.dia,round(p.valor*100)::bigint valor,null::uuid fechamento,
        case when venc.data<p.dia then suiri_private.familia_data(p.dia,cfg.dia,true)
            else venc.data end data
    from previstos p
    cross join lateral (select suiri_private.familia_data(p.dia,cfg.dia,cfg.seguinte) data) venc
    union all
    select t.tipo,i->>'id',(i->>'data')::date,round((i->>'valor')::numeric*100)::bigint,f.id,f.data
    from fechados f cross join (values('vale','vales'),('consumo','consumos')) t(tipo,chave)
    cross join lateral jsonb_array_elements(f.resumo->t.chave) i
    where f.data>=desde
)
select jsonb_build_object(
    'dia',cfg.dia,'mes_seguinte',cfg.seguinte,
    'renda_fixa_centavos',case when coalesce(pessoa.tipo_contrato,'fixo')='fixo' and pessoa.salario_base>0
        then round(pessoa.salario_base*100)::bigint end,
    'folhas',coalesce((select jsonb_agg(jsonb_build_object(
        'id',id,'inicio',inicio,'fim',fim,'data',data,'pago',pago,
        'bruto_centavos',round((resumo->>'bruto')::numeric*100)::bigint,
        'liquido_centavos',round((resumo->>'liquido')::numeric*100)::bigint)
        order by data,id) from fechados where data>=desde),'[]'::jsonb),
    'debitos',coalesce((select jsonb_agg(jsonb_build_object(
        'id',tipo||':'||item,'tipo',tipo,'origem',dia,'data',data,
        'valor_centavos',valor,'fechamento',fechamento) order by data,tipo,item)
        from debitos),'[]'::jsonb))
$$;

create or replace function suiri_private.familia_folgas(pessoa public.perfis,hoje date)
returns jsonb language sql stable set search_path='' as $$
with dias as (select hoje+n dia from generate_series(0,30) n),
presenca as (
    select data_registro dia,bool_and(status_turno is not distinct from 'folga') folga
    from public.livro_ponto where perfil_id=pessoa.id and empresa_id=pessoa.empresa_id
      and data_registro between hoje and hoje+30 group by data_registro
)
select coalesce(jsonb_agg(d.dia order by d.dia),'[]'::jsonb)
from dias d left join presenca p using(dia)
where coalesce(p.folga, coalesce(pessoa.tipo_contrato,'fixo')='fixo'
    and (to_jsonb(pessoa.dias_folga_semana) ? extract(dow from d.dia)::int::text
         or to_jsonb(pessoa.dias_folga_semana) @> jsonb_build_array(extract(dow from d.dia)::int)))
    and not exists (select 1 from public.livro_ponto l where l.perfil_id=pessoa.id
        and l.empresa_id=pessoa.empresa_id and l.status_turno in ('presente','diaria_aprovada')
        and l.horario_entrada < ((d.dia+1)::timestamp at time zone 'America/Sao_Paulo')
        and coalesce(l.horario_saida,now()) > (d.dia::timestamp at time zone 'America/Sao_Paulo'))
$$;

-- A chave de execução separa repetições. A união dos intervalos impede XP duplicado.
create or replace function suiri_private.familia_jornada(
    pessoa public.perfis, campos text[], desde timestamptz, ate timestamptz
) returns jsonb language sql stable set search_path='' as $$
with historico as (
    select h.concluida_em,h.registro r,coalesce(nullif(h.registro->>'suiri_execucao_pontos',''),h.id::text) chave
    from public.suiri_historico_tarefas h
    where h.empresa_id=pessoa.empresa_id and h.concluida_em>=desde and h.concluida_em<=ate
        and (h.registro->>'assumido_por'=pessoa.id::text or (h.registro->'ajudantes') ? pessoa.id::text
            or h.registro->>'suiri_finalizado_por'=pessoa.id::text)
), concluidas as (
    select distinct on (chave) * from historico order by chave,concluida_em desc
), turno as (
    select greatest(p.horario_entrada,desde) inicio,least(coalesce(p.horario_saida,ate),ate) fim,p.suiri_descansos
    from public.livro_ponto p where p.perfil_id=pessoa.id and p.empresa_id=pessoa.empresa_id
      and p.horario_entrada<ate and (p.horario_saida is null or p.horario_saida>desde)
      and p.status_turno in ('presente','diaria_aprovada')
), pausas as (
    select greatest(t.inicio,(d->>'inicio')::timestamptz) inicio,least(t.fim,(d->>'fim')::timestamptz) fim
    from turno t cross join lateral jsonb_array_elements(t.suiri_descansos) d where d->>'inicio' is not null
), faixas as (
    select coalesce((select range_agg(tstzrange(inicio,fim,'[)')) from turno where inicio<fim),'{}') expediente,
        coalesce((select range_agg(tstzrange(inicio,fim,'[)')) from pausas where inicio<fim),'{}') descanso
), atividade as (
    select a.execucao::text chave,range_agg(tstzrange(greatest(a.inicio,desde),least(a.fim,ate),'[)')) periodos
    from suiri_private.atividade_pontos a join concluidas c on a.execucao::text=c.chave
    where a.empresa_id=pessoa.empresa_id and a.perfil_id=pessoa.id and a.inicio<ate and a.fim>desde
    group by a.execucao
), jornada as (
    select coalesce((select range_agg(periodos) from atividade),'{}') - f.descanso atividade,
        f.expediente, v.taxa_atual_desde taxa
    from faixas f cross join suiri_private.vigencia_pontos_jornada v where v.unica
), dias as (
    select d::date dia, tstzmultirange(tstzrange(d at time zone 'America/Sao_Paulo',
        (d+interval '1 day') at time zone 'America/Sao_Paulo','[)')) faixa
    from generate_series(date_trunc('day',desde at time zone 'America/Sao_Paulo'),
        date_trunc('day',ate at time zone 'America/Sao_Paulo'),interval '1 day') d
), resumo as (
    select dia,suiri_private.segundos_faixas(j.atividade * d.faixa) ativos,
        j.atividade * j.expediente * d.faixa xp, j.taxa
    from dias d cross join jornada j
), pontos as (
    select dia,ativos,
        round(suiri_private.segundos_faixas(xp * tstzmultirange(tstzrange(null,taxa,'[)')))*3000/3600.0
            + suiri_private.segundos_faixas(xp * tstzmultirange(tstzrange(taxa,null,'[)'))))::bigint centesimos
    from resumo where ativos>0
), lista as (
    select c.concluida_em, jsonb_strip_nulls(jsonb_build_object(
        'id',c.chave,'titulo',left(c.r->>'titulo',240),'fim',c.concluida_em,
        'papel',case when c.r->>'assumido_por'=pessoa.id::text then 'responsavel'
            when (c.r->'ajudantes') ? pessoa.id::text then 'ajudante' else 'finalizou' end,
        'segundos',case when 'tempo'=any(campos) and a.periodos is not null then
            suiri_private.segundos_faixas(a.periodos - f.descanso) end,
        'subtarefas',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'titulo',left(s->>'texto',240),'opcional',s->'opcional'='true'::jsonb,
            'fim',s->>'concluido_em','segundos',case when 'tempo'=any(campos)
              and jsonb_typeof(s->'duracao_segundos')='number' then s->'duracao_segundos' end)) order by pos)
            from jsonb_array_elements(case when jsonb_typeof(c.r->'subitens')='array' then c.r->'subitens' else '[]' end)
                with ordinality itens(s,pos)
            where s->'concluido'='true'::jsonb and (s->>'feito_por'=pessoa.id::text
              or (s->>'feito_por' is null and c.r->>'assumido_por'=pessoa.id::text
                and coalesce(c.r->'ajudantes','[]'::jsonb) in ('[]'::jsonb,'null'::jsonb)))),'[]'::jsonb))) item
    from concluidas c left join atividade a using(chave) cross join faixas f where 'missoes'=any(campos)
)
select jsonb_strip_nulls(jsonb_build_object(
    'missoes',case when 'missoes'=any(campos) then
        coalesce((select jsonb_agg(item order by concluida_em desc,item->>'id') from lista),'[]') end,
    'dias',case when campos && array['tempo','xp'] then
        coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('dia',dia,
        'segundos',case when 'tempo'=any(campos) then ativos end,
        'xp_centesimos',case when 'xp'=any(campos) then centesimos end)) order by dia) from pontos),'[]') end))
$$;


-- Entrada exclusiva da função de servidor. A chave original permanece no servidor do Família.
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
        if not coalesce(c.permitido && array['missoes','tempo','xp','financeiro','folgas'],false) then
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
        if not (campos && array['missoes','tempo','xp','financeiro','folgas'])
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
    return resposta;
end $$;

create or replace function public.suiri_familia_troca_v1(p_acao text,p_hash text,p_dados jsonb)
returns jsonb language sql security invoker set search_path='' as $$
    select suiri_private.familia_troca(p_acao,p_hash,p_dados)
$$;
revoke all on function suiri_private.familia_data(date,integer,boolean),
    suiri_private.familia_guardar_data(),suiri_private.familia_inativar(),
    suiri_private.familia_campos(jsonb,text[]),
    suiri_private.familia_financeiro(public.perfis,suiri_private.familia_empresa,date,date),
    suiri_private.familia_folgas(public.perfis,date),
    suiri_private.familia_jornada(public.perfis,text[],timestamptz,timestamptz),
    suiri_private.familia_troca(text,text,jsonb),public.suiri_familia_troca_v1(text,text,jsonb)
    from public,anon,authenticated;
grant usage on schema suiri_private to service_role;
grant execute on function suiri_private.familia_troca(text,text,jsonb),
    public.suiri_familia_troca_v1(text,text,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
