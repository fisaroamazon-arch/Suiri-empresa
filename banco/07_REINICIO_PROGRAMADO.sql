begin;

create extension if not exists pg_cron;

-- A sessão reinicia apenas sua empresa. O job usa a mesma regra sem filtro de empresa.
create or replace function suiri_private.reiniciar_rotinas(p_empresa text, p_agora timestamptz)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
    local_agora timestamp := p_agora at time zone 'America/Sao_Paulo';
    anterior text := current_setting('suiri.interno', true);
    alteradas integer;
begin
    perform set_config('suiri.interno', 'sim', true);

    update public.tarefas t
    set status = 'pendente',
        assumido_por = null,
        ajudantes = (select p.ajudantes
                     from jsonb_populate_record(null::public.tarefas, '{"ajudantes":[]}'::jsonb) p),
        hora_inicio = null,
        hora_fim = null,
        ultimo_reinicio = local_agora::date,
        subitens = coalesce((
            select jsonb_agg(item || jsonb_build_object('concluido', false, 'feito_por', null) order by posicao)
            from jsonb_array_elements(coalesce(t.subitens, '[]'::jsonb)) with ordinality as s(item, posicao)
        ), '[]'::jsonb)
    where t.empresa_id is not null
      and (p_empresa is null or t.empresa_id::text = p_empresa)
      and t.recorrente
      and t.status = 'concluida'
      and (t.hora_fim at time zone 'America/Sao_Paulo')::date < local_agora::date
      and t.ultimo_reinicio is distinct from local_agora::date
      and local_agora::time >= coalesce(nullif(btrim(t.horario_reinicio::text), '')::time, time '01:00');

    get diagnostics alteradas = row_count;
    perform set_config('suiri.interno', coalesce(anterior, 'nao'), true);
    return alteradas;
end $$;

revoke all on function suiri_private.reiniciar_rotinas(text, timestamptz) from public, anon, authenticated;

create or replace function suiri_private.reiniciar()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
    empresa text := suiri_private.empresa();
begin
    if empresa is null then raise exception 'Empresa não vinculada.'; end if;
    return suiri_private.reiniciar_rotinas(empresa, now());
end $$;

create or replace function suiri_private.reiniciar_rotinas_agendadas()
returns integer
language sql security invoker set search_path = ''
as $$select suiri_private.reiniciar_rotinas(null, now())$$;

revoke all on function suiri_private.reiniciar_rotinas_agendadas() from public, anon, authenticated;
select cron.schedule('suiri-reiniciar-rotinas', '* * * * *', 'select suiri_private.reiniciar_rotinas_agendadas()');

commit;
