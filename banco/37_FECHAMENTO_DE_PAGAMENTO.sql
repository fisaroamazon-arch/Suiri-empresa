begin;

create table if not exists suiri_private.fechamentos_pagamento (
    id uuid primary key default gen_random_uuid(),
    empresa text not null,
    perfil_id uuid not null references public.perfis(id) on delete cascade,
    criado_por uuid references public.perfis(id) on delete set null,
    inicio date not null,
    fim date not null check (fim >= inicio),
    fechado_em timestamptz not null default now(),
    resumo jsonb not null,
    conta_id text,
    unique (empresa, perfil_id, inicio, fim)
);

alter table suiri_private.fechamentos_pagamento enable row level security;
revoke all on suiri_private.fechamentos_pagamento from public, anon, authenticated;

alter table public.itens_comprados
    add column if not exists suiri_fechamento_pagamento uuid references suiri_private.fechamentos_pagamento(id) on delete set null;
alter table public.vales
    add column if not exists suiri_fechamento_pagamento uuid references suiri_private.fechamentos_pagamento(id) on delete set null;

create or replace function suiri_private.proteger_baixa_pagamento()
returns trigger language plpgsql set search_path = '' as $$
begin
    if current_user in ('authenticated','anon') and (
        (tg_op = 'INSERT' and new.suiri_fechamento_pagamento is not null)
        or (tg_op = 'UPDATE' and new.suiri_fechamento_pagamento is distinct from old.suiri_fechamento_pagamento)
    ) then
        raise exception 'A baixa deve ser feita no fechamento de pagamento.' using errcode = '42501';
    end if;
    return new;
end
$$;
revoke all on function suiri_private.proteger_baixa_pagamento() from public, anon, authenticated;
create or replace trigger suiri_proteger_baixa_pagamento
    before insert or update of suiri_fechamento_pagamento on public.vales
    for each row execute function suiri_private.proteger_baixa_pagamento();
create or replace trigger suiri_proteger_baixa_pagamento
    before insert or update of suiri_fechamento_pagamento on public.itens_comprados
    for each row execute function suiri_private.proteger_baixa_pagamento();

