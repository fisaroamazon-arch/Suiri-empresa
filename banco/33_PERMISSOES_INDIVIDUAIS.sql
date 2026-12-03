begin;

-- NULL mantém as concessões de instalações anteriores até editar a ficha.
alter table public.perfis add column if not exists suiri_permissoes_individuais jsonb;
alter table public.perfis drop constraint if exists suiri_permissoes_individuais_validas;
alter table public.perfis add constraint suiri_permissoes_individuais_validas check (
    suiri_permissoes_individuais is null or (
        jsonb_typeof(suiri_permissoes_individuais) = 'array' and
        '["tarefas","avisos","ponto","inspecao","setores","gestao","compras","contas","fechar_caixa","financeiro","relatorios"]'::jsonb
            @> suiri_permissoes_individuais
    )
);

create or replace view suiri_private.perfil_vinculado with (security_invoker = true) as
select p.id, p.empresa_id, p.is_admin, p.is_socio, p.is_gerente,
    p.permissoes_socio, p.permissoes_gerente, p.pode_fechar_caixa, p.suiri_permissoes_individuais
from public.perfis p join suiri_private.vinculos_empresa v
    on v.usuario_id = p.id and v.empresa_id = p.empresa_id
where p.id = (select auth.uid()) and v.ativo;

create or replace function suiri_private.permissao(p_chave text)
returns boolean language sql stable security definer set search_path = '' as $$
    select coalesce((
        select is_admin or case when suiri_permissoes_individuais is not null
            then suiri_permissoes_individuais ? p_chave
            else (is_socio and coalesce(to_jsonb(permissoes_socio), '[]'::jsonb) ? p_chave)
                or (is_gerente and coalesce(to_jsonb(permissoes_gerente), '[]'::jsonb) ? p_chave)
                or (p_chave = 'fechar_caixa' and pode_fechar_caixa)
            end
        from suiri_private.perfil_vinculado
    ), false)
$$;

create or replace function suiri_private.acesso_empresa()
returns jsonb language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'usuario_id', id, 'empresa_id', empresa_id::text,
        'is_admin', is_admin, 'is_socio', is_socio, 'is_gerente', is_gerente,
        'permissoes_socio', permissoes_socio, 'permissoes_gerente', permissoes_gerente,
        'pode_fechar_caixa', pode_fechar_caixa, 'suiri_permissoes_individuais', suiri_permissoes_individuais
    )
    from suiri_private.perfil_vinculado
$$;

create or replace function suiri_private.limitar_concessoes_perfil()
returns trigger language plpgsql set search_path = '' as $$
begin
    if tg_op = 'INSERT' or new.empresa_id is distinct from old.empresa_id then
        new.suiri_permissoes_individuais := null;
    end if;
    return new;
end
$$;
revoke all on function suiri_private.limitar_concessoes_perfil() from public, anon, authenticated;
create or replace trigger suiri_z_limitar_concessoes_perfil
before insert or update of empresa_id on public.perfis
for each row execute function suiri_private.limitar_concessoes_perfil();

alter policy suiri_ler on public.livro_ponto using (
    empresa_id::text = (select suiri_private.empresa()) and (
        perfil_id = (select auth.uid())
        or (select suiri_private.permissao('ponto') or suiri_private.permissao('financeiro')
            or suiri_private.permissao('relatorios'))
        or ((select suiri_private.permissao('inspecao'))
            and data_registro = (now() at time zone 'America/Sao_Paulo')::date)
    )
);

-- Ao vivo lê o diretório e a presença, sem acesso aos contratos completos.
alter policy suiri_ler on public.perfis using (
    id = (select auth.uid()) or (empresa_id::text = (select suiri_private.empresa()) and
        (select suiri_private.permissao('financeiro') or suiri_private.permissao('relatorios')
            or suiri_private.admin()))
);
alter policy suiri_alterar on public.perfis using (
    empresa_id::text = (select suiri_private.empresa()) and
    (id = (select auth.uid()) or (select suiri_private.permissao('financeiro')))
);
create or replace function suiri_private.proteger_perfil()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
    permitidas text[] := array['nome','telefone_whatsapp','avatar_url'];
