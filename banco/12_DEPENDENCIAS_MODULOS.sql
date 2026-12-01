-- Após a 11. Tarefas é a base operacional do ranking no modelo atual.
begin;

alter table suiri_private.catalogo_modulos
    add column if not exists nome text,
    add column if not exists configuravel boolean not null default true;

update suiri_private.catalogo_modulos set nome = 'Ranking mensal'
where codigo = 'ranking' and nome is null;

insert into suiri_private.catalogo_modulos (codigo, nome, habilitado_por_padrao, configuravel)
values ('tarefas', 'Tarefas', true, false)
on conflict (codigo) do nothing;

create table if not exists suiri_private.dependencias_modulos (
    modulo text not null references suiri_private.catalogo_modulos(codigo),
    requer text not null references suiri_private.catalogo_modulos(codigo),
    primary key (modulo, requer),
    check (modulo <> requer)
);

alter table suiri_private.dependencias_modulos enable row level security;
revoke all on suiri_private.dependencias_modulos from public, anon, authenticated;

create or replace view suiri_private.requisitos_modulos with (security_invoker = true) as
with recursive requisitos(modulo, requer) as (
    select modulo, requer from suiri_private.dependencias_modulos
    union
    select caminho.modulo, dependencia.requer
    from requisitos caminho
    join suiri_private.dependencias_modulos dependencia on dependencia.modulo = caminho.requer
)
select modulo, requer from requisitos;

revoke all on suiri_private.requisitos_modulos from public, anon, authenticated;

create or replace function suiri_private.validar_dependencia_modulo()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if exists (
        select 1 from suiri_private.requisitos_modulos
        where modulo = new.modulo and requer = new.modulo
    ) then
        raise exception 'A dependência cria um ciclo entre módulos.' using errcode = '23514';
    end if;
    return new;
end
$$;

revoke all on function suiri_private.validar_dependencia_modulo() from public, anon, authenticated;

create or replace trigger suiri_validar_dependencia_modulo
    after insert or update on suiri_private.dependencias_modulos
    for each row execute function suiri_private.validar_dependencia_modulo();

insert into suiri_private.dependencias_modulos (modulo, requer)
values ('ranking', 'tarefas')
on conflict do nothing;

create or replace function suiri_private.estado_modulos()
returns table (modulo text, nome text, configuravel boolean, habilitado boolean, dependencias jsonb)
language sql stable security definer set search_path = ''
as $$
    with preferencias as (
        select catalogo.codigo, coalesce(catalogo.nome, catalogo.codigo) as nome, catalogo.configuravel,
            coalesce(case when catalogo.configuravel then config.habilitado end, catalogo.habilitado_por_padrao) as desejado
        from suiri_private.perfil_vinculado perfil
        cross join suiri_private.catalogo_modulos catalogo
        left join suiri_private.configuracao_modulos config
            on config.empresa_id = perfil.empresa_id and config.modulo = catalogo.codigo
    )
    select atual.codigo, atual.nome, atual.configuravel,
           atual.desejado and coalesce(bool_and(requisito.desejado), true),
           coalesce(
               jsonb_agg(jsonb_build_object('modulo', requisito.codigo, 'nome', requisito.nome, 'habilitado', requisito.desejado)
                         order by requisito.nome, requisito.codigo) filter (where requisito.codigo is not null),
               '[]'::jsonb
           )
    from preferencias atual
    left join suiri_private.requisitos_modulos caminho on caminho.modulo = atual.codigo
    left join preferencias requisito on requisito.codigo = caminho.requer
    group by atual.codigo, atual.nome, atual.configuravel, atual.desejado
$$;

revoke all on function suiri_private.estado_modulos() from public, anon, authenticated;

create or replace function suiri_private.ler_modulos()
returns table (modulo text, habilitado boolean)
language sql stable security definer set search_path = ''
as $$
    select estado.modulo, estado.habilitado
    from suiri_private.estado_modulos() estado
    where estado.configuravel
    order by estado.modulo
$$;

create or replace function suiri_private.ler_modulos_v2()
returns table (modulo text, habilitado boolean, dependencias jsonb)
language sql stable security definer set search_path = ''
as $$
    select estado.modulo, estado.habilitado, estado.dependencias
    from suiri_private.estado_modulos() estado
    where estado.configuravel
    order by estado.modulo
$$;

create or replace function public.suiri_modulos_v2()
returns table (modulo text, habilitado boolean, dependencias jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from suiri_private.ler_modulos_v2() $$;

revoke all on function suiri_private.ler_modulos_v2(), public.suiri_modulos_v2()
    from public, anon, authenticated;
grant execute on function suiri_private.ler_modulos_v2(), public.suiri_modulos_v2()
    to authenticated;

create or replace function suiri_private.configurar_modulo(p_modulo text, p_habilitado boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
    empresa public.empresas.id%type;
    autor uuid := auth.uid();
    impedimentos text;
begin
    select perfil.empresa_id into empresa
    from suiri_private.perfil_vinculado perfil where perfil.is_admin;

    if empresa is null then
        raise exception 'Apenas administradores da empresa podem configurar módulos.' using errcode = '42501';
    end if;
    if p_habilitado is null or not exists (
        select 1 from suiri_private.catalogo_modulos where codigo = p_modulo and configuravel
    ) then
        raise exception 'Escolha um módulo configurável e informe seu estado.' using errcode = '22023';
    end if;

    -- Impede que dois administradores alterem módulos relacionados ao mesmo tempo.
    perform pg_advisory_xact_lock(hashtextextended('suiri-modulos-' || empresa::text, 0));
    if not exists (
        select 1 from suiri_private.perfil_vinculado perfil
        where perfil.empresa_id = empresa and perfil.is_admin
    ) then
        raise exception 'Apenas administradores da empresa podem configurar módulos.' using errcode = '42501';
    end if;

    if p_habilitado then
        select string_agg(dependencia->>'nome', ', ' order by dependencia->>'nome')
        into impedimentos
        from suiri_private.estado_modulos() estado
        cross join lateral jsonb_array_elements(estado.dependencias) dependencia
        where estado.modulo = p_modulo and (dependencia->>'habilitado')::boolean is false;

        if impedimentos is not null then
            raise exception 'Ative primeiro: %.', impedimentos using errcode = '23514';
        end if;
    else
        select string_agg(estado.nome, ', ' order by estado.nome) into impedimentos
        from suiri_private.estado_modulos() estado
        join suiri_private.requisitos_modulos requisito on requisito.modulo = estado.modulo
        where requisito.requer = p_modulo and estado.habilitado;

        if impedimentos is not null then
            raise exception 'Desative primeiro: %.', impedimentos using errcode = '23514';
        end if;
    end if;

    insert into suiri_private.configuracao_modulos as atual (empresa_id, modulo, habilitado, alterado_por)
    values (empresa, p_modulo, p_habilitado, autor)
    on conflict (empresa_id, modulo) do update
    set habilitado = excluded.habilitado, alterado_por = excluded.alterado_por, alterado_em = now()
    where atual.habilitado is distinct from excluded.habilitado;

    return p_habilitado;
end
$$;

notify pgrst, 'reload schema';
commit;
