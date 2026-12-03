-- Depois de 11_VINCULOS_E_ACESSO_POR_EMPRESA.
begin;

do $$
declare
    tipo_empresa text;
begin
    select format_type(atttypid, atttypmod) into tipo_empresa
    from pg_attribute where attrelid = 'public.empresas'::regclass and attname = 'id';

    execute format($ddl$
        create table if not exists suiri_private.convites_empresa (
            id uuid primary key default gen_random_uuid(),
            empresa_id %s not null references public.empresas(id) on delete cascade,
            email text not null,
            token_hash bytea not null unique,
            criado_em timestamptz not null default now(),
            expira_em timestamptz not null default now() + interval '7 days',
            revogado_em timestamptz,
            aceito_em timestamptz,
            aceito_por uuid references auth.users(id) on delete set null
        )
    $ddl$, tipo_empresa);
end
$$;

alter table suiri_private.convites_empresa enable row level security;
revoke all on suiri_private.convites_empresa from public, anon, authenticated;
create index if not exists suiri_convites_por_empresa
    on suiri_private.convites_empresa (empresa_id, criado_em desc);

create or replace function suiri_private.criar_convite(p_email text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
    empresa public.empresas.id%type;
    email_destino text := lower(btrim(p_email));
    token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    convite suiri_private.convites_empresa;
begin
    select empresa_id into empresa from suiri_private.perfil_vinculado where is_admin;
    if empresa is null then
        raise exception 'Apenas administradores podem criar convites.' using errcode = '42501';
    end if;
    if email_destino is null or length(email_destino) > 254
        or email_destino !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
        raise exception 'Informe um e-mail válido.' using errcode = '22023';
    end if;
    insert into suiri_private.convites_empresa (empresa_id, email, token_hash)
    values (empresa, email_destino, sha256(convert_to(token, 'UTF8')))
    returning * into convite;
    return jsonb_build_object('id', convite.id, 'token', token, 'expira_em', convite.expira_em);
end
$$;

create or replace function suiri_private.listar_convites()
returns table (id uuid, email text, expira_em timestamptz)
language sql stable security definer set search_path = ''
as $$
    select convite.id, convite.email, convite.expira_em
    from suiri_private.perfil_vinculado perfil
    join suiri_private.convites_empresa convite on convite.empresa_id = perfil.empresa_id
    where perfil.is_admin and convite.aceito_em is null and convite.revogado_em is null
        and convite.expira_em > now()
    order by convite.criado_em desc
$$;

create or replace function suiri_private.revogar_convite(p_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
    update suiri_private.convites_empresa convite
    set revogado_em = now()
    from suiri_private.perfil_vinculado perfil
    where perfil.is_admin and perfil.empresa_id = convite.empresa_id
        and convite.id = p_id and convite.revogado_em is null and convite.aceito_em is null;
    return found;
end
$$;

-- O link é o segredo. A consulta devolve apenas o nome da empresa para mostrar ao destinatário.
create or replace function public.suiri_ver_convite_v1(p_token text, p_email text default null)
returns text language sql stable security definer set search_path = ''
as $$
    select empresa.nome_fantasia
    from suiri_private.convites_empresa convite
    join public.empresas empresa on empresa.id = convite.empresa_id
    where (p_email is null or lower(btrim(p_email)) = convite.email) and p_token ~ '^[0-9a-f]{64}$'
        and convite.token_hash = sha256(convert_to(p_token, 'UTF8'))
        and convite.aceito_em is null and convite.revogado_em is null and convite.expira_em > now()
$$;

create or replace function suiri_private.aceitar_convite(p_token text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
    usuario uuid := auth.uid();
    conta auth.users;
    convite suiri_private.convites_empresa;
    perfil public.perfis;
    nome_colaborador text;
    interno text;
begin
    if usuario is null then
        raise exception 'Entre na sua conta para aceitar o convite.' using errcode = '42501';
    end if;
    select * into conta from auth.users where id = usuario;
    if conta.email is null or conta.email_confirmed_at is null then
        raise exception 'Confirme o e-mail da sua conta para aceitar o convite.' using errcode = '42501';
    end if;

    if p_token ~ '^[0-9a-f]{64}$' then
        select * into convite from suiri_private.convites_empresa
        where token_hash = sha256(convert_to(p_token, 'UTF8')) for update;
    end if;
    if convite.id is null or convite.revogado_em is not null
        or (convite.aceito_em is not null and convite.aceito_por is distinct from usuario)
        or (convite.aceito_em is null and convite.expira_em <= clock_timestamp()) then
        raise exception 'Este convite é inválido, expirou ou já foi encerrado.' using errcode = '22023';
    end if;
    if lower(conta.email) is distinct from convite.email then
        raise exception 'Entre com o endereço de e-mail para o qual o convite foi criado.' using errcode = '42501';
    end if;

    -- Em projetos com confirmação automática, email_confirmed_at também é preenchido no
    -- cadastro por senha. Exige confirmação enviada ou sessão autenticada pelo e-mail.
    -- Sem telefone na conta, OTP é por e-mail. A sessão também precisa identificar o mesmo e-mail.
    if convite.aceito_em is null
        and not coalesce(conta.confirmation_sent_at <= conta.email_confirmed_at, false)
        and not (
            conta.phone is null and lower(auth.jwt()->>'email') is not distinct from convite.email
            and coalesce(auth.jwt()->'amr', '[]'::jsonb) @> '[{"method":"otp"}]'::jsonb
        ) then
        raise exception 'Confirme seu e-mail para continuar.'
            using errcode = '42501', detail = 'SUIRI_EMAIL_CONVITE';
    end if;

    -- Usa o mesmo bloqueio por usuário do cadastro por CNPJ.
    perform pg_advisory_xact_lock(hashtext('suiri-user-' || usuario::text));
    select * into perfil from public.perfis where id = usuario for update;

    if perfil.empresa_id is not null then
        if perfil.empresa_id <> convite.empresa_id then
            raise exception 'Sua conta já está vinculada a outra empresa.' using errcode = '42501';
        end if;
        if not exists (select 1 from suiri_private.vinculos_empresa
                       where usuario_id = usuario and empresa_id = convite.empresa_id and ativo) then
            raise exception 'Seu vínculo com esta empresa está inativo. Fale com o administrador.' using errcode = '42501';
        end if;
    else
        if convite.aceito_em is not null or exists (
            select 1 from suiri_private.vinculos_empresa
            where usuario_id = usuario and empresa_id = convite.empresa_id
        ) then
            raise exception 'Seu vínculo com esta empresa precisa ser revisado pelo administrador.' using errcode = '42501';
        end if;
        nome_colaborador := coalesce(nullif(btrim(perfil.nome), ''),
                         nullif(btrim(conta.raw_user_meta_data->>'nome'), ''), 'Colaborador');
        if length(nome_colaborador) > 180 then
            raise exception 'Informe um nome com até 180 caracteres.' using errcode = '22023';
        end if;
        interno := current_setting('suiri.interno', true);
        perform set_config('suiri.interno', 'sim', true);
        if perfil.id is null then
            insert into public.perfis (id, nome, setor, empresa_id, cargo, is_admin, is_socio, is_gerente, pode_fechar_caixa)
            values (usuario, nome_colaborador, 'frente', convite.empresa_id, 'staff', false, false, false, false);
        else
            update public.perfis set nome = nome_colaborador, setor = 'frente', empresa_id = convite.empresa_id,
                cargo = 'staff', is_admin = false, is_socio = false, is_gerente = false, pode_fechar_caixa = false,
                permissoes_socio = default, permissoes_gerente = default
            where id = usuario;
        end if;
        perform set_config('suiri.interno', coalesce(interno, ''), true);
    end if;

    update suiri_private.convites_empresa set aceito_em = now(), aceito_por = usuario
    where id = convite.id and aceito_em is null;
    return jsonb_build_object('empresa_id', convite.empresa_id::text);
end
$$;

create or replace function public.suiri_criar_convite_v1(p_email text)
returns jsonb language sql security invoker set search_path = ''
as $$ select suiri_private.criar_convite(p_email) $$;

create or replace function public.suiri_listar_convites_v1()
returns table (id uuid, email text, expira_em timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from suiri_private.listar_convites() $$;

create or replace function public.suiri_revogar_convite_v1(p_id uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select suiri_private.revogar_convite(p_id) $$;

create or replace function public.suiri_aceitar_convite_v1(p_token text)
returns jsonb language sql security invoker set search_path = ''
as $$ select suiri_private.aceitar_convite(p_token) $$;

revoke all on function
    suiri_private.criar_convite(text), public.suiri_criar_convite_v1(text),
    suiri_private.listar_convites(), public.suiri_listar_convites_v1(),
    suiri_private.revogar_convite(uuid), public.suiri_revogar_convite_v1(uuid),
    public.suiri_ver_convite_v1(text,text),
    suiri_private.aceitar_convite(text), public.suiri_aceitar_convite_v1(text)
    from public, anon, authenticated;

grant execute on function
    suiri_private.criar_convite(text), public.suiri_criar_convite_v1(text),
    suiri_private.listar_convites(), public.suiri_listar_convites_v1(),
    suiri_private.revogar_convite(uuid), public.suiri_revogar_convite_v1(uuid),
    suiri_private.aceitar_convite(text), public.suiri_aceitar_convite_v1(text)
    to authenticated;

grant execute on function public.suiri_ver_convite_v1(text,text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
