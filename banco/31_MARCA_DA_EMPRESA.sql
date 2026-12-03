-- Guarda uma miniatura por empresa. Os dados do perfil e os relatórios não carregam a imagem.
begin;

do $$
declare
    tipo_empresa text;
begin
    select format_type(atttypid, atttypmod) into tipo_empresa
    from pg_attribute where attrelid = 'public.empresas'::regclass and attname = 'id';

    execute format($ddl$
        create table if not exists suiri_private.logos_empresa (
            empresa_id %s primary key references public.empresas(id) on delete cascade,
            imagem text not null check (
                length(imagem) <= 90000
                and imagem ~ '^data:image/(webp|png);base64,[A-Za-z0-9+/]+={0,2}$'
            )
        )
    $ddl$, tipo_empresa);
end
$$;

alter table suiri_private.logos_empresa enable row level security;
revoke all on suiri_private.logos_empresa from public, anon, authenticated;

create or replace function suiri_private.logo_empresa()
returns text language sql stable security definer set search_path = ''
as $$
    select logo.imagem
    from suiri_private.logos_empresa logo
    join suiri_private.perfil_vinculado perfil using (empresa_id)
    where perfil.id = auth.uid()
$$;

create or replace function suiri_private.salvar_logo_empresa(p_imagem text, p_empresa text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
    empresa public.empresas.id%type;
    imagem_binaria bytea;
begin
    select perfil.empresa_id into empresa
    from suiri_private.perfil_vinculado perfil where perfil.id = auth.uid() and perfil.is_admin;
    if empresa is null or empresa::text is distinct from p_empresa then
        raise exception 'Apenas administradores podem alterar o logo da empresa.' using errcode = '42501';
    end if;

    if p_imagem is null then
        delete from suiri_private.logos_empresa where empresa_id = empresa;
    else
        if length(p_imagem) > 90000 or p_imagem !~ '^data:image/(webp|png);base64,[A-Za-z0-9+/]+={0,2}$' then
            raise exception 'Envie uma miniatura PNG ou WebP válida.' using errcode = '22023';
        end if;
        imagem_binaria := decode(split_part(p_imagem, ',', 2), 'base64');
        if not (
            (p_imagem like 'data:image/png;%' and substring(imagem_binaria from 1 for 8) = decode('89504e470d0a1a0a','hex'))
            or (p_imagem like 'data:image/webp;%' and substring(imagem_binaria from 1 for 4) = convert_to('RIFF','UTF8')
                and substring(imagem_binaria from 9 for 4) = convert_to('WEBP','UTF8'))
        ) then
            raise exception 'Formato de imagem inválido.' using errcode = '22023';
        end if;
        insert into suiri_private.logos_empresa (empresa_id, imagem)
        values (empresa, p_imagem)
        on conflict (empresa_id) do update set imagem = excluded.imagem;
    end if;
    return true;
end
$$;

create or replace function public.suiri_logo_empresa_v1()
returns text language sql stable security invoker set search_path = ''
as $$ select suiri_private.logo_empresa() $$;

create or replace function public.suiri_salvar_logo_empresa_v1(p_imagem text, p_empresa text)
returns boolean language sql security invoker set search_path = ''
as $$ select suiri_private.salvar_logo_empresa(p_imagem, p_empresa) $$;

revoke all on function suiri_private.logo_empresa(), suiri_private.salvar_logo_empresa(text,text),
    public.suiri_logo_empresa_v1(), public.suiri_salvar_logo_empresa_v1(text,text) from public, anon, authenticated;
grant execute on function suiri_private.logo_empresa(), suiri_private.salvar_logo_empresa(text,text),
    public.suiri_logo_empresa_v1(), public.suiri_salvar_logo_empresa_v1(text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