begin
    if current_setting('suiri.interno',true) = 'sim' then return new; end if;
    if tg_op = 'INSERT' then
        new.is_admin := false; new.is_socio := false; new.is_gerente := false; new.pode_fechar_caixa := false;
        new.permissoes_socio := (select p.permissoes_socio from jsonb_populate_record(null::public.perfis,'{"permissoes_socio":[]}') p);
        new.permissoes_gerente := (select p.permissoes_gerente from jsonb_populate_record(null::public.perfis,'{"permissoes_gerente":[]}') p);
        new.cargo := 'staff';
        return new;
    end if;
    if new.id <> old.id or new.empresa_id is distinct from old.empresa_id then
        raise exception 'Não é permitido transferir a identidade ou a empresa do perfil.';
    end if;
    if old.is_admin and not coalesce(new.is_admin,false) then
        perform pg_advisory_xact_lock(hashtext('suiri-admin-' || old.empresa_id::text));
        if (select count(*) from public.perfis where empresa_id = old.empresa_id and is_admin) < 2 then
            raise exception 'A empresa precisa manter pelo menos um administrador.';
        end if;
    end if;
    if suiri_private.admin() then return new; end if;
    if new.id <> auth.uid() then
        permitidas := array[]::text[];
        if suiri_private.permissao('financeiro') then
            permitidas := permitidas || array['tipo_contrato','data_admissao','salario_base','valor_diaria','dias_folga_semana'];
        end if;
        if suiri_private.permissao('setores') then permitidas := permitidas || array['setor']; end if;
    end if;
    if (to_jsonb(new) - permitidas) is distinct from (to_jsonb(old) - permitidas) then
        raise exception 'Alteração de perfil ou permissões não autorizada.' using errcode = '42501';
    end if;
    return new;
end
$$;

create or replace function suiri_private.equipe()
returns jsonb language sql stable security definer set search_path = '' as $$
    select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'nome',p.nome,'setor',p.setor,
        'avatar_url',p.avatar_url,'is_admin',p.is_admin,'is_socio',p.is_socio,'is_gerente',p.is_gerente,
        'suiri_livre_ponto',p.suiri_livre_ponto,'suiri_cargo_personalizado',p.suiri_cargo_personalizado)
        || case when acesso.painel then jsonb_build_object('tipo_contrato',p.tipo_contrato,'dias_folga_semana',p.dias_folga_semana)
            else '{}'::jsonb end order by p.nome, p.id), '[]')
    from public.perfis p cross join (select suiri_private.permissao('inspecao') as painel) acesso
    where p.empresa_id::text = suiri_private.empresa()
$$;

