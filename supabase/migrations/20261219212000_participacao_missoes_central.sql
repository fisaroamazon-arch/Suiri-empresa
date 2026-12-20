-- Suíri Empresa 4.4.36 — participação em missões independente do livro ponto
-- Retrocompatível: nenhum integrante existente é desativado automaticamente.
begin;
alter table public.perfis add column if not exists suiri_participa_missoes boolean not null default true;

create or replace function suiri_private.validar_opcao_participacao_missao()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if tg_op = 'INSERT' then
        new.suiri_participa_missoes := true;
        return new;
    end if;
    if new.suiri_participa_missoes is not distinct from old.suiri_participa_missoes then return new; end if;
    -- Controles existentes de perfil continuam protegendo identidade e empresa.
    if auth.uid() is not null and (not suiri_private.admin() or old.empresa_id::text is distinct from suiri_private.empresa()) then
        raise exception 'Somente a administração pode alterar a participação nas missões.' using errcode = '42501';
    end if;
    if not new.suiri_participa_missoes and exists (
        select 1 from public.tarefas t
        where t.empresa_id = old.empresa_id and t.status = 'em_andamento'
        and (t.assumido_por = old.id or coalesce(to_jsonb(t.ajudantes), '[]'::jsonb) ? old.id::text)
    ) then
        raise exception 'Conclua ou transfira as missões em andamento antes de desativar a participação.' using errcode = '23514';
    end if;
    return new;
end $$;
revoke all on function suiri_private.validar_opcao_participacao_missao() from public, anon, authenticated;
create or replace trigger suiri_validar_opcao_participacao_missao
before insert or update of suiri_participa_missoes on public.perfis
for each row execute function suiri_private.validar_opcao_participacao_missao();

-- Bloqueio compartilhado do cadastro serializa início/união com a desativação.
-- Não altera autoria, tempo, aprovação ou histórico das missões concluídas.
create or replace function suiri_private.verificar_elegibilidade_missao()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    participante uuid;
    habilitado boolean;
    equipe jsonb := coalesce(to_jsonb(new.ajudantes), '[]'::jsonb);
begin
    if new.status = 'em_andamento' then
        if jsonb_typeof(equipe) <> 'array' then
            raise exception 'Equipe da missão inválida.' using errcode='22023';
        end if;
        for participante in
            select distinct id from (
                select new.assumido_por id
                union all select value::uuid from jsonb_array_elements_text(equipe)
            ) pessoas where id is not null order by id
        loop
            select p.suiri_participa_missoes into habilitado from public.perfis p
            where p.id = participante and p.empresa_id = new.empresa_id for share;
            if habilitado is distinct from true then
                raise exception 'Este perfil não participa de missões ou não pertence à empresa.' using errcode='42501';
            end if;
        end loop;
    end if;
    -- Novas designações não devem selecionar um integrante desabilitado.
    if new.destinado_a is not null and (tg_op = 'INSERT' or new.destinado_a is distinct from old.destinado_a) then
        select p.suiri_participa_missoes into habilitado from public.perfis p
        where p.id = new.destinado_a and p.empresa_id = new.empresa_id for share;
        if habilitado is distinct from true then
            raise exception 'Selecione um integrante que participe de missões.' using errcode='42501';
        end if;
    end if;
    return new;
end $$;
revoke all on function suiri_private.verificar_elegibilidade_missao() from public, anon, authenticated;
create or replace trigger suiri_z_verificar_elegibilidade_missao
before insert or update on public.tarefas for each row
execute function suiri_private.verificar_elegibilidade_missao();

-- Manter contrato do diretório básico e adicionar somente o indicador não sensível.
CREATE OR REPLACE FUNCTION suiri_private.equipe()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'nome',p.nome,'setor',p.setor,
        'avatar_url',p.avatar_url,'is_admin',p.is_admin,'is_socio',p.is_socio,'is_gerente',p.is_gerente,
        'suiri_livre_ponto',p.suiri_livre_ponto,'suiri_participa_missoes',p.suiri_participa_missoes,'suiri_cargo_personalizado',p.suiri_cargo_personalizado)
        || case when acesso.painel then jsonb_build_object('tipo_contrato',p.tipo_contrato,'dias_folga_semana',p.dias_folga_semana)
            else '{}'::jsonb end order by p.nome, p.id), '[]')
    from public.perfis p cross join (select suiri_private.permissao('inspecao') as painel) acesso
    where p.empresa_id::text = suiri_private.empresa()
$function$;

-- Ranking atual não exibe integrantes desabilitados. Relatórios históricos seguem
-- consultando execuções já arquivadas e não são reescritos.
CREATE OR REPLACE FUNCTION suiri_private.calcular_campeoes_mes()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    with periodo as (
        select e.id empresa_id, date_trunc('month',now() at time zone 'America/Sao_Paulo') inicio
        from public.empresas e where auth.uid() is not null and e.id::text=suiri_private.empresa()
    ), ranking as (
        select p.id, p.nome, coalesce(pt.total,0) as total,
            case when pt.total>0 then dense_rank() over(order by pt.total desc nulls last) end as posicao
        from periodo d
        join public.perfis p on p.empresa_id=d.empresa_id and p.suiri_participa_missoes
        left join suiri_private.total_pontos_jornada(d.inicio at time zone 'America/Sao_Paulo',
            (d.inicio+interval '1 month') at time zone 'America/Sao_Paulo') pt on pt.perfil_id=p.id
    )
    select jsonb_build_object(
        'mes',(select to_char(inicio,'YYYY-MM') from periodo),
        'participantes',coalesce(jsonb_agg(jsonb_build_object('nome',nome,'pontos',total/100.0,
            'posicao',posicao,'voce',id=auth.uid()) order by total desc,lower(nome),id),'[]'::jsonb)
    ) from ranking
$function$;

commit;
