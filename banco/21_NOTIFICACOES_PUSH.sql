begin;

create table if not exists suiri_private.push_aparelhos (
    instalacao uuid primary key,
    sessao uuid not null,
    perfil_id uuid not null references public.perfis(id) on delete cascade,
    empresa text not null,
    token text not null unique,
    categorias text[] not null,
    atualizado_em timestamptz not null default now()
);

create table if not exists suiri_private.push_eventos (
    id bigint generated always as identity primary key,
    empresa text not null,
    categoria text not null,
    referencia text not null,
    audiencia jsonb not null,
    criado_em timestamptz not null default now(),
    unique (empresa, categoria, referencia)
);

create table if not exists suiri_private.push_entregas (
    id bigint generated always as identity primary key,
    evento bigint not null references suiri_private.push_eventos on delete cascade,
    instalacao uuid not null references suiri_private.push_aparelhos on delete cascade,
    sessao uuid not null,
    depois_de timestamptz not null default now(),
    tentativas integer not null default 0,
    lease uuid,
    concluido boolean not null default false,
    unique (evento, instalacao)
);

create table if not exists suiri_private.push_estado (
    unico boolean primary key check (unico),
    consultado_em timestamptz not null
);

create index if not exists suiri_push_aparelhos_empresa on suiri_private.push_aparelhos(empresa);
create index if not exists suiri_push_eventos_data on suiri_private.push_eventos(criado_em);
create index if not exists suiri_push_entregas_pendentes on suiri_private.push_entregas(depois_de,id) where not concluido;

alter table suiri_private.push_aparelhos enable row level security;
alter table suiri_private.push_eventos enable row level security;
alter table suiri_private.push_entregas enable row level security;
alter table suiri_private.push_estado enable row level security;
revoke all on suiri_private.push_aparelhos, suiri_private.push_eventos, suiri_private.push_entregas,
    suiri_private.push_estado from public, anon, authenticated;

create or replace function suiri_private.push_registrar(p_instalacao uuid, p_sessao uuid, p_token text, p_categorias text[])
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
    empresa_atual text := suiri_private.empresa();
    usuario uuid := auth.uid();
    pronto boolean := exists (select 1 from suiri_private.push_estado where consultado_em > now() - interval '3 minutes');
begin
    if empresa_atual is null or usuario is null or p_instalacao is null or p_sessao is null then
        raise exception 'Sessão inválida para registrar notificações.' using errcode = '42501';
    end if;
    if exists (
        select 1 from suiri_private.push_aparelhos where instalacao = p_instalacao and perfil_id = usuario
            and empresa = empresa_atual and sessao = p_sessao and token = p_token and categorias = p_categorias
            and atualizado_em > now() - interval '1 day'
    ) then return pronto; end if;
    if p_token is null or length(p_token) not between 24 and 4096 or p_token !~ '^[a-zA-Z0-9:_-]+$'
        or p_categorias is null or cardinality(p_categorias) > 13
        or not p_categorias <@ array['mural','mensagem','vencimento','atraso','pagamento','tarefaInicio','tarefaFim',
            'pontoEntrada','pontoSaida','consumo','revisao','pedido','aprovacao'] then
        raise exception 'Configuração de notificações inválida.' using errcode = '22023';
    end if;
    -- Uma reinstalação pode manter o token durante a rotação do identificador local.
    perform pg_advisory_xact_lock(hashtextextended(p_token, 0));
    delete from suiri_private.push_aparelhos a where a.token = p_token and a.instalacao <> p_instalacao;
    insert into suiri_private.push_aparelhos as a(instalacao, sessao, perfil_id, empresa, token, categorias)
    values (p_instalacao, p_sessao, usuario, empresa_atual, p_token, p_categorias)
    on conflict (instalacao) do update set sessao = excluded.sessao, perfil_id = excluded.perfil_id,
        empresa = excluded.empresa, token = excluded.token, categorias = excluded.categorias, atualizado_em = now()
    where a.token = excluded.token or (a.perfil_id = usuario and a.sessao = excluded.sessao);
    if not found then
        raise exception 'Reative as notificações neste aparelho.' using errcode = '42501';
    end if;
    return pronto;
end
$$;

