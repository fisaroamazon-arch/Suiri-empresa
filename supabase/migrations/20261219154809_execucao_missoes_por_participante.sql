-- O cadastro, a homologação e o livro ponto continuam com suas regras atuais.
-- A execução é individual ou em equipe, independentemente da permissão de gestão.
begin;

create or replace function suiri_private.validar_participante_tarefa()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
    usuario uuid := auth.uid();
    equipe jsonb := coalesce(to_jsonb(new.ajudantes), '[]'::jsonb);
    anteriores jsonb;
    pegar boolean;
    enviar boolean;
    unir boolean;
begin
    -- Reinício programado, exclusão de conta e a RPC de itens têm validação própria.
    if current_user not in ('anon', 'authenticated') and
       (usuario is null or current_setting('suiri.interno', true) = 'sim') then
        return new;
    end if;
    if usuario is null or new.empresa_id::text is distinct from suiri_private.empresa() then
        raise exception 'Sessão sem acesso à empresa.' using errcode = '42501';
    end if;
    if new.status is null or new.status not in ('pendente','em_andamento','aguardando_aprovacao','concluida')
       or jsonb_typeof(equipe) <> 'array' then
        raise exception 'Estado de missão inválido.' using errcode = '22023';
    end if;

    if tg_op = 'INSERT' then
        -- O formulário comum cria uma pendência. O botão de tarefa autônoma já a inicia.
        if equipe <> '[]'::jsonb or new.hora_fim is not null or exists (
            select 1 from jsonb_array_elements(new.subitens) i
            where i->>'concluido' = 'true' or i->>'feito_por' is not null
        ) then
            raise exception 'A nova tarefa deve começar sem execução anterior.' using errcode = '42501';
        end if;
        if new.status = 'pendente' and new.assumido_por is null and new.hora_inicio is null then
            return new;
        end if;
        if new.status <> 'em_andamento' or new.autonoma is not true or new.recorrente is true
           or new.criado_por is distinct from usuario or new.assumido_por is distinct from usuario
           or new.hora_inicio is null then
            raise exception 'Crie uma tarefa pendente ou inicie sua própria tarefa autônoma.' using errcode = '42501';
        end if;
        return new;
    end if;

    anteriores := coalesce(to_jsonb(old.ajudantes), '[]'::jsonb);
    if old.status is distinct from 'pendente' and new.status = 'pendente' then
        if old.status = 'em_andamento' and old.assumido_por is distinct from usuario then
            raise exception 'Não é possível reiniciar a execução de outra pessoa.' using errcode = '42501';
        end if;
        if not suiri_private.permissao('tarefas') or new.assumido_por is not null
           or equipe <> '[]'::jsonb or new.hora_inicio is not null or new.hora_fim is not null
           or new.subitens is distinct from old.subitens
           or new.suiri_checklist_obrigatorio is distinct from old.suiri_checklist_obrigatorio
           or new.autonoma is distinct from old.autonoma then
            raise exception 'Reinício de tarefa inválido.' using errcode = '42501';
        end if;
        return new;
    end if;

    -- Aprovar ou converter em rotina conserva os autores e a execução já entregue.
    if old.status = 'aguardando_aprovacao' and new.status = 'concluida' then
        if not suiri_private.permissao('tarefas') or old.autonoma is not true
           or new.assumido_por is distinct from old.assumido_por or new.criado_por is distinct from old.criado_por
           or equipe <> anteriores or new.subitens is distinct from old.subitens
           or new.hora_inicio is distinct from old.hora_inicio then
            raise exception 'Aprovação de tarefa inválida.' using errcode = '42501';
        end if;
        return new;
    end if;

    pegar := old.status = 'pendente' and new.status = 'em_andamento';
    unir := equipe <> anteriores;
    enviar := old.status = 'em_andamento' and new.status in ('aguardando_aprovacao','concluida');
    if new.autonoma is distinct from old.autonoma or new.criado_por is distinct from old.criado_por
       or (not pegar and (new.assumido_por is distinct from old.assumido_por
                         or new.hora_inicio is distinct from old.hora_inicio))
       or (not enviar and new.hora_fim is distinct from old.hora_fim)
       or (new.status is distinct from old.status and not (pegar or enviar)) then
        raise exception 'Não é possível trocar o responsável ou alterar a execução.' using errcode = '42501';
    end if;
    if pegar and (new.assumido_por is distinct from usuario or new.hora_inicio is null
                  or (old.assumido_por is not null and old.assumido_por <> usuario) or equipe <> '[]'::jsonb) then
        raise exception 'Só é possível pegar uma tarefa disponível em seu próprio nome.' using errcode = '42501';
    end if;
    if unir and (old.status is distinct from 'em_andamento' or new.status <> 'em_andamento'
       or old.suiri_pausa_inicio is not null or old.assumido_por is null or old.assumido_por = usuario
       or anteriores ? usuario::text or equipe <> (anteriores || jsonb_build_array(usuario))) then
        raise exception 'Só é possível se unir à equipe de uma tarefa ativa.' using errcode = '42501';
    end if;
    if enviar then
        if old.assumido_por is distinct from usuario or new.hora_fim is null then
            raise exception 'Somente quem iniciou pode finalizar a tarefa.' using errcode = '42501';
        end if;
        if new.status = 'aguardando_aprovacao' and old.autonoma is not true then
            raise exception 'Somente tarefas autônomas podem ser enviadas para aprovação.' using errcode = '42501';
        end if;
        if old.autonoma is true and new.status = 'concluida' and not suiri_private.admin() then
            raise exception 'A tarefa autônoma precisa de aprovação da gestão.' using errcode = '42501';
        end if;
        -- Confere o registro anterior, inclusive se um aplicativo desatualizado enviar vários campos.
        if old.suiri_pausa_inicio is null and old.suiri_checklist_obrigatorio is not false and exists (
            select 1 from jsonb_array_elements(old.subitens) i
            where i->'opcional' is distinct from 'true'::jsonb and i->'concluido' is distinct from 'true'::jsonb
        ) then
            raise exception 'Conclua o checklist antes de finalizar a tarefa.' using errcode = '22023';
        end if;
    end if;
    if (pegar or unir or enviar) and (
        new.destinado_a is distinct from old.destinado_a or new.setor_destinado is distinct from old.setor_destinado
        or new.suiri_checklist_obrigatorio is distinct from old.suiri_checklist_obrigatorio
        or new.subitens is distinct from old.subitens) then
        raise exception 'Não altere a definição durante uma ação de execução.' using errcode = '42501';
    end if;

    -- A edição pela RPC preserva autoria e horários. A conclusão dos itens passa pela RPC de execução.
    if new.subitens is distinct from old.subitens and current_user in ('authenticated', 'anon') then
        raise exception 'Use os controles de subtarefas.' using errcode = '42501';
    end if;
    if old.status = 'em_andamento' and old.suiri_checklist_obrigatorio is not false
       and (new.suiri_checklist_obrigatorio is false or new.subitens is distinct from old.subitens)
       and exists (
           select 1 from jsonb_array_elements(old.subitens) i
           where i->'opcional' is distinct from 'true'::jsonb and i->'concluido' is distinct from 'true'::jsonb
           and (new.suiri_checklist_obrigatorio is false or not exists (
               select 1 from jsonb_array_elements(new.subitens) n
               where n->>'id' = i->>'id' and n->'opcional' is distinct from 'true'::jsonb
           ))
       ) then
        raise exception 'Não remova subtarefas obrigatórias pendentes durante a execução.' using errcode = '42501';
    end if;
    return new;