create or replace function suiri_private.transferir_setor(p_perfil uuid, p_setor text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
    if not suiri_private.permissao('setores') then
        raise exception 'Sem permissão para transferir colaboradores.' using errcode = '42501';
    end if;
    if not exists (
        select 1 from jsonb_array_elements(suiri_private.ler_setores_empresa()->'setores') as setor
        where setor->>'codigo' = p_setor
    ) then
        raise exception 'Selecione um setor da empresa.' using errcode = '22023';
    end if;
    update public.perfis p set setor = p_setor where p.id = p_perfil
        and p.empresa_id::text = suiri_private.empresa()
        and exists (select 1 from suiri_private.vinculos_empresa v
            where v.usuario_id = p.id and v.empresa_id = p.empresa_id and v.ativo);
    return found;
end
$$;
create or replace function public.suiri_transferir_setor_v1(p_perfil uuid, p_setor text)
returns boolean language sql security invoker set search_path = '' as $$
    select suiri_private.transferir_setor(p_perfil, p_setor)
$$;
revoke all on function suiri_private.transferir_setor(uuid,text), public.suiri_transferir_setor_v1(uuid,text)
    from public, anon, authenticated;
grant execute on function suiri_private.transferir_setor(uuid,text), public.suiri_transferir_setor_v1(uuid,text)
    to authenticated;

create or replace function suiri_private.comercial()
returns boolean language sql stable security definer set search_path = '' as $$
    select suiri_private.permissao('gestao')
$$;
create or replace function suiri_private.pode_revisar_consumo()
returns boolean language sql stable security definer set search_path = '' as $$
    select suiri_private.permissao('financeiro') or suiri_private.permissao('compras')
$$;

alter policy suiri_ler on public.contas_pagar using (
    empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.permissao('contas'))
);
alter policy suiri_inserir on public.contas_pagar with check (
    empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.permissao('contas'))
);
alter policy suiri_alterar on public.contas_pagar using (
    empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.permissao('contas'))
) with check (
    empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.permissao('contas'))
);
alter policy suiri_apagar on public.contas_pagar using (
    empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.permissao('contas'))
);
alter policy suiri_ler on public.pedidos_compra using (
    empresa_id::text = (select suiri_private.empresa()) and
    (criado_por = (select auth.uid()) or (select suiri_private.permissao('compras') or suiri_private.permissao('relatorios')))
);
alter policy suiri_alterar on public.pedidos_compra using (
    empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.permissao('compras'))
) with check (
    empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.permissao('compras'))
);
alter policy suiri_apagar on public.pedidos_compra using (
    empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.permissao('compras'))
);
alter policy suiri_inserir on public.cardapio_consumo with check (
    empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.permissao('compras'))
);
alter policy suiri_alterar on public.cardapio_consumo using (
    empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.permissao('compras'))
) with check (
    empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.permissao('compras'))
);
alter policy suiri_apagar on public.cardapio_consumo using (
    empresa_id::text = (select suiri_private.empresa()) and (select suiri_private.permissao('compras'))
);
alter policy suiri_ler on public.avisos using (
    empresa_id::text = (select suiri_private.empresa()) and (
        destinado_a = (select auth.uid()) or criado_por = (select auth.uid())
        or (destinado_a is null and (ponto_freelance_id is null or (select suiri_private.permissao('ponto'))))
    )
);
alter policy suiri_apagar on public.avisos using (
    empresa_id::text = (select suiri_private.empresa()) and (
        (select suiri_private.permissao('avisos'))
        or (ponto_freelance_id is not null and (select suiri_private.permissao('ponto')))
        or (tarefa_autonoma_id is not null and (select suiri_private.permissao('tarefas')))
    )
);
alter policy suiri_inserir on public.avisos with check (
    empresa_id::text = (select suiri_private.empresa()) and criado_por = (select auth.uid())
    and ((select suiri_private.permissao('avisos')) or destinado_a is not null or (
        tarefa_autonoma_id is not null and exists (
            select 1 from public.tarefas t
            where t.id = tarefa_autonoma_id and t.empresa_id = avisos.empresa_id
                and t.assumido_por = (select auth.uid()) and t.status = 'aguardando_aprovacao'
        )
    ))
);

create or replace function suiri_private.importar(p_itens jsonb,p_atualizar boolean) returns integer language plpgsql security definer set search_path='' as $$
declare i jsonb;n text;v numeric;contador int:=0;begin
 if not suiri_private.permissao('compras') then raise exception 'Sem permissão para gerir o catálogo.' using errcode = '42501'; end if;
 if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) not between 1 and 500 then raise exception 'Envie de 1 a 500 itens.';end if;
 perform pg_advisory_xact_lock(hashtext('suiri-catalogo-'||suiri_private.empresa()));
 for i in select value from jsonb_array_elements(p_itens)loop
  n:=btrim(i->>'nome_item');v:=(i->>'valor_padrao')::numeric;
  if n is null or length(n) not between 1 and 180 or v is null or v<=0 or v>999999999.99 or v<>round(v,2)then raise exception 'Nome ou preço de item inválido.';end if;
  if exists(select 1 from public.cardapio_consumo where empresa_id::text=suiri_private.empresa() and lower(btrim(nome_item))=lower(n))then
   if p_atualizar then update public.cardapio_consumo set valor_padrao=v,ativo=true where empresa_id::text=suiri_private.empresa() and lower(btrim(nome_item))=lower(n);end if;
  else
   insert into public.cardapio_consumo(empresa_id,nome_item,valor_padrao,ativo)select p.empresa_id,n,v,true from jsonb_populate_record(null::public.cardapio_consumo,jsonb_build_object('empresa_id',suiri_private.empresa()))p;
  end if;contador:=contador+1;
 end loop;return contador;
