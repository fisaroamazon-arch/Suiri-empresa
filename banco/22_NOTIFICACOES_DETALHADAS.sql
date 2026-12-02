-- Aplica depois de 20_MOMENTOS_DE_DESCANSO e 21_NOTIFICACOES_PUSH.
begin;

alter table public.tarefas add column if not exists suiri_finalizado_por uuid;

-- Guarda o autor real no arquivo da execução e preserva quem enviou a tarefa para aprovação.
create or replace function suiri_private.atribuir_finalizacao_tarefa()
returns trigger language plpgsql set search_path = ''
as $$
begin
    if new.status not in ('aguardando_aprovacao','concluida') or new.status is null then
        new.suiri_finalizado_por := null;
    elsif tg_op = 'INSERT' then
        new.suiri_finalizado_por := coalesce(auth.uid(), new.assumido_por);
    elsif old.status = 'aguardando_aprovacao' then
        new.suiri_finalizado_por := coalesce(old.suiri_finalizado_por, old.assumido_por);
    elsif old.status is distinct from new.status or old.hora_fim is distinct from new.hora_fim then
        new.suiri_finalizado_por := coalesce(auth.uid(), new.assumido_por);
    else
        new.suiri_finalizado_por := old.suiri_finalizado_por;
    end if;
    return new;
end
$$;

create or replace trigger suiri_zz_autor_finalizacao
    before insert or update on public.tarefas for each row
    execute function suiri_private.atribuir_finalizacao_tarefa();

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
        or p_categorias is null or cardinality(p_categorias) > 15
        or not p_categorias <@ array['mural','mensagem','vencimento','atraso','pagamento','tarefaInicio','tarefaFim',
            'pontoEntrada','pontoSaida','pontoPausa','pontoRetorno','consumo','revisao','pedido','aprovacao'] then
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

create or replace function suiri_private.push_permite(p public.perfis, tipo text, dados jsonb)
returns boolean language sql stable set search_path = ''
as $$
    select coalesce(case (case when tipo in ('pontoPausa','pontoRetorno') then 'pontoEntrada' else tipo end)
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

-- O contexto vai apenas para a fila privada, com o nome resolvido na mesma empresa.
create or replace function suiri_private.push_contexto(
    empresa_atual text, perfil uuid, tarefa text, instante timestamptz
)
returns jsonb language sql stable set search_path = ''
as $$
    select jsonb_build_object('conteudo', jsonb_strip_nulls(jsonb_build_object(
        'nome', (
            select nullif(left(trim(regexp_replace(p.nome, '[[:space:][:cntrl:]]+', ' ', 'g')), 64), '')
            from public.perfis p where p.id = perfil and p.empresa_id::text = empresa_atual
        ),
        'tarefa', nullif(left(trim(regexp_replace(tarefa, '[[:space:][:cntrl:]]+', ' ', 'g')), 240), ''),
        'horario', to_char(instante at time zone 'America/Sao_Paulo', 'HH24:MI'),
        'instante', instante
    )))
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
    detalhes jsonb := '{}'::jsonb;
    perfil uuid;
    descanso jsonb;
    descanso_anterior jsonb;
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
            detalhes := suiri_private.push_contexto(empresa_atual, (atual->>'assumido_por')::uuid,
                atual->>'titulo', (atual->>'hora_inicio')::timestamptz);
            ref := ref || ':' || (atual->>'hora_inicio');
            campos := array['destinado_a','setor_destino','criado_por','assumido_por','ajudantes'];
        when 'suiri_historico_tarefas' then
            tipo := 'tarefaFim';
            atual := atual->'registro';
            detalhes := suiri_private.push_contexto(empresa_atual,
                coalesce(atual->>'suiri_finalizado_por', atual->>'assumido_por')::uuid,
                atual->>'titulo', new.concluida_em);
            campos := array['destinado_a','setor_destino','criado_por','assumido_por','ajudantes'];
        when 'livro_ponto' then
            perfil := new.perfil_id;
            if new.horario_entrada is not null and anterior->>'horario_entrada' is null then
                perform suiri_private.push_enfileirar(empresa_atual, 'pontoEntrada', ref,
                    jsonb_build_object('perfil_id', perfil)
                    || suiri_private.push_contexto(empresa_atual, perfil, null, new.horario_entrada));
            end if;

            descanso := atual->'suiri_descansos'->-1;
            descanso_anterior := anterior->'suiri_descansos'->-1;
            if new.horario_saida is null and new.status_turno = 'presente' and descanso->>'inicio' is not null then
                if descanso->>'fim' is null and (descanso->>'inicio') is distinct from (descanso_anterior->>'inicio') then
                    perform suiri_private.push_enfileirar(empresa_atual, 'pontoPausa', ref || ':' || (descanso->>'inicio'),
                        jsonb_build_object('perfil_id', perfil)
                        || suiri_private.push_contexto(empresa_atual, perfil, null, (descanso->>'inicio')::timestamptz));
                elsif descanso->>'fim' is not null and descanso_anterior->>'fim' is null
                    and descanso->>'inicio' = descanso_anterior->>'inicio' then
                    perform suiri_private.push_enfileirar(empresa_atual, 'pontoRetorno', ref || ':' || (descanso->>'inicio'),
                        jsonb_build_object('perfil_id', perfil)
                        || suiri_private.push_contexto(empresa_atual, perfil, null, (descanso->>'fim')::timestamptz));
                end if;
            end if;

            if new.horario_saida is null or anterior->>'horario_saida' is not null then return new; end if;
            tipo := 'pontoSaida';
            detalhes := suiri_private.push_contexto(empresa_atual, perfil, null, new.horario_saida);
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
    ) || detalhes);
    return new;
end
$$;

drop function public.suiri_push_reservar_v1();
create or replace function public.suiri_push_reservar_v1()
returns table (id text, reserva uuid, token text, sessao uuid, categoria text, evento text, instante timestamptz, conteudo jsonb)
language sql security definer set search_path = ''
as $$
    with heartbeat as (
        insert into suiri_private.push_estado(unico,consultado_em) values (true, now())
        on conflict (unico) do update set consultado_em = excluded.consultado_em
    ), fila as (
        select d.id, a.token, a.sessao, e.categoria, e.id::text as evento, e.criado_em, e.audiencia->'conteudo' as conteudo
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
    returning d.id::text,d.lease,f.token,f.sessao,f.categoria,f.evento,f.criado_em,f.conteudo
$$;

revoke all on function suiri_private.atribuir_finalizacao_tarefa(),
    suiri_private.push_contexto(text,uuid,text,timestamptz), public.suiri_push_reservar_v1()
    from public, anon, authenticated;
grant execute on function public.suiri_push_reservar_v1() to service_role;

notify pgrst, 'reload schema';
commit;
