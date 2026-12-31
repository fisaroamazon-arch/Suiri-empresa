-- Reinício gerencial. Não altera os privilégios gerais de UPDATE ou DELETE.
create table if not exists suiri_private.reinicios_gestao (
    empresa text not null, tarefa uuid not null, autor uuid not null,
    estado_anterior text not null, execucao uuid, registrado_em timestamptz not null default clock_timestamp()
);
revoke all on suiri_private.reinicios_gestao from public, anon, authenticated;
alter table suiri_private.reinicios_gestao enable row level security;

create or replace function suiri_private.reiniciar_missao_gestao(
    p_empresa text, p_tarefa uuid, p_estado text, p_execucao uuid, p_inicio timestamptz, p_fim timestamptz
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
    u uuid := auth.uid();
    anterior text := current_setting('suiri.interno',true);
    t public.tarefas%rowtype;
begin
    if u is null or p_empresa is null or not exists (
        select 1 from suiri_private.perfil_vinculado p
        where p.id=u and p.empresa_id::text=p_empresa
          and (p.is_admin is true or p.is_gerente is true or p.is_socio is true)
    ) then
        raise exception 'Reinício reservado à gestão da empresa.' using errcode='42501';
    end if;
    if p_estado is null or p_estado not in ('em_andamento','concluida') then return false; end if;
    select * into t from public.tarefas where id=p_tarefa and empresa_id::text=p_empresa for update;
    if not found or t.status is distinct from p_estado
        or t.suiri_execucao_pontos is distinct from p_execucao
        or t.hora_inicio is distinct from p_inicio or t.hora_fim is distinct from p_fim then return false;
    end if;

    -- A mesma limpeza de pausas, subitens e relógios usada no reinício programado.
    perform set_config('suiri.interno','sim',true);
    update public.tarefas set status='pendente',assumido_por=null,ajudantes=default,
        hora_inicio=null,hora_fim=null where id=t.id and empresa_id=t.empresa_id;
    if not found then raise exception 'Tarefa indisponível.'; end if;
    perform set_config('suiri.interno',coalesce(anterior,''),true);
    insert into suiri_private.reinicios_gestao(empresa,tarefa,autor,estado_anterior,execucao)
        values(p_empresa,t.id,u,t.status,t.suiri_execucao_pontos);
    return true;
end;
$$;
revoke all on function suiri_private.reiniciar_missao_gestao(text,uuid,text,uuid,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function suiri_private.reiniciar_missao_gestao(text,uuid,text,uuid,timestamptz,timestamptz) to authenticated;
create or replace function public.suiri_reiniciar_missao_gestao_v1(
    p_empresa text, p_tarefa uuid, p_estado text, p_execucao uuid, p_inicio timestamptz, p_fim timestamptz
) returns boolean language sql security invoker set search_path = '' as $$
    select suiri_private.reiniciar_missao_gestao(p_empresa,p_tarefa,p_estado,p_execucao,p_inicio,p_fim)
$$;
revoke all on function public.suiri_reiniciar_missao_gestao_v1(text,uuid,text,uuid,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.suiri_reiniciar_missao_gestao_v1(text,uuid,text,uuid,timestamptz,timestamptz) to authenticated;
notify pgrst, 'reload schema';
