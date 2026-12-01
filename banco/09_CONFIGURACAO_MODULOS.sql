-- Instala o catálogo e a configuração por empresa. Não altera os módulos em execução.
begin;

create table if not exists suiri_private.catalogo_modulos (
    codigo text primary key,
    habilitado_por_padrao boolean not null
);

insert into suiri_private.catalogo_modulos (codigo, habilitado_por_padrao)
values ('ranking', true)
on conflict (codigo) do nothing;

do $$
declare
    tipo_empresa text;
begin
    select format_type(atttypid, atttypmod) into tipo_empresa
    from pg_attribute
    where attrelid = 'public.empresas'::regclass and attname = 'id';

    if tipo_empresa is null or tipo_empresa not in ('uuid', 'bigint', 'integer') then
        raise exception 'Tipo de empresas.id não suportado: %', tipo_empresa;
    end if;

    execute format($ddl$
        create table if not exists suiri_private.configuracao_modulos (
            empresa_id %s not null references public.empresas(id) on delete cascade,
            modulo text not null references suiri_private.catalogo_modulos(codigo),
            habilitado boolean not null,
            alterado_em timestamptz not null default now(),
            alterado_por uuid references public.perfis(id) on delete set null,
            primary key (empresa_id, modulo)
        )
    $ddl$, tipo_empresa);
end
$$;

alter table suiri_private.catalogo_modulos enable row level security;
alter table suiri_private.configuracao_modulos enable row level security;
revoke all on suiri_private.catalogo_modulos, suiri_private.configuracao_modulos
    from public, anon, authenticated;

create or replace function suiri_private.ler_modulos()
returns table (modulo text, habilitado boolean)
language sql stable security definer set search_path = ''
as $$
    select catalogo.codigo, coalesce(config.habilitado, catalogo.habilitado_por_padrao)
    from public.perfis perfil
    cross join suiri_private.catalogo_modulos catalogo
    left join suiri_private.configuracao_modulos config
        on config.empresa_id = perfil.empresa_id and config.modulo = catalogo.codigo
    where perfil.id = (select auth.uid()) and perfil.empresa_id is not null
    order by catalogo.codigo
$$;

create or replace function suiri_private.configurar_modulo(p_modulo text, p_habilitado boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
    empresa public.empresas.id%type;
    autor uuid := auth.uid();
begin
    select perfil.empresa_id into empresa
    from public.perfis perfil
    where perfil.id = autor and perfil.is_admin;

    if empresa is null then
        raise exception 'Apenas administradores da empresa podem configurar módulos.' using errcode = '42501';
    end if;
    if p_habilitado is null or not exists (
        select 1 from suiri_private.catalogo_modulos where codigo = p_modulo
    ) then
        raise exception 'Módulo ou configuração inválida.' using errcode = '22023';
    end if;

    insert into suiri_private.configuracao_modulos as atual (empresa_id, modulo, habilitado, alterado_por)
    values (empresa, p_modulo, p_habilitado, autor)
    on conflict (empresa_id, modulo) do update
    set habilitado = excluded.habilitado, alterado_por = excluded.alterado_por, alterado_em = now()
    where atual.habilitado is distinct from excluded.habilitado;

    return p_habilitado;
end
$$;

create or replace function public.suiri_modulos_v1()
returns table (modulo text, habilitado boolean)
language sql stable security invoker set search_path = ''
as $$ select * from suiri_private.ler_modulos() $$;

create or replace function public.suiri_configurar_modulo_v1(p_modulo text, p_habilitado boolean)
returns boolean language sql security invoker set search_path = ''
as $$ select suiri_private.configurar_modulo(p_modulo, p_habilitado) $$;

revoke all on function suiri_private.ler_modulos(), suiri_private.configurar_modulo(text, boolean),
    public.suiri_modulos_v1(), public.suiri_configurar_modulo_v1(text, boolean)
    from public, anon, authenticated;
grant execute on function suiri_private.ler_modulos(), suiri_private.configurar_modulo(text, boolean),
    public.suiri_modulos_v1(), public.suiri_configurar_modulo_v1(text, boolean)
    to authenticated;

notify pgrst, 'reload schema';
commit;
