begin;

alter table public.livro_ponto
    add column if not exists suiri_descansos jsonb not null default '[]'::jsonb;

create or replace function suiri_private.proteger_descansos()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
    if tg_op = 'INSERT' then
        if new.suiri_descansos <> '[]'::jsonb then
            raise exception 'Registre o descanso pelos controles do turno.' using errcode = '42501';
        end if;
        return new;
    end if;

    if current_user in ('anon', 'authenticated') and new.suiri_descansos is distinct from old.suiri_descansos then
        raise exception 'Registre o descanso pelos controles do turno.' using errcode = '42501';
    end if;
    if old.suiri_descansos->-1->>'inicio' is not null and old.suiri_descansos->-1->>'fim' is null
        and (new.horario_saida is not null or new.status_turno is distinct from 'presente') then
        new.suiri_descansos := jsonb_set(old.suiri_descansos, '{-1,fim}',
            to_jsonb(greatest((old.suiri_descansos->-1->>'inicio')::timestamptz,
                coalesce(new.horario_saida, clock_timestamp()))));
    end if;
    return new;
end
$$;

-- Executa depois das verificações do ponto e antes de gravar o encerramento.
create or replace trigger suiri_zz_proteger_descansos
    before insert or update on public.livro_ponto for each row
    execute function suiri_private.proteger_descansos();

create or replace function suiri_private.registrar_descanso(p_turno uuid, p_iniciar boolean, p_quantidade integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
    usuario uuid := auth.uid();
    empresa text := suiri_private.empresa();
    turno public.livro_ponto;
    descansos jsonb;
    agora timestamptz;
    anterior text := current_setting('suiri.interno', true);
begin
    if usuario is null or empresa is null then
        raise exception 'Entre na conta da empresa para registrar o descanso.' using errcode = '42501';
    end if;
    if p_iniciar is null or p_quantidade is null then
        raise exception 'Informe a ação e o estado do turno.' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended('suiri-descanso:' || usuario::text, 0));
    select * into turno from public.livro_ponto p
    where p.id = p_turno and p.perfil_id = usuario and p.empresa_id::text = empresa for update;
    agora := clock_timestamp();

    if not found or turno.horario_entrada is null or turno.horario_entrada > agora or turno.horario_saida is not null
        or turno.status_turno is distinct from 'presente' then
        raise exception 'O descanso só pode ser registrado no seu turno aberto.' using errcode = '22023';
    end if;

    descansos := turno.suiri_descansos;
    if p_quantidade <> jsonb_array_length(descansos)
        or p_iniciar = (descansos->-1->>'inicio' is not null and descansos->-1->>'fim' is null) then
        raise exception 'O estado do descanso mudou. Confira o registro de ponto.' using errcode = '40001';
    end if;

    if p_iniciar then
        if exists (
            select 1 from public.tarefas t where t.empresa_id::text = empresa and t.assumido_por = usuario
                and t.status = 'em_andamento' and t.suiri_pausa_inicio is null
        ) then
            raise exception 'Pause ou finalize suas tarefas em andamento antes de iniciar o descanso.' using errcode = '22023';
        end if;
        descansos := descansos || jsonb_build_array(jsonb_build_object('inicio', agora, 'fim', null));
    else
        descansos := jsonb_set(descansos, '{-1,fim}', to_jsonb(agora));
    end if;

    perform set_config('suiri.interno', 'sim', true);
    update public.livro_ponto set suiri_descansos = descansos where id = turno.id;
    perform set_config('suiri.interno', coalesce(anterior, 'nao'), true);
    return descansos;
end
$$;

create or replace function public.suiri_registrar_descanso_v1(p_turno uuid, p_iniciar boolean, p_quantidade integer)
returns jsonb language sql security invoker set search_path = ''
as $$ select suiri_private.registrar_descanso(p_turno, p_iniciar, p_quantidade) $$;

create or replace function suiri_private.respeitar_descanso_tarefa()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    usuario uuid := auth.uid();
begin
    if usuario is null then return new; end if;

    if tg_op = 'INSERT' then
        if new.status is distinct from 'em_andamento' then return new; end if;
    elsif not (
        (old.status is distinct from new.status and new.status in ('em_andamento', 'aguardando_aprovacao', 'concluida')
            and (old.status is distinct from 'aguardando_aprovacao' or new.assumido_por = usuario))
        or (new.status = 'em_andamento' and (
            new.ajudantes is distinct from old.ajudantes or new.subitens is distinct from old.subitens
            or (old.suiri_pausa_inicio is not null and new.suiri_pausa_inicio is null)))
    ) then
        return new;
    end if;

    perform pg_advisory_xact_lock(hashtextextended('suiri-descanso:' || usuario::text, 0));
    if exists (
        select 1 from public.livro_ponto p where p.perfil_id = usuario and p.empresa_id = new.empresa_id
            and p.status_turno = 'presente' and p.horario_saida is null
            and p.suiri_descansos->-1->>'inicio' is not null and p.suiri_descansos->-1->>'fim' is null
    ) then
        raise exception 'Finalize o momento de descanso antes de trabalhar nas tarefas.' using errcode = '22023';
    end if;
    return new;
end
$$;

create or replace trigger suiri_zx_descanso_tarefa
    before insert or update on public.tarefas for each row
    execute function suiri_private.respeitar_descanso_tarefa();

revoke all on function suiri_private.proteger_descansos(), suiri_private.respeitar_descanso_tarefa(),
    suiri_private.registrar_descanso(uuid, boolean, integer),
    public.suiri_registrar_descanso_v1(uuid, boolean, integer) from public, anon, authenticated;
grant execute on function suiri_private.registrar_descanso(uuid, boolean, integer),
    public.suiri_registrar_descanso_v1(uuid, boolean, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
