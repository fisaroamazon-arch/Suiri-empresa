-- Requer as migrações 06 e 09. A configuração altera a consulta, sem mudar os pontos.
begin;

-- Preserva a consulta original e restringe sua execução ao proprietário da função.
do $$
begin
    if to_regprocedure('suiri_private.calcular_campeoes_mes()') is null then
        alter function suiri_private.campeoes_mes() rename to calcular_campeoes_mes;
    end if;
end
$$;

revoke all on function suiri_private.calcular_campeoes_mes() from public, anon, authenticated;

create or replace function suiri_private.campeoes_mes()
returns jsonb language sql stable security definer set search_path = ''
as $$
    select case when exists (
        select 1 from suiri_private.ler_modulos()
        where modulo = 'ranking' and habilitado
    ) then
        suiri_private.calcular_campeoes_mes() || jsonb_build_object('habilitado', true)
    else
        jsonb_build_object(
            'habilitado', false,
            'mes', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM'),
            'participantes', '[]'::jsonb
        )
    end
$$;

create or replace function public.suiri_campeoes_mes()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select suiri_private.campeoes_mes() $$;

revoke all on function suiri_private.campeoes_mes(), public.suiri_campeoes_mes()
    from public, anon, authenticated;
grant execute on function suiri_private.campeoes_mes(), public.suiri_campeoes_mes()
    to authenticated;

notify pgrst, 'reload schema';
commit;