end $$;

revoke all on function suiri_private.validar_participante_tarefa() from public, anon, authenticated;
create or replace trigger suiri_validar_participante_tarefa
    before insert or update on public.tarefas
    for each row execute function suiri_private.validar_participante_tarefa();

-- A equipe é lida no servidor sob bloqueio. Duas entradas simultâneas não sobrescrevem a lista.
create or replace function public.suiri_unir_tarefa_v1(p_tarefa text, p_execucao uuid, p_responsavel uuid)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare
    usuario uuid := auth.uid();
    tarefa public.tarefas;
    equipe jsonb;
begin
    if usuario is null then raise exception 'Entre na sua conta.' using errcode = '42501'; end if;
    select * into tarefa from public.tarefas t
    where t.id::text = p_tarefa and t.empresa_id::text = suiri_private.empresa()
      and t.status = 'em_andamento' and t.suiri_pausa_inicio is null
      and t.assumido_por = p_responsavel and t.assumido_por <> usuario
      and t.suiri_execucao_pontos is not distinct from p_execucao for update;
    if not found then return false; end if;

    equipe := coalesce(to_jsonb(tarefa.ajudantes), '[]'::jsonb);
    if equipe ? usuario::text then return true; end if;
    update public.tarefas set ajudantes = (
        select r.ajudantes from jsonb_populate_record(null::public.tarefas,
            jsonb_build_object('ajudantes', equipe || jsonb_build_array(usuario))) r
    ) where id = tarefa.id;
    return found;
end $$;
revoke all on function public.suiri_unir_tarefa_v1(text,uuid,uuid) from public, anon;
grant execute on function public.suiri_unir_tarefa_v1(text,uuid,uuid) to authenticated;

