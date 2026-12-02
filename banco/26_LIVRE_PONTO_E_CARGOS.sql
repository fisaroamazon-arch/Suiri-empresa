begin;

do $$
declare tipo text;
begin
    select format_type(atttypid, atttypmod) into tipo
    from pg_attribute where attrelid = 'public.empresas'::regclass and attname = 'id';
    execute format('create table if not exists public.suiri_cargos (
        empresa_id %s not null references public.empresas(id) on delete cascade,
        codigo text not null check (codigo in (''administrador'', ''socio'', ''gerente'', ''funcionario'')
            or codigo ~ ''^personalizado_[a-f0-9-]{36}$''),
        nome text not null check (nome = btrim(nome) and char_length(nome) between 1 and 60),
        primary key (empresa_id, codigo)
    )', tipo);
end $$;

create unique index if not exists suiri_cargos_nome on public.suiri_cargos (empresa_id, lower(nome));
alter table public.suiri_cargos enable row level security;
revoke all on public.suiri_cargos from public, anon, authenticated;
grant select, insert on public.suiri_cargos to authenticated;
grant update (nome) on public.suiri_cargos to authenticated;

drop policy if exists suiri_cargos_ler on public.suiri_cargos;
create policy suiri_cargos_ler on public.suiri_cargos for select to authenticated
    using (empresa_id::text = (select suiri_private.empresa()));
drop policy if exists suiri_cargos_criar on public.suiri_cargos;
create policy suiri_cargos_criar on public.suiri_cargos for insert to authenticated
    with check (empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.admin()));
drop policy if exists suiri_cargos_renomear on public.suiri_cargos;
create policy suiri_cargos_renomear on public.suiri_cargos for update to authenticated
    using (empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.admin()))
    with check (empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.admin()));

alter table public.perfis add column if not exists suiri_livre_ponto boolean not null default true,
    add column if not exists suiri_cargo_personalizado text;
alter table public.perfis drop constraint if exists suiri_perfil_cargo_empresa;
alter table public.perfis add constraint suiri_perfil_cargo_empresa
    foreign key (empresa_id, suiri_cargo_personalizado) references public.suiri_cargos (empresa_id, codigo);
alter table public.perfis drop constraint if exists suiri_perfil_cargo_personalizado;
alter table public.perfis add constraint suiri_perfil_cargo_personalizado
    check (suiri_cargo_personalizado is null or (empresa_id is not null and suiri_cargo_personalizado like 'personalizado\_%'));
create index if not exists suiri_perfis_cargo_empresa on public.perfis (empresa_id, suiri_cargo_personalizado)
    where suiri_cargo_personalizado is not null;

-- Cadastros pela API recebem o padrão e não podem escolher políticas de ponto ou cargos.
create or replace function suiri_private.inicializar_livre_ponto()
returns trigger language plpgsql set search_path = '' as $$
begin
    new.suiri_livre_ponto := true;
    new.suiri_cargo_personalizado := null;
    return new;
end $$;
create or replace trigger suiri_inicializar_livre_ponto
    before insert on public.perfis for each row execute function suiri_private.inicializar_livre_ponto();

-- A saída de um turno anterior e os ajustes administrativos continuam disponíveis.
create or replace function suiri_private.proteger_entrada_livre_ponto()
returns trigger language plpgsql security definer set search_path = '' as $$
declare exige_registro boolean;
begin
    if new.perfil_id = auth.uid() then
        select p.suiri_livre_ponto into exige_registro from public.perfis p
        where p.id = new.perfil_id and p.empresa_id = new.empresa_id for share;
        if exige_registro is false then
            raise exception 'Este perfil está dispensado de registrar ponto.' using errcode = '22023';
        end if;
    end if;
    return new;
end $$;
create or replace trigger suiri_proteger_entrada_livre_ponto
    before insert on public.livro_ponto for each row execute function suiri_private.proteger_entrada_livre_ponto();

create or replace function suiri_private.equipe()
returns jsonb language sql stable security definer set search_path = '' as $$
    select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'nome',p.nome,'setor',p.setor,
        'avatar_url',to_jsonb(p)->>'avatar_url','is_admin',p.is_admin,'is_socio',p.is_socio,'is_gerente',p.is_gerente,
        'suiri_livre_ponto',p.suiri_livre_ponto,'suiri_cargo_personalizado',p.suiri_cargo_personalizado) order by p.nome,p.id), '[]')
    from public.perfis p where p.empresa_id::text = suiri_private.empresa()
$$;

revoke all on function suiri_private.inicializar_livre_ponto(),
    suiri_private.proteger_entrada_livre_ponto() from public, anon, authenticated;
notify pgrst, 'reload schema';
commit;
