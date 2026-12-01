-- Os atalhos são uma preferência visual. As regras de acesso às telas são independentes.
begin;

do $$
declare
    tipo_empresa text;
begin
    select format_type(atttypid, atttypmod) into tipo_empresa
    from pg_attribute
    where attrelid = 'public.empresas'::regclass and attname = 'id' and not attisdropped;

    if tipo_empresa is null or tipo_empresa not in ('uuid', 'bigint', 'integer') then
        raise exception 'Tipo de empresas.id não suportado: %', tipo_empresa;
    end if;

    execute format($ddl$
        create table if not exists suiri_private.navegacao_empresa (
            empresa_id %s primary key references public.empresas(id) on delete cascade,
            atalhos text[]
        )
    $ddl$, tipo_empresa);
end
$$;

alter table suiri_private.navegacao_empresa enable row level security;
revoke all on suiri_private.navegacao_empresa from public, anon, authenticated;

create or replace function suiri_private.ler_navegacao_empresa()
returns jsonb language sql stable security definer set search_path = ''
as $$
    select jsonb_build_object('empresa_id', perfil.empresa_id::text, 'atalhos', configuracao.atalhos)
    from suiri_private.perfil_vinculado perfil
    left join suiri_private.navegacao_empresa configuracao on configuracao.empresa_id = perfil.empresa_id
$$;

create or replace function suiri_private.salvar_navegacao_empresa(p_atalhos jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
    empresa public.empresas.id%type;
    atalhos_salvos text[];
    catalogo constant text[] := array['operacao', 'painel', 'gestao', 'relatorios', 'admin', 'perfil'];
begin
    -- A decisão de permissão e a gravação usam o mesmo vínculo ativo durante a transação.
    select perfil.empresa_id into empresa
    from suiri_private.perfil_vinculado perfil
    where perfil.is_admin
    for share;

    if empresa is null then
        raise exception 'Apenas administradores podem organizar os atalhos da empresa.' using errcode = '42501';
    end if;

    if p_atalhos is not null and p_atalhos <> 'null'::jsonb then
        if jsonb_typeof(p_atalhos) <> 'array' then
            raise exception 'Informe uma lista de atalhos.' using errcode = '22023';
        end if;
        if jsonb_array_length(p_atalhos) not between 2 and cardinality(catalogo) then
            raise exception 'Confira a quantidade de atalhos.' using errcode = '22023';
        end if;

        select array_agg(item order by posicao) into atalhos_salvos
        from jsonb_array_elements_text(p_atalhos) with ordinality as itens(item, posicao);

        if array_position(atalhos_salvos, null) is not null
            or not atalhos_salvos <@ catalogo
            or not atalhos_salvos @> array['operacao', 'perfil']
            or (select count(distinct item) from unnest(atalhos_salvos) as itens(item)) <> cardinality(atalhos_salvos) then
            raise exception 'Escolha atalhos sem repetição e mantenha Missão e Perfil.' using errcode = '22023';
        end if;
    end if;

    insert into suiri_private.navegacao_empresa (empresa_id, atalhos)
    values (empresa, atalhos_salvos)
    on conflict (empresa_id) do update set atalhos = excluded.atalhos;

    return jsonb_build_object('empresa_id', empresa::text, 'atalhos', atalhos_salvos);
end
$$;

create or replace function public.suiri_navegacao_empresa_v1()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select suiri_private.ler_navegacao_empresa() $$;

create or replace function public.suiri_salvar_navegacao_empresa_v1(p_atalhos jsonb)
returns jsonb language sql security invoker set search_path = ''
as $$ select suiri_private.salvar_navegacao_empresa(p_atalhos) $$;

revoke all on function suiri_private.ler_navegacao_empresa(), suiri_private.salvar_navegacao_empresa(jsonb),
    public.suiri_navegacao_empresa_v1(), public.suiri_salvar_navegacao_empresa_v1(jsonb) from public, anon, authenticated;
grant execute on function suiri_private.ler_navegacao_empresa(), suiri_private.salvar_navegacao_empresa(jsonb),
    public.suiri_navegacao_empresa_v1(), public.suiri_salvar_navegacao_empresa_v1(jsonb) to authenticated;

commit;