-- Mantém a RPC de execução e seus relógios, retirando a exceção por cargo.
create or replace function suiri_private.acao_tarefa_participante(p_tarefa text, p_acao text, p_subitem text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
    usuario uuid := auth.uid();
    empresa text := suiri_private.empresa();
    tarefa public.tarefas;
    item jsonb;
    pos integer;
    agora timestamptz;
    inicio timestamptz;
    pausado bigint;
    anterior text := current_setting('suiri.interno', true);
begin
    if usuario is null or empresa is null then raise exception 'Sessão sem empresa.' using errcode = '42501'; end if;
    select * into tarefa from public.tarefas t where t.id::text = p_tarefa and t.empresa_id::text = empresa for update;
    if not found then raise exception 'Tarefa indisponível.' using errcode = '42501'; end if;
    if tarefa.status is distinct from 'em_andamento' then
        raise exception 'A tarefa precisa estar em andamento.' using errcode = '22023';
    end if;
    agora := clock_timestamp();
    if p_acao in ('pausar', 'retomar') then
        if tarefa.assumido_por is distinct from usuario then
            raise exception 'Só o responsável pode pausar a tarefa.' using errcode = '42501';
        end if;
        if (p_acao = 'pausar' and tarefa.suiri_pausa_inicio is not null)
            or (p_acao = 'retomar' and tarefa.suiri_pausa_inicio is null) then return; end if;
        perform set_config('suiri.interno', 'sim', true);
        update public.tarefas set
            suiri_pausa_inicio = case when p_acao = 'pausar' then agora end,
            suiri_pausa_total_ms = tarefa.suiri_pausa_total_ms
                + coalesce(greatest(0, floor(extract(epoch from agora - tarefa.suiri_pausa_inicio) * 1000))::bigint, 0)
        where id = tarefa.id;
    else
        if tarefa.assumido_por is distinct from usuario
            and not (coalesce(to_jsonb(tarefa.ajudantes), '[]'::jsonb) ? usuario::text) then
            raise exception 'Entre na tarefa para registrar os itens.' using errcode = '42501';
        end if;
        if tarefa.suiri_pausa_inicio is not null then
            raise exception 'Retome a tarefa antes de registrar os itens.' using errcode = '22023';
        end if;
        select s.item, s.p::integer - 1 into item, pos
        from jsonb_array_elements(coalesce(tarefa.subitens, '[]'::jsonb)) with ordinality s(item, p)
        where s.item->>'id' = p_subitem limit 1;
        if not found then raise exception 'Item indisponível.' using errcode = '22023'; end if;
        if p_acao = 'iniciar_item' then
            if item->'concluido' = 'true'::jsonb or item->>'iniciado_em' is not null then return; end if;
            item := item || jsonb_build_object('iniciado_em', agora, 'pausa_ms_ao_iniciar', tarefa.suiri_pausa_total_ms);
        elsif p_acao = 'concluir_item' then
            if item->'concluido' = 'true'::jsonb then return; end if;
            inicio := (item->>'iniciado_em')::timestamptz;
            pausado := greatest(0, tarefa.suiri_pausa_total_ms - coalesce((item->>'pausa_ms_ao_iniciar')::bigint, tarefa.suiri_pausa_total_ms));
            item := item || jsonb_build_object('concluido', true, 'feito_por', usuario, 'concluido_em', agora,
                'duracao_segundos', case when inicio is not null then
                    greatest(0, floor(extract(epoch from agora - inicio) - pausado / 1000.0))::bigint end);
        elsif p_acao = 'reabrir_item' then
            if item->'concluido' is distinct from 'true'::jsonb then return; end if;
            if item->>'feito_por' is distinct from usuario::text then
                raise exception 'Só quem fez o item pode desmarcá-lo.' using errcode = '42501';
            end if;
            item := (item - array['iniciado_em','concluido_em','duracao_segundos','pausa_ms_ao_iniciar'])
                || '{"concluido":false,"feito_por":null}'::jsonb;
        else
            raise exception 'Ação inválida.' using errcode = '22023';
        end if;
        perform set_config('suiri.interno', 'sim', true);
        update public.tarefas set subitens = jsonb_set(tarefa.subitens, array[pos::text], item, false)
        where id = tarefa.id;
    end if;
    perform set_config('suiri.interno', coalesce(anterior, 'nao'), true);
end $$;

revoke all on function suiri_private.acao_tarefa_participante(text,text,text) from public, anon;
grant execute on function suiri_private.acao_tarefa_participante(text,text,text) to authenticated;

create or replace function public.suiri_acao_tarefa_v1(p_tarefa text, p_acao text, p_subitem text default null)
returns void language sql security invoker set search_path = ''
as $$
    select suiri_private.acao_tarefa_participante(p_tarefa, p_acao, p_subitem);
$$;

revoke all on function public.suiri_acao_tarefa_v1(text,text,text) from public, anon;
grant execute on function public.suiri_acao_tarefa_v1(text,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
