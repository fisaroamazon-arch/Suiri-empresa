begin;

do $$
declare
    tipo_empresa text;
begin
    select format_type(atttypid, atttypmod) into tipo_empresa
    from pg_attribute where attrelid = 'public.empresas'::regclass and attname = 'id';

    execute format('create table if not exists suiri_private.recompensas_empresa (
        empresa_id %s primary key references public.empresas(id) on delete cascade,
        versao integer not null,
        configuracao jsonb not null
    )', tipo_empresa);
end
$$;

alter table suiri_private.recompensas_empresa enable row level security;
revoke all on suiri_private.recompensas_empresa from public, anon, authenticated;

create or replace function suiri_private.ler_recompensas()
returns jsonb language sql stable security definer set search_path = ''
as $$
    select jsonb_build_object('empresa_id', perfil.empresa_id::text,
        'versao', coalesce(recompensas.versao, 0), 'configuracao', recompensas.configuracao)
    from suiri_private.perfil_vinculado perfil
    left join suiri_private.recompensas_empresa recompensas using (empresa_id)
    where perfil.is_admin
$$;

create or replace function suiri_private.salvar_recompensas(p_versao integer, p_configuracao jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
    empresa public.empresas.id%type;
    versao_atual integer;
    premio jsonb;
begin
    select perfil.empresa_id into empresa
    from suiri_private.perfil_vinculado perfil
    where perfil.is_admin for share;

    if empresa is null then
        raise exception 'Apenas administradores podem configurar recompensas.' using errcode = '42501';
    end if;

    if p_versao is null or p_versao < 0
        or jsonb_typeof(p_configuracao) is distinct from 'object'
        or coalesce(p_configuracao->>'modo', '') not in ('ranking', 'progresso', 'recompensas')
        or coalesce(p_configuracao->>'dinheiro', '') not in ('desligado', 'folha', 'solicitacao')
        or jsonb_typeof(p_configuracao->'centavos_por_100') is distinct from 'number'
        or coalesce(p_configuracao->>'centavos_por_100', '') !~ '^[0-9]{1,7}$'
        or (p_configuracao->>'dinheiro' <> 'desligado' and p_configuracao->>'centavos_por_100' = '0')
        or jsonb_typeof(p_configuracao->'catalogo') is distinct from 'array'
        or length(p_configuracao::text) > 45000
    then
        raise exception 'Confira o modo, a conversão e o catálogo.' using errcode = '22023';
    end if;

    if jsonb_array_length(p_configuracao->'catalogo') > 100 then
        raise exception 'O catálogo aceita até 100 recompensas.' using errcode = '22023';
    end if;

    for premio in select value from jsonb_array_elements(p_configuracao->'catalogo')
    loop
        if jsonb_typeof(premio) is distinct from 'object'
            or jsonb_typeof(premio->'nome') is distinct from 'string'
            or length(btrim(premio->>'nome')) not between 1 and 80
            or coalesce(premio->>'tipo', '') not in ('folga', 'consumo', 'beneficio', 'outro')
            or jsonb_typeof(premio->'pontos') is distinct from 'number'
            or coalesce(premio->>'pontos', '') !~ '^[1-9][0-9]{0,5}$'
        then
            raise exception 'Confira o nome, o tipo e os pontos de cada recompensa.' using errcode = '22023';
        end if;
    end loop;

    perform pg_advisory_xact_lock(hashtextextended('suiri-recompensas-' || empresa::text, 0));
    select versao into versao_atual from suiri_private.recompensas_empresa
    where empresa_id = empresa;
    if coalesce(versao_atual, 0) <> p_versao then
        raise exception 'A configuração foi alterada por outro administrador.' using errcode = '40001';
    end if;

    insert into suiri_private.recompensas_empresa (empresa_id, versao, configuracao)
    values (empresa, p_versao + 1, p_configuracao)
    on conflict (empresa_id) do update
    set versao = excluded.versao, configuracao = excluded.configuracao;

    return suiri_private.ler_recompensas();
end
$$;

create or replace function public.suiri_recompensas_v1()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select suiri_private.ler_recompensas() $$;

create or replace function public.suiri_salvar_recompensas_v1(p_versao integer, p_configuracao jsonb)
returns jsonb language sql security invoker set search_path = ''
as $$ select suiri_private.salvar_recompensas(p_versao, p_configuracao) $$;

revoke all on function suiri_private.ler_recompensas(), suiri_private.salvar_recompensas(integer, jsonb),
    public.suiri_recompensas_v1(), public.suiri_salvar_recompensas_v1(integer, jsonb) from public, anon, authenticated;
grant execute on function suiri_private.ler_recompensas(), suiri_private.salvar_recompensas(integer, jsonb),
    public.suiri_recompensas_v1(), public.suiri_salvar_recompensas_v1(integer, jsonb) to authenticated;

-- O modo só ranking preserva a consulta mensal e omite o XP pessoal da resposta.
create or replace function suiri_private.campeoes_mes()
returns jsonb language sql stable security definer set search_path = ''
as $$
    select case when exists (
        select 1 from suiri_private.ler_modulos()
        where modulo = 'ranking' and habilitado
    ) then
        suiri_private.calcular_campeoes_mes() || jsonb_build_object('habilitado', true)
        || coalesce((
            select case when regras.configuracao->>'modo' = 'ranking'
                then jsonb_build_object('somente_ranking', true)
                else jsonb_build_object('xp_acumulado', (
                    select coalesce(sum(pontos.pontos_centavos), 0) / 100.0
                    from suiri_private.pontos_execucao pontos
                    where pontos.empresa_id = perfil.empresa_id and pontos.perfil_id = perfil.id
                ))
            end
            from suiri_private.perfil_vinculado perfil
            left join suiri_private.recompensas_empresa regras using (empresa_id)
        ), '{}'::jsonb)
    else
        jsonb_build_object('habilitado', false,
            'mes', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM'), 'participantes', '[]'::jsonb)
    end
$$;

notify pgrst, 'reload schema';
commit;
