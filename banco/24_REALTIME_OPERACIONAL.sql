begin;

-- O sinal de remoção contém apenas o tópico da empresa. O app consulta os dados pelas regras normais de acesso.
drop policy if exists suiri_receber_remocoes_operacionais on realtime.messages;
create policy suiri_receber_remocoes_operacionais
    on realtime.messages for select to authenticated
    using (
        extension = 'broadcast'
        and (select auth.uid()) is not null
        and (select realtime.topic()) = 'suiri-remocoes:' || (select suiri_private.empresa())
    );

create or replace function suiri_private.avisar_remocao_operacional()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if old.empresa_id is not null then
        perform realtime.send('{}'::jsonb, 'remocao', 'suiri-remocoes:' || old.empresa_id::text, true);
    end if;
    return old;
end
$$;

revoke all on function suiri_private.avisar_remocao_operacional() from public, anon, authenticated;

create or replace trigger suiri_realtime_remover_tarefa
    after delete on public.tarefas for each row execute function suiri_private.avisar_remocao_operacional();
create or replace trigger suiri_realtime_remover_ponto
    after delete on public.livro_ponto for each row execute function suiri_private.avisar_remocao_operacional();
create or replace trigger suiri_realtime_remover_aviso
    after delete on public.avisos for each row execute function suiri_private.avisar_remocao_operacional();

do $$
declare tabela text;
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        foreach tabela in array array['tarefas', 'livro_ponto', 'avisos'] loop
            if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tabela) then
                execute format('alter publication supabase_realtime add table public.%I', tabela);
            end if;
        end loop;
    end if;
end
$$;

commit;
