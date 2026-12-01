-- Após a migração 12. Setores usam códigos estáveis mesmo quando o nome muda.
begin;

create table if not exists public.suiri_modelos_segmento (
    codigo text primary key,
    nome text not null,
    cnaes text[] not null,
    setores jsonb not null,
    ordem_telas text[] not null
);

insert into public.suiri_modelos_segmento (codigo, nome, cnaes, setores, ordem_telas)
values
    ('restaurante', 'Restaurante e lanchonete', array['5611201','5611203'],
        '{"frente":"Frente (Salão)","cozinha":"Cozinha","copa":"Copa","logistica":"Estoque e compras"}', array['operacao','painel','gestao']),
    ('mercado', 'Mercado e mercearia', array['4711301','4711302','4712100'],
        '{"frente":"Caixa e atendimento","reposicao":"Reposição","logistica":"Recebimento e estoque"}', array['operacao','gestao','relatorios']),
    ('conveniencia', 'Loja de conveniência', array['4729602'],
        '{"frente":"Caixa e atendimento","reposicao":"Reposição","logistica":"Estoque"}', array['operacao','gestao','painel']),
    ('padaria', 'Padaria e confeitaria', array['1091102','4721102'],
        '{"frente":"Balcão","cozinha":"Produção","logistica":"Estoque e compras"}', array['operacao','painel','gestao']),
    ('varejo', 'Loja de varejo', array['4751201','4781400'],
        '{"frente":"Vendas e atendimento","caixa":"Caixa","logistica":"Expedição e estoque"}', array['operacao','gestao','relatorios']),
    ('administrativo', 'Escritório e apoio administrativo', array['8211300','8219999'],
        '{"frente":"Recepção","administracao":"Administrativo","financeiro":"Financeiro"}', array['operacao','relatorios','gestao']),
    ('beleza', 'Salão de beleza e estética', array['9602501','9602502'],
        '{"frente":"Recepção","atendimento":"Atendimento técnico","logistica":"Materiais"}', array['operacao','painel','gestao']),
    ('oficina', 'Oficina automotiva', array['4520001','4520002'],
        '{"frente":"Recepção","oficina":"Oficina","logistica":"Peças e estoque"}', array['operacao','gestao','painel']),
    ('construcao', 'Construção e manutenção', array['4120400','4330404'],
        '{"frente":"Coordenação","campo":"Equipe de campo","logistica":"Materiais"}', array['operacao','painel','relatorios']),
    ('hotelaria', 'Hotelaria', array['5510801'],
        '{"frente":"Recepção","governanca":"Governança","manutencao":"Manutenção","cozinha":"Alimentos e bebidas"}', array['operacao','painel','relatorios'])
on conflict (codigo) do nothing;

-- Apenas o catálogo padrão é público. Escolhas e setores de cada empresa são privados.
alter table public.suiri_modelos_segmento enable row level security;
revoke all on public.suiri_modelos_segmento from public, anon, authenticated;
grant select on public.suiri_modelos_segmento to anon, authenticated;
do $$
begin
    if not exists (select 1 from pg_policies where schemaname = 'public'
        and tablename = 'suiri_modelos_segmento' and policyname = 'suiri_ler_modelos_segmento') then
        create policy suiri_ler_modelos_segmento on public.suiri_modelos_segmento
            for select to anon, authenticated using (true);
    end if;
end
$$;

do $$
declare tipo_empresa text;
begin
    select format_type(atttypid, atttypmod) into tipo_empresa from pg_attribute
    where attrelid = 'public.empresas'::regclass and attname = 'id';

    if tipo_empresa is null or tipo_empresa not in ('uuid', 'bigint', 'integer') then
        raise exception 'Tipo de empresas.id não suportado: %', tipo_empresa;
    end if;

    execute format($ddl$
        create table if not exists suiri_private.empresas_modelos (
            empresa_id %s primary key references public.empresas(id) on delete cascade,
            modelo text not null references public.suiri_modelos_segmento(codigo)
        )
    $ddl$, tipo_empresa);
    execute format($ddl$
        create table if not exists suiri_private.setores_empresa (
            empresa_id %s not null references public.empresas(id) on delete cascade,
            codigo text not null check (btrim(codigo) <> '' and codigo <> 'todos'),
            nome text not null check (nome = btrim(nome) and char_length(nome) between 1 and 80),
            primary key (empresa_id, codigo)
        )
    $ddl$, tipo_empresa);
end
$$;

alter table suiri_private.empresas_modelos enable row level security;
alter table suiri_private.setores_empresa enable row level security;
revoke all on suiri_private.empresas_modelos, suiri_private.setores_empresa from public, anon, authenticated;