end $$;

alter policy suiri_categorias_ler on public.suiri_categorias using (
    empresa_id::text = (select suiri_private.empresa())
    and (tipo = 'produto' or (select suiri_private.permissao('gestao') or suiri_private.permissao('contas')))
);
alter policy suiri_categorias_criar on public.suiri_categorias with check (
    empresa_id::text = (select suiri_private.empresa()) and case when tipo = 'produto'
        then (select suiri_private.permissao('compras'))
        else (select suiri_private.permissao('gestao') or suiri_private.permissao('contas')) end
);
alter policy suiri_categorias_renomear on public.suiri_categorias using (
    empresa_id::text = (select suiri_private.empresa()) and case when tipo = 'produto'
        then (select suiri_private.permissao('compras'))
        else (select suiri_private.permissao('gestao') or suiri_private.permissao('contas')) end
);

create or replace function suiri_private.push_permite(p public.perfis, tipo text, dados jsonb)
returns boolean language sql stable set search_path = ''
as $$
    select coalesce(case (case when tipo in ('pontoPausa','pontoRetorno') then 'pontoEntrada' else tipo end)
        when 'mensagem' then p.id::text = dados->>'destinado_a'
        when 'mural' then coalesce(dados->>'setor_destino', '') in ('', 'todos', p.setor)
            or gestao or permissoes ? 'avisos'
        when 'aprovacao' then (p.is_admin or permissoes ?| array['tarefas','ponto']) and (dados->>'destinado_a' is null or p.id::text = dados->>'destinado_a')
        when 'revisao' then case when dados->>'status' = 'pendente' then p.is_admin or permissoes ?| array['compras','financeiro'] else p.id::text = dados->>'perfil_id' end
        when 'consumo' then p.id::text = dados->>'perfil_id' or p.is_admin or permissoes ?| array['financeiro','relatorios']
        when 'pontoEntrada' then p.id::text = dados->>'perfil_id' or p.is_admin or permissoes ?| array['ponto','inspecao','financeiro','relatorios']
        when 'pontoSaida' then p.id::text = dados->>'perfil_id' or p.is_admin or permissoes ?| array['ponto','inspecao','financeiro','relatorios']
        when 'pedido' then p.id::text = dados->>'criado_por' or p.is_admin or permissoes ? 'compras'
        when 'atraso' then p.is_admin or permissoes ? 'contas'
        when 'vencimento' then p.is_admin or permissoes ? 'contas'
        when 'pagamento' then p.is_admin or permissoes ? 'contas'
        when 'tarefaInicio' then p.is_admin or permissoes ?| array['tarefas','inspecao']
            or p.id::text = dados->>'assumido_por'
        when 'tarefaFim' then p.is_admin or permissoes ?| array['tarefas','inspecao']
            or p.id::text = dados->>'suiri_finalizado_por'
        else false end, false)
    from lateral (
        select p.is_admin as gestao,
            coalesce(p.suiri_permissoes_individuais,
            (case when p.is_socio then coalesce(to_jsonb(p.permissoes_socio), '[]') else '[]' end)
            || (case when p.is_gerente then coalesce(to_jsonb(p.permissoes_gerente), '[]') else '[]' end)) as permissoes
    ) acesso
$$;

notify pgrst, 'reload schema';
commit;