create or replace function suiri_private.fechar_pagamento(
    p_perfil uuid, p_inicio date, p_fim date, p_previa text, p_lancar_conta boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
    empresa_atual text := suiri_private.empresa();
    usuario uuid := auth.uid();
    pessoa public.perfis%rowtype;
    anterior suiri_private.fechamentos_pagamento%rowtype;
    pagamento uuid;
    conta text;
    itens_vale jsonb;
    itens_consumo jsonb;
    total_vales numeric;
    total_consumo numeric;
    bruto numeric;
    liquido numeric;
    diarias integer;
    resumo jsonb;
    assinatura text;
    hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
    if usuario is null or empresa_atual is null or not coalesce(suiri_private.permissao('financeiro'),false) then
        raise exception 'Acesso ao fechamento de pagamento não permitido.' using errcode = '42501';
    end if;
    if p_inicio is null or p_fim is null or not isfinite(p_inicio) or not isfinite(p_fim) or p_inicio > p_fim then
        raise exception 'Escolha datas válidas para o início e o fim.' using errcode = '22023';
    end if;

    if p_previa is not null then
        perform pg_advisory_xact_lock(hashtextextended(empresa_atual || ':folha:' || p_perfil::text,0));
    end if;

    select p.* into pessoa from public.perfis p
        where p.id = p_perfil and p.empresa_id::text = empresa_atual;
    if not found then
        raise exception 'Colaborador não encontrado nesta empresa.' using errcode = '42501';
    end if;

    select f.* into anterior from suiri_private.fechamentos_pagamento f
        where f.empresa = empresa_atual and f.perfil_id = p_perfil
            and f.inicio <= p_fim and f.fim >= p_inicio
        order by f.inicio limit 1;
    if found then
        if anterior.inicio = p_inicio and anterior.fim = p_fim then
            return anterior.resumo || jsonb_build_object('fechado', true, 'conta_lancada', anterior.conta_id is not null);
        end if;
        raise exception 'O período cruza um pagamento já fechado (% a %).', to_char(anterior.inicio,'DD/MM/YYYY'), to_char(anterior.fim,'DD/MM/YYYY')
            using errcode = '23P01';
    end if;

    if p_previa is not null then
        perform 1 from public.vales v where v.empresa_id = pessoa.empresa_id and v.perfil_id = p_perfil
            and v.data_vale between p_inicio and p_fim and v.pago is not true order by v.id for update;
        perform 1 from public.itens_comprados c where c.empresa_id = pessoa.empresa_id and c.perfil_id = p_perfil
            and c.data_compra between p_inicio and p_fim and c.suiri_fechamento_pagamento is null order by c.id for update;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'data',v.data_vale,'nome',coalesce(v.observacao,'Vale'),'valor',v.valor)
            order by v.data_vale,v.id),'[]'::jsonb), round(coalesce(sum(v.valor),0),2)
        into itens_vale,total_vales from public.vales v
        where v.empresa_id = pessoa.empresa_id and v.perfil_id = p_perfil
            and v.data_vale between p_inicio and p_fim and v.pago is not true;
    select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'data',c.data_compra,'nome',c.descricao_item,'valor',c.valor_final)
            order by c.data_compra,c.id),'[]'::jsonb), round(coalesce(sum(c.valor_final),0),2)
        into itens_consumo,total_consumo from public.itens_comprados c
        where c.empresa_id = pessoa.empresa_id and c.perfil_id = p_perfil
            and c.data_compra between p_inicio and p_fim and c.suiri_fechamento_pagamento is null;

    if pessoa.tipo_contrato = 'freelance' then
        select count(distinct p.data_registro) into diarias from public.livro_ponto p
            where p.empresa_id = pessoa.empresa_id and p.perfil_id = p_perfil
                and p.data_registro between p_inicio and p_fim and p.status_turno = 'diaria_aprovada';
        bruto := round(diarias * coalesce(pessoa.valor_diaria,0),2);
    else
        bruto := round(coalesce(pessoa.salario_base,0),2);
    end if;
    liquido := bruto - total_vales - total_consumo;
    resumo := jsonb_build_object('perfil',p_perfil,'inicio',p_inicio,'fim',p_fim,'bruto',bruto,'diarias',diarias,
        'vales',itens_vale,'consumos',itens_consumo,'total_vales',total_vales,'total_consumo',total_consumo,'liquido',liquido);
    assinatura := md5(resumo::text);
    if p_previa is null then
        return resumo || jsonb_build_object('previa',assinatura,'fechado',false);
    end if;
    if assinatura <> p_previa then
        raise exception 'O pagamento mudou. Confira a nova prévia antes de fechar.' using errcode = '40001';
    end if;
    if bruto <= 0 or liquido < 0 then
        raise exception 'Confira o salário ou as diárias e os descontos antes de fechar.' using errcode = '22023';
    end if;
    if p_lancar_conta and (not coalesce(suiri_private.permissao('contas'),false) or liquido = 0) then
        raise exception 'O lançamento exige acesso a Contas e um valor líquido positivo.' using errcode = '42501';
    end if;
    if p_lancar_conta then
        insert into public.contas_pagar(empresa_id,fornecedor_descricao,valor,data_vencimento,
            categoria,status,criado_por,data_pagamento)
        values (pessoa.empresa_id,'Pagamento de colaborador · ' || to_char(p_inicio,'DD/MM/YYYY') || ' a ' || to_char(p_fim,'DD/MM/YYYY'),
            liquido,hoje,'Folha de pagamento','pago',usuario,hoje)
        returning id::text into conta;
    end if;
    insert into suiri_private.fechamentos_pagamento(empresa,perfil_id,criado_por,inicio,fim,resumo,conta_id)
        values(empresa_atual,p_perfil,usuario,p_inicio,p_fim,resumo,conta)
        returning id into pagamento;
    update public.vales v set pago = true,data_pagamento = now(),suiri_fechamento_pagamento = pagamento
        where v.empresa_id = pessoa.empresa_id and v.perfil_id = p_perfil and v.pago is not true
            and exists (select 1 from jsonb_array_elements(itens_vale) i where i->>'id' = v.id::text);
    update public.itens_comprados c set suiri_fechamento_pagamento = pagamento
        where c.empresa_id = pessoa.empresa_id and c.perfil_id = p_perfil and c.suiri_fechamento_pagamento is null
            and exists (select 1 from jsonb_array_elements(itens_consumo) i where i->>'id' = c.id::text);
    return resumo || jsonb_build_object('fechado',true,'conta_lancada',conta is not null);
end
$$;

create or replace function public.suiri_fechar_pagamento_v1(
    p_perfil uuid, p_inicio date, p_fim date, p_previa text default null, p_lancar_conta boolean default false
) returns jsonb language sql security invoker set search_path = '' as $$
    select suiri_private.fechar_pagamento(p_perfil,p_inicio,p_fim,p_previa,p_lancar_conta)
$$;

revoke all on function suiri_private.fechar_pagamento(uuid,date,date,text,boolean),
    public.suiri_fechar_pagamento_v1(uuid,date,date,text,boolean) from public, anon, authenticated;
grant execute on function suiri_private.fechar_pagamento(uuid,date,date,text,boolean),
    public.suiri_fechar_pagamento_v1(uuid,date,date,text,boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