-- Preserve os setores dos clientes atuais e dos registros históricos.
with legado(empresa_id, codigo) as (
    select e.id, base.codigo from public.empresas e
    cross join (values ('frente'), ('copa'), ('cozinha'), ('logistica')) base(codigo)
    where not exists(select 1 from suiri_private.empresas_modelos m where m.empresa_id = e.id)
    union
    select empresa_id, setor from public.perfis
    union
    select empresa_id, setor_destinado from public.tarefas
    union
    select empresa_id, setor_destino from public.avisos
)
insert into suiri_private.setores_empresa (empresa_id, codigo, nome)
select empresa_id, codigo, case codigo
    when 'frente' then 'Frente (Salão)'
    when 'copa' then 'Copa'
    when 'cozinha' then 'Cozinha'
    when 'logistica' then 'Logística'
    else btrim(left(initcap(btrim(codigo)), 80)) end
from legado
where empresa_id is not null and btrim(codigo) <> '' and codigo <> 'todos'
on conflict (empresa_id, codigo) do nothing;

create or replace function suiri_private.aplicar_modelo_empresa(p_empresa text, p_modelo text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
    empresa public.empresas.id%type;
    setores jsonb;
begin
    select id into empresa from public.empresas where id::text = p_empresa;
    if empresa is null then raise exception 'Empresa não vinculada.' using errcode = '42501'; end if;

    perform pg_advisory_xact_lock(hashtextextended('suiri-setores-' || p_empresa, 0));
    if p_modelo is null then
        setores := '{"frente":"Frente (Salão)","copa":"Copa","cozinha":"Cozinha","logistica":"Logística"}';
    else
        select m.setores into setores from public.suiri_modelos_segmento m where codigo = p_modelo;
        if setores is null then raise exception 'Modelo de empresa inválido.' using errcode = '22023'; end if;

        insert into suiri_private.empresas_modelos (empresa_id, modelo)
        values (empresa, p_modelo)
        on conflict (empresa_id) do update set modelo = excluded.modelo;
    end if;

    insert into suiri_private.setores_empresa (empresa_id, codigo, nome)
    select empresa, item.key, item.value
    from jsonb_each_text(setores) item
    where not exists (
        select 1 from suiri_private.setores_empresa existente
        where existente.empresa_id = empresa and lower(existente.nome) = lower(item.value)
    )
    on conflict (empresa_id, codigo) do nothing;
end
$$;

create or replace function suiri_private.ler_setores_empresa()
returns jsonb language sql stable security definer set search_path = ''
as $$
    select jsonb_build_object(
        'modelo', escolha.modelo,
        'ordem_telas', coalesce(modelo.ordem_telas, array[]::text[]),
        'setores', coalesce((
            select jsonb_agg(jsonb_build_object('codigo', s.codigo, 'nome', s.nome) order by s.nome, s.codigo)
            from suiri_private.setores_empresa s where s.empresa_id = perfil.empresa_id
        ), '[]'::jsonb)
    )
    from suiri_private.perfil_vinculado perfil
    left join suiri_private.empresas_modelos escolha on escolha.empresa_id = perfil.empresa_id
    left join public.suiri_modelos_segmento modelo on modelo.codigo = escolha.modelo
$$;

create or replace function suiri_private.escolher_modelo_empresa(p_modelo text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
    if not suiri_private.admin() then
        raise exception 'Apenas administradores podem aplicar o modelo.' using errcode = '42501';
    end if;
    if p_modelo is null then
        raise exception 'Escolha um modelo de empresa.' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('suiri-setores-' || suiri_private.empresa(), 0));
    if not suiri_private.admin() then
        raise exception 'Apenas administradores podem aplicar o modelo.' using errcode = '42501';
    end if;
    perform suiri_private.aplicar_modelo_empresa(suiri_private.empresa(), p_modelo);
    return suiri_private.ler_setores_empresa();
end
$$;

create or replace function suiri_private.salvar_setor_empresa(p_codigo text, p_nome text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
    empresa public.empresas.id%type;
    nome_limpo text := btrim(p_nome);
begin
    select empresa_id into empresa from suiri_private.perfil_vinculado where is_admin;
    if empresa is null then
        raise exception 'Apenas administradores podem editar setores.' using errcode = '42501';
    end if;
    if nome_limpo is null or char_length(nome_limpo) not between 1 and 80 then
        raise exception 'Informe o nome do setor com 1 a 80 caracteres.' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended('suiri-setores-' || empresa::text, 0));
    if not exists(select 1 from suiri_private.perfil_vinculado p where p.empresa_id = empresa and p.is_admin) then
        raise exception 'Apenas administradores podem editar setores.' using errcode = '42501';
    end if;
    if exists (select 1 from suiri_private.setores_empresa s
        where s.empresa_id = empresa and s.codigo is distinct from p_codigo and lower(s.nome) = lower(nome_limpo)) then
        raise exception 'Já existe um setor com esse nome.' using errcode = '23505';
    end if;

    if p_codigo is null then
        insert into suiri_private.setores_empresa (empresa_id, codigo, nome)
        values (empresa, gen_random_uuid()::text, nome_limpo);
    else
        update suiri_private.setores_empresa set nome = nome_limpo
        where empresa_id = empresa and codigo = p_codigo;
        if not found then raise exception 'Setor não encontrado nesta empresa.' using errcode = '22023'; end if;
    end if;
    return suiri_private.ler_setores_empresa();
end
$$;

create or replace function public.suiri_setores_empresa_v1()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select suiri_private.ler_setores_empresa() $$;

create or replace function public.suiri_aplicar_modelo_empresa_v1(p_modelo text)
returns jsonb language sql security invoker set search_path = ''
as $$ select suiri_private.escolher_modelo_empresa(p_modelo) $$;

create or replace function public.suiri_salvar_setor_empresa_v1(p_codigo text, p_nome text)
returns jsonb language sql security invoker set search_path = ''
as $$ select suiri_private.salvar_setor_empresa(p_codigo, p_nome) $$;

revoke all on function suiri_private.aplicar_modelo_empresa(text, text) from public, anon, authenticated;
revoke all on function suiri_private.ler_setores_empresa(), suiri_private.escolher_modelo_empresa(text),
    suiri_private.salvar_setor_empresa(text, text), public.suiri_setores_empresa_v1(),
    public.suiri_aplicar_modelo_empresa_v1(text), public.suiri_salvar_setor_empresa_v1(text, text)
from public, anon, authenticated;
grant execute on function suiri_private.ler_setores_empresa(), suiri_private.escolher_modelo_empresa(text),
    suiri_private.salvar_setor_empresa(text, text), public.suiri_setores_empresa_v1(),
    public.suiri_aplicar_modelo_empresa_v1(text), public.suiri_salvar_setor_empresa_v1(text, text)
to authenticated;

-- Aplica o modelo somente quando o cadastro cria um novo CNPJ.
create or replace function suiri_private.vincular_usuario(p_usuario uuid,p_cnpj text,p_nome text,p_empresa jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare c text:=regexp_replace(upper(p_cnpj),'[^A-Z0-9]','','g');eid text;primeiro boolean;reg public.perfis;modelo text;begin
 if p_usuario is null or not exists(select 1 from auth.users where id=p_usuario)then raise exception 'Usuário inválido.';end if;
 if not suiri_private.cnpj_valido(c) then raise exception 'CNPJ inválido.';end if;
 if length(btrim(p_nome)) not between 1 and 180 then raise exception 'Nome obrigatório (até 180 caracteres).';end if;
 perform pg_advisory_xact_lock(hashtext('suiri-cnpj-'||c));
 -- Lock the same user too: two tabs cannot enroll it into different companies.
 perform pg_advisory_xact_lock(hashtext('suiri-user-'||p_usuario::text));
 select * into reg from public.perfis where id=p_usuario for update;
 if reg.empresa_id is not null then return jsonb_build_object('empresa_id',reg.empresa_id,'is_admin',reg.is_admin);end if;
 select id::text into eid from public.empresas where cnpj=c for update;
 if eid is null then
  if length(btrim(coalesce(p_empresa->>'nome_fantasia',''))) not between 1 and 180 then raise exception 'Nome da empresa obrigatório. Consulte o CNPJ novamente.';end if;
  insert into public.empresas(cnpj,nome_fantasia,razao_social,telefone,endereco) values(c,left(btrim(p_empresa->>'nome_fantasia'),180),left(p_empresa->>'razao_social',250),left(p_empresa->>'telefone',40),left(p_empresa->>'endereco',500)) returning id::text into eid;
  select codigo into modelo from public.suiri_modelos_segmento where codigo = p_empresa->>'modelo';
  perform suiri_private.aplicar_modelo_empresa(eid, modelo);
 end if;
 primeiro:=not exists(select 1 from public.perfis where empresa_id::text=eid);
 perform set_config('suiri.interno','sim',true);
 if reg.id is null then
  insert into public.perfis(id,nome,setor,empresa_id,is_admin,is_socio,is_gerente,pode_fechar_caixa,cargo)
  select p_usuario,btrim(p_nome),'frente',p.empresa_id,primeiro,false,false,primeiro,case when primeiro then 'adm' else 'staff' end
  from jsonb_populate_record(null::public.perfis,jsonb_build_object('empresa_id',eid))p;
 else
  update public.perfis set nome=btrim(p_nome),empresa_id=(select p.empresa_id from jsonb_populate_record(null::public.perfis,jsonb_build_object('empresa_id',eid))p),is_admin=primeiro,is_socio=false,is_gerente=false,pode_fechar_caixa=primeiro,cargo=case when primeiro then 'adm' else 'staff' end,permissoes_socio=default,permissoes_gerente=default where id=p_usuario;
 end if;
 perform set_config('suiri.interno','nao',true);
 return jsonb_build_object('empresa_id',eid,'is_admin',primeiro);
end $$;
revoke all on function suiri_private.vincular_usuario(uuid,text,text,jsonb) from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