create or replace function public.suiri_push_registrar_v1(p_instalacao uuid, p_sessao uuid, p_token text, p_categorias text[])
returns boolean language sql security invoker set search_path = ''
as $$ select suiri_private.push_registrar(p_instalacao, p_sessao, p_token, p_categorias) $$;

create or replace function suiri_private.push_desativar(p_instalacao uuid, p_sessao uuid)
returns void language sql security definer set search_path = ''
as $$
    delete from suiri_private.push_aparelhos
    where instalacao = p_instalacao and perfil_id = auth.uid() and sessao = p_sessao
$$;

create or replace function public.suiri_push_desativar_v1(p_instalacao uuid, p_sessao uuid)
returns void language sql security invoker set search_path = ''
as $$ select suiri_private.push_desativar(p_instalacao, p_sessao) $$;

revoke all on function suiri_private.push_registrar(uuid,uuid,text,text[]), suiri_private.push_desativar(uuid,uuid),
    public.suiri_push_registrar_v1(uuid,uuid,text,text[]), public.suiri_push_desativar_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function suiri_private.push_registrar(uuid,uuid,text,text[]), suiri_private.push_desativar(uuid,uuid),
    public.suiri_push_registrar_v1(uuid,uuid,text,text[]), public.suiri_push_desativar_v1(uuid,uuid) to authenticated;

-- Replica as condições da central e das políticas de leitura. Não inclui conteúdo do aviso no push.
create or replace function suiri_private.push_permite(p public.perfis, tipo text, dados jsonb)
returns boolean language sql stable set search_path = ''
as $$
    select coalesce(case tipo
        when 'mensagem' then p.id::text = dados->>'destinado_a'
        when 'mural' then coalesce(dados->>'setor_destino', '') in ('', 'todos', p.setor)
            or gestao or permissoes ? 'avisos'
        when 'aprovacao' then gestao and (dados->>'destinado_a' is null or p.id::text = dados->>'destinado_a')
        when 'revisao' then case when dados->>'status' = 'pendente' then gestao else p.id::text = dados->>'perfil_id' end
        when 'consumo' then p.id::text = dados->>'perfil_id' or p.is_admin or permissoes ?| array['financeiro','relatorios']
        when 'pontoEntrada' then p.id::text = dados->>'perfil_id' or p.is_admin or permissoes ?| array['ponto','inspecao','financeiro','relatorios']
        when 'pontoSaida' then p.id::text = dados->>'perfil_id' or p.is_admin or permissoes ?| array['ponto','inspecao','financeiro','relatorios']
        when 'pedido' then p.id::text = dados->>'criado_por' or p.is_admin or permissoes ?| array['compras','gestao']
        when 'atraso' then p.is_admin or permissoes ?| array['contas','gestao']
        when 'vencimento' then p.is_admin or permissoes ?| array['contas','gestao']
        when 'pagamento' then p.is_admin or permissoes ?| array['contas','gestao']
        when 'tarefaInicio' then tarefa
        when 'tarefaFim' then tarefa
        else false end, false)
    from lateral (
        select p.is_admin or p.is_socio or p.is_gerente as gestao,
            (case when p.is_socio then coalesce(to_jsonb(p.permissoes_socio), '[]') else '[]' end)
            || (case when p.is_gerente then coalesce(to_jsonb(p.permissoes_gerente), '[]') else '[]' end) as permissoes
    ) acesso
    cross join lateral (
        select gestao or permissoes ?| array['tarefas','inspecao'] or p.id::text in (
            dados->>'destinado_a', dados->>'criado_por', dados->>'assumido_por')
            or coalesce(dados->'ajudantes', '[]') ? p.id::text
            or (dados->>'destinado_a' is null and coalesce(dados->>'setor_destinado', '') in ('','todos',p.setor)) as tarefa
    ) escopo
$$;

