-- Requer o isolamento de vínculos e a configuração de módulos das migrações 11 e 12.
begin;

create index if not exists suiri_pontos_empresa_perfil
    on suiri_private.pontos_execucao (empresa_id, perfil_id);

create or replace function suiri_private.campeoes_mes()
returns jsonb language sql stable security definer set search_path = ''
as $$
    select case when exists (
        select 1 from suiri_private.ler_modulos()
        where modulo = 'ranking' and habilitado
    ) then
        suiri_private.calcular_campeoes_mes() || jsonb_build_object(
            'habilitado', true,
            'xp_acumulado', (
                select coalesce(sum(pontos.pontos_centavos), 0) / 100.0
                from suiri_private.perfil_vinculado perfil
                join suiri_private.pontos_execucao pontos
                    on pontos.empresa_id = perfil.empresa_id and pontos.perfil_id = perfil.id
            )
        )
    else
        jsonb_build_object(
            'habilitado', false,
            'mes', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM'),
            'participantes', '[]'::jsonb
        )
    end
$$;

revoke all on function suiri_private.campeoes_mes() from public, anon, authenticated;
grant execute on function suiri_private.campeoes_mes() to authenticated;

notify pgrst, 'reload schema';
commit;
