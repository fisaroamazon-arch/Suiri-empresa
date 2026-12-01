-- Após 01, 02, 09 e 10. O perfil atual continua indicando a empresa usada pela sessão.
begin;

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
        create table if not exists suiri_private.vinculos_empresa (
            usuario_id uuid not null references public.perfis(id) on delete cascade,
            empresa_id %s not null references public.empresas(id) on delete cascade,
            ativo boolean not null default true,
            primary key (usuario_id, empresa_id)
        )
    $ddl$, tipo_empresa);
end
$$;

alter table suiri_private.vinculos_empresa enable row level security;
revoke all on suiri_private.vinculos_empresa from public, anon, authenticated;
create index if not exists suiri_vinculos_por_empresa on suiri_private.vinculos_empresa (empresa_id);

create or replace function suiri_private.registrar_vinculo_perfil()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if tg_op = 'UPDATE' and new.empresa_id is distinct from old.empresa_id then
        update suiri_private.vinculos_empresa
        set ativo = false
        where usuario_id = old.id and empresa_id = old.empresa_id;
    end if;

    if new.empresa_id is not null then
        insert into suiri_private.vinculos_empresa (usuario_id, empresa_id)
        values (new.id, new.empresa_id)
        on conflict (usuario_id, empresa_id) do nothing;
    end if;
    return new;
end
$$;

revoke all on function suiri_private.registrar_vinculo_perfil() from public, anon, authenticated;

-- O trigger e o preenchimento entram juntos, sem deixar novos cadastros fora do vínculo.
lock table public.perfis in share row exclusive mode;
create or replace trigger suiri_registrar_vinculo_perfil
    after insert or update of empresa_id on public.perfis
    for each row execute function suiri_private.registrar_vinculo_perfil();

insert into suiri_private.vinculos_empresa (usuario_id, empresa_id)
select id, empresa_id from public.perfis where empresa_id is not null
on conflict (usuario_id, empresa_id) do nothing;

create or replace view suiri_private.perfil_vinculado with (security_invoker = true) as
select perfil.id, perfil.empresa_id, perfil.is_admin, perfil.is_socio, perfil.is_gerente,
       perfil.permissoes_socio, perfil.permissoes_gerente, perfil.pode_fechar_caixa
from public.perfis perfil
join suiri_private.vinculos_empresa vinculo
    on vinculo.usuario_id = perfil.id and vinculo.empresa_id = perfil.empresa_id
where perfil.id = (select auth.uid()) and vinculo.ativo;

revoke all on suiri_private.perfil_vinculado from public, anon, authenticated;

create or replace function suiri_private.empresa()
returns text language sql stable security definer set search_path = ''
as $$ select empresa_id::text from suiri_private.perfil_vinculado $$;

create or replace function suiri_private.admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select is_admin from suiri_private.perfil_vinculado), false) $$;

create or replace function suiri_private.permissao(p_chave text)
returns boolean language sql stable security definer set search_path = ''
as $$
    select coalesce((
        select is_admin
            or (is_socio and coalesce(to_jsonb(permissoes_socio), '[]'::jsonb) ? p_chave)
            or (is_gerente and coalesce(to_jsonb(permissoes_gerente), '[]'::jsonb) ? p_chave)
            or (p_chave = 'fechar_caixa' and pode_fechar_caixa)
        from suiri_private.perfil_vinculado
    ), false)
$$;

create or replace function suiri_private.pode_revisar_consumo()
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists(select 1 from suiri_private.perfil_vinculado where is_admin or is_socio or is_gerente)
$$;

-- A consulta e a configuração dos módulos usam o mesmo vínculo das políticas.
create or replace function suiri_private.ler_modulos()
returns table (modulo text, habilitado boolean)
language sql stable security definer set search_path = ''
as $$
    select catalogo.codigo, coalesce(config.habilitado, catalogo.habilitado_por_padrao)
    from suiri_private.perfil_vinculado perfil
    cross join suiri_private.catalogo_modulos catalogo
    left join suiri_private.configuracao_modulos config
        on config.empresa_id = perfil.empresa_id and config.modulo = catalogo.codigo
    order by catalogo.codigo
$$;

create or replace function suiri_private.configurar_modulo(p_modulo text, p_habilitado boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
    empresa public.empresas.id%type;
    autor uuid;
begin
    select perfil.empresa_id, perfil.id into empresa, autor
    from suiri_private.perfil_vinculado perfil where perfil.is_admin;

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

create or replace function suiri_private.acesso_empresa()
returns jsonb language sql stable security definer set search_path = ''
as $$
    select jsonb_build_object(
        'usuario_id', id, 'empresa_id', empresa_id::text,
        'is_admin', is_admin, 'is_socio', is_socio, 'is_gerente', is_gerente,
        'permissoes_socio', permissoes_socio, 'permissoes_gerente', permissoes_gerente,
        'pode_fechar_caixa', pode_fechar_caixa
    )
    from suiri_private.perfil_vinculado
$$;

create or replace function public.suiri_acesso_empresa_v1()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select suiri_private.acesso_empresa() $$;

revoke all on function suiri_private.acesso_empresa(), public.suiri_acesso_empresa_v1()
    from public, anon, authenticated;
grant execute on function suiri_private.acesso_empresa(), public.suiri_acesso_empresa_v1()
    to authenticated;

notify pgrst, 'reload schema';
commit;
