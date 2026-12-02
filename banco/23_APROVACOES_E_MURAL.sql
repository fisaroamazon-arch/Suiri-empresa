begin;

-- Serializa os avisos de uma mesma tarefa e aceita a repetição do aplicativo 4.4.14.
create or replace function suiri_private.evitar_aviso_tarefa_duplicado()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if new.tarefa_autonoma_id is null then return new; end if;
    perform 1 from public.tarefas t
    where t.id = new.tarefa_autonoma_id and t.empresa_id = new.empresa_id
        and t.autonoma and t.status = 'aguardando_aprovacao'
    for update;
    if not found or exists (
        select 1 from public.avisos a
        where a.tarefa_autonoma_id = new.tarefa_autonoma_id and a.empresa_id = new.empresa_id
    ) then return null; end if;
    return new;
end
$$;

create or replace trigger suiri_zz_aviso_tarefa_unico
    before insert on public.avisos for each row
    execute function suiri_private.evitar_aviso_tarefa_duplicado();

create or replace function suiri_private.criar_aviso_tarefa_autonoma(t public.tarefas)
returns void language plpgsql security definer set search_path = ''
as $$
declare
    autor uuid := coalesce(t.suiri_finalizado_por, t.assumido_por, t.criado_por);
    nome text;
    interno_anterior text := current_setting('suiri.interno', true);
begin
    if not coalesce(t.autonoma, false) or t.status is distinct from 'aguardando_aprovacao' then return; end if;
    select p.nome into nome from public.perfis p
    where p.id = autor and p.empresa_id = t.empresa_id;
    if not found then
        select p.id, p.nome into autor, nome from public.perfis p
        where p.id = t.criado_por and p.empresa_id = t.empresa_id;
    end if;
    if autor is null then return; end if;

    perform set_config('suiri.interno', 'sim', true);
    insert into public.avisos (empresa_id, titulo, mensagem, setor_destino, criado_por, lidos_por, tarefa_autonoma_id)
    values (t.empresa_id, 'Aprovação de tarefa: ' || t.titulo,
        coalesce(nullif(nome, ''), 'Colaborador') || ' enviou esta tarefa para aprovação.',
        'todos', autor, '{}', t.id);
    perform set_config('suiri.interno', coalesce(interno_anterior, 'nao'), true);
end
$$;

create or replace function suiri_private.avisar_aprovacao_tarefa()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if tg_op = 'INSERT' or old.status is distinct from new.status then
        perform suiri_private.criar_aviso_tarefa_autonoma(new);
    end if;
    return new;
end
$$;

create or replace trigger suiri_aviso_aprovacao_tarefa
    after insert or update of status on public.tarefas for each row
    when (new.autonoma and new.status = 'aguardando_aprovacao')
    execute function suiri_private.avisar_aprovacao_tarefa();

create or replace function suiri_private.remover_aviso_tarefa_excluida()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    delete from public.avisos where tarefa_autonoma_id = old.id and empresa_id = old.empresa_id;
    return old;
end
$$;

create or replace trigger suiri_remover_aviso_tarefa_excluida
    before delete on public.tarefas for each row
    when (old.autonoma)
    execute function suiri_private.remover_aviso_tarefa_excluida();

-- Recupera solicitações anteriores à migração sem duplicar um aviso existente.
select suiri_private.criar_aviso_tarefa_autonoma(t)
from public.tarefas t
where t.autonoma and t.status = 'aguardando_aprovacao'
    and not exists (select 1 from public.avisos a where a.tarefa_autonoma_id = t.id and a.empresa_id = t.empresa_id);

create or replace function public.suiri_avisos_operacionais_v1(p_desde timestamptz, p_apenas_pendentes boolean)
returns setof public.avisos
language sql stable security invoker set search_path = ''
as $$
    select a.* from public.avisos a
    where a.empresa_id::text = suiri_private.empresa()
      and (a.destinado_a is null or a.destinado_a = auth.uid())
      and case when a.tarefa_autonoma_id is not null then
          suiri_private.permissao('tarefas') and exists (
              select 1 from public.tarefas t where t.id = a.tarefa_autonoma_id
                  and t.empresa_id = a.empresa_id and t.autonoma and t.status = 'aguardando_aprovacao'
          )
      else
          (p_desde is null or a.criado_em >= p_desde)
          and (not p_apenas_pendentes or a.ponto_freelance_id is not null
               or not (coalesce(to_jsonb(a.lidos_por),'[]'::jsonb) ? auth.uid()::text))
      end
$$;

revoke all on function suiri_private.evitar_aviso_tarefa_duplicado(),
    suiri_private.criar_aviso_tarefa_autonoma(public.tarefas), suiri_private.avisar_aprovacao_tarefa(),
    suiri_private.remover_aviso_tarefa_excluida(),
    public.suiri_avisos_operacionais_v1(timestamptz,boolean) from public, anon, authenticated;
grant execute on function public.suiri_avisos_operacionais_v1(timestamptz,boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