create or replace function suiri_private.push_enfileirar(empresa_atual text, tipo text, ref text, dados jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare evento_id bigint;
begin
    if empresa_atual is null or ref is null or not exists (
        select 1 from suiri_private.push_aparelhos a where a.empresa = empresa_atual
            and tipo = any(a.categorias) and a.atualizado_em >= now() - interval '60 days'
    ) then return; end if;

    insert into suiri_private.push_eventos(empresa,categoria,referencia,audiencia)
    values (empresa_atual,tipo,ref,dados)
    on conflict (empresa,categoria,referencia) do nothing returning id into evento_id;

    if evento_id is null then return; end if;
    insert into suiri_private.push_entregas(evento,instalacao,sessao)
    select evento_id,a.instalacao,a.sessao
    from suiri_private.push_aparelhos a
    join public.perfis p on p.id = a.perfil_id and p.empresa_id::text = a.empresa
    join suiri_private.vinculos_empresa v on v.usuario_id = p.id and v.empresa_id = p.empresa_id and v.ativo
    where a.empresa = empresa_atual and tipo = any(a.categorias)
        and a.atualizado_em >= now() - interval '60 days' and suiri_private.push_permite(p,tipo,dados);
end
$$;

create or replace function suiri_private.push_ao_gravar()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    atual jsonb := to_jsonb(new);
    anterior jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
    empresa_atual text := atual->>'empresa_id';
    ref text := atual->>'id';
    tipo text;
    campos text[];
begin
    case tg_table_name
        when 'avisos' then
            tipo := case when atual->>'tarefa_autonoma_id' is not null or atual->>'ponto_freelance_id' is not null then 'aprovacao'
                when atual->>'destinado_a' is not null then 'mensagem' else 'mural' end;
            campos := array['destinado_a','setor_destino'];
        when 'tarefas' then
            if atual->>'hora_inicio' is null or atual->>'status' <> 'em_andamento'
                or atual->>'hora_inicio' is not distinct from anterior->>'hora_inicio' then return new; end if;
            tipo := 'tarefaInicio';
            ref := ref || ':' || (atual->>'hora_inicio');
            campos := array['destinado_a','setor_destino','criado_por','assumido_por','ajudantes'];
        when 'suiri_historico_tarefas' then
            tipo := 'tarefaFim';
            atual := atual->'registro';
            campos := array['destinado_a','setor_destino','criado_por','assumido_por','ajudantes'];
        when 'livro_ponto' then
            if atual->>'horario_entrada' is not null and atual->>'horario_entrada' is distinct from anterior->>'horario_entrada'
                and anterior->>'horario_entrada' is null then
                perform suiri_private.push_enfileirar(empresa_atual,'pontoEntrada',ref,jsonb_build_object('perfil_id',atual->>'perfil_id'));
            end if;
            if atual->>'horario_saida' is null or anterior->>'horario_saida' is not null then return new; end if;
            tipo := 'pontoSaida';
            campos := array['perfil_id'];
        when 'itens_comprados' then
            tipo := 'consumo';
            campos := array['perfil_id'];
        when 'suiri_consumo_revisao' then
            if atual->>'status' is not distinct from anterior->>'status' then return new; end if;
            tipo := 'revisao';
            ref := ref || ':' || (atual->>'status');
            campos := array['perfil_id','status'];
        when 'pedidos_compra' then
            if atual->>'status' is not distinct from anterior->>'status' and tg_op = 'UPDATE' then return new; end if;
            tipo := 'pedido';
            ref := ref || ':' || coalesce(atual->>'status','pendente');
            campos := array['criado_por'];
        when 'contas_pagar' then
            if atual->>'status' is distinct from 'pago' or anterior->>'status' = 'pago' then return new; end if;
            tipo := 'pagamento';
            ref := ref || ':' || coalesce(atual->>'data_pagamento','pago');
            campos := array[]::text[];
        else return new;
    end case;
    perform suiri_private.push_enfileirar(empresa_atual,tipo,ref,(
        select coalesce(jsonb_object_agg(key,value),'{}') from jsonb_each(atual) where key = any(campos)
    ));
    return new;
end
$$;

create or replace trigger suiri_push_avisos after insert on public.avisos for each row execute function suiri_private.push_ao_gravar();
create or replace trigger suiri_push_tarefas after insert or update on public.tarefas for each row execute function suiri_private.push_ao_gravar();
create or replace trigger suiri_push_tarefas_hist after insert on public.suiri_historico_tarefas for each row execute function suiri_private.push_ao_gravar();
create or replace trigger suiri_push_ponto after insert or update on public.livro_ponto for each row execute function suiri_private.push_ao_gravar();
create or replace trigger suiri_push_consumo after insert on public.itens_comprados for each row execute function suiri_private.push_ao_gravar();
create or replace trigger suiri_push_revisao after insert or update on public.suiri_consumo_revisao for each row execute function suiri_private.push_ao_gravar();
create or replace trigger suiri_push_pedidos after insert or update on public.pedidos_compra for each row execute function suiri_private.push_ao_gravar();
create or replace trigger suiri_push_pagamento after insert or update on public.contas_pagar for each row execute function suiri_private.push_ao_gravar();

create or replace function public.suiri_push_lembretes_v1()
returns void language plpgsql security definer set search_path = ''
as $$
declare
    hoje date := (now() at time zone 'America/Sao_Paulo')::date;
    conta record;
begin
    delete from suiri_private.push_eventos where criado_em < now() - interval '14 days';
    delete from suiri_private.push_aparelhos where atualizado_em < now() - interval '60 days';
    for conta in select c.id, c.empresa_id, c.data_vencimento from public.contas_pagar c
        where c.status = 'pendente' and c.data_vencimento between hoje - 1 and hoje + 3
            and exists(select 1 from suiri_private.push_aparelhos a where a.empresa = c.empresa_id::text)
    loop
        perform suiri_private.push_enfileirar(conta.empresa_id::text,
            case when conta.data_vencimento < hoje then 'atraso' else 'vencimento' end,
            conta.id::text || ':' || conta.data_vencimento::text || case when conta.data_vencimento = hoje then ':hoje' else '' end,
            '{}'::jsonb);
    end loop;
end
$$;

create or replace function public.suiri_push_reservar_v1()
returns table (id text, reserva uuid, token text, sessao uuid, categoria text, evento text, instante timestamptz)
language sql security definer set search_path = ''
as $$
    with heartbeat as (
        insert into suiri_private.push_estado(unico,consultado_em) values (true, now())
        on conflict (unico) do update set consultado_em = excluded.consultado_em
    ), fila as (
        select d.id, a.token, a.sessao, e.categoria, e.id::text as evento, e.criado_em
        from suiri_private.push_entregas d
        join suiri_private.push_eventos e on e.id = d.evento
        join suiri_private.push_aparelhos a on a.instalacao = d.instalacao and a.sessao = d.sessao and a.empresa = e.empresa
        join public.perfis p on p.id = a.perfil_id and p.empresa_id::text = a.empresa
        join suiri_private.vinculos_empresa v on v.usuario_id = p.id and v.empresa_id = p.empresa_id and v.ativo
        where not d.concluido and d.depois_de <= now() and d.tentativas < 6
            and e.criado_em >= now() - interval '1 day' and e.categoria = any(a.categorias)
            and suiri_private.push_permite(p,e.categoria,e.audiencia)
        order by d.depois_de,d.id
        limit 40 for update of d skip locked
    )
    update suiri_private.push_entregas d set tentativas = d.tentativas + 1,
        lease = gen_random_uuid(), depois_de = now() + make_interval(mins => (2 ^ (d.tentativas + 1))::integer)
    from fila f where d.id = f.id
    returning d.id::text,d.lease,f.token,f.sessao,f.categoria,f.evento,f.criado_em
$$;

create or replace function public.suiri_push_confirmar_v1(p_id bigint, p_reserva uuid, p_resultado text, p_token text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
    if p_resultado not in ('enviado','expirado','repetir','rejeitado') or p_resultado is null then return; end if;
    if p_resultado = 'expirado' then
        delete from suiri_private.push_aparelhos a using suiri_private.push_entregas d
        where d.id = p_id and d.lease = p_reserva and a.instalacao = d.instalacao and a.sessao = d.sessao and a.token = p_token;
    end if;
    update suiri_private.push_entregas d set concluido = p_resultado <> 'repetir', lease = null
        where d.id = p_id and d.lease = p_reserva;
end
$$;

revoke all on function suiri_private.push_permite(public.perfis,text,jsonb), suiri_private.push_enfileirar(text,text,text,jsonb),
    suiri_private.push_ao_gravar(), public.suiri_push_lembretes_v1(), public.suiri_push_reservar_v1(),
    public.suiri_push_confirmar_v1(bigint,uuid,text,text) from public, anon, authenticated;
grant execute on function public.suiri_push_lembretes_v1(), public.suiri_push_reservar_v1(),
    public.suiri_push_confirmar_v1(bigint,uuid,text,text) to service_role;

notify pgrst, 'reload schema';
commit;
