begin;

create or replace function suiri_private.agendar_teste_push(p_instalacao uuid,p_sessao uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
    usuario uuid := auth.uid();
    empresa_atual text := suiri_private.empresa();
    evento_id bigint;
    disparo timestamptz := now() + interval '30 seconds';
begin
    if usuario is null or empresa_atual is null then
        raise exception 'Entre na sua conta para testar o push.' using errcode = '42501';
    end if;
    perform 1 from suiri_private.push_aparelhos a
        where a.instalacao = p_instalacao and a.sessao = p_sessao
            and a.perfil_id = usuario and a.empresa = empresa_atual for update;
    if not found then
        raise exception 'O aparelho ainda não está registrado para receber push.' using errcode = '42501';
    end if;
    if not exists (select 1 from suiri_private.push_estado where consultado_em > now() - interval '3 minutes') then
        raise exception 'O serviço de envio em segundo plano está indisponível.' using errcode = '55000';
    end if;
    if exists (select 1 from suiri_private.push_eventos e
        where e.empresa = empresa_atual and e.categoria = 'teste'
            and e.audiencia->>'perfil' = usuario::text
            and e.audiencia->>'instalacao' = p_instalacao::text
            and e.criado_em > now() - interval '1 minute') then
        raise exception 'Aguarde um minuto antes de solicitar outro teste.' using errcode = '22023';
    end if;
    insert into suiri_private.push_eventos(empresa,categoria,referencia,audiencia)
        values (empresa_atual,'teste',gen_random_uuid()::text,
            jsonb_build_object('perfil',usuario,'instalacao',p_instalacao)) returning id into evento_id;
    insert into suiri_private.push_entregas(evento,instalacao,sessao,depois_de)
        values (evento_id,p_instalacao,p_sessao,disparo);
    return disparo;
end
$$;

create or replace function public.suiri_agendar_teste_push_v1(p_instalacao uuid,p_sessao uuid)
returns timestamptz language sql security invoker set search_path = '' as $$
    select suiri_private.agendar_teste_push(p_instalacao,p_sessao)
$$;

revoke all on function suiri_private.agendar_teste_push(uuid,uuid), public.suiri_agendar_teste_push_v1(uuid,uuid)
    from public, anon, authenticated;
grant execute on function suiri_private.agendar_teste_push(uuid,uuid), public.suiri_agendar_teste_push_v1(uuid,uuid)
    to authenticated;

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
            and e.criado_em >= now() - interval '1 day'
            and (
                (e.categoria = 'teste' and e.criado_em > now() - interval '2 minutes'
                    and e.audiencia->>'perfil' = a.perfil_id::text
                    and e.audiencia->>'instalacao' = a.instalacao::text)
                or (e.categoria <> 'teste' and e.categoria = any(a.categorias)
                    and suiri_private.push_permite(p,e.categoria,e.audiencia))
            )
        order by d.depois_de,d.id
        limit 40 for update of d skip locked
    )
    update suiri_private.push_entregas d set tentativas = d.tentativas + 1,
        lease = gen_random_uuid(), depois_de = now() + make_interval(mins => (2 ^ (d.tentativas + 1))::integer)
    from fila f where d.id = f.id
    returning d.id::text,d.lease,f.token,f.sessao,f.categoria,f.evento,f.criado_em,f.conteudo
$$;

-- Roda apenas quando existe um teste pronto, sem alterar o cron normal de avisos.
do $$
begin
    if to_regclass('cron.job') is not null and to_regclass('vault.decrypted_secrets') is not null
        and to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
        perform cron.schedule('suiri-push-testes','5 seconds',$job$
            select net.http_post(
                url := (select decrypted_secret from vault.decrypted_secrets where name = 'suiri_push_url' limit 1),
                headers := jsonb_build_object('x-suiri-worker',
                    (select decrypted_secret from vault.decrypted_secrets where name = 'suiri_push_worker' limit 1)),
                body := '{}'::jsonb, timeout_milliseconds := 60000
            ) where exists (
                select 1 from suiri_private.push_entregas d
                join suiri_private.push_eventos e on e.id = d.evento
                join suiri_private.push_aparelhos a on a.instalacao = d.instalacao and a.sessao = d.sessao
                where e.categoria = 'teste' and e.criado_em > now() - interval '2 minutes'
                    and not d.concluido and d.depois_de <= now() and d.tentativas < 6
            ) and (select count(distinct name) = 2 from vault.decrypted_secrets
                where name in ('suiri_push_url','suiri_push_worker'));
        $job$);
    end if;
end
$$;

notify pgrst, 'reload schema';
commit;
