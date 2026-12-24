begin;

-- Cinco minutos entre consultas, mais os três minutos de tolerância do serviço.
-- Mantém as definições e permissões instaladas, inclusive as categorias opcionais.
do $ajuste$
declare
    assinatura regprocedure;
    fonte text;
    antigo text := $q$consultado_em > now() - interval '3 minutes'$q$;
    novo text := $q$consultado_em > now() - interval '8 minutes'$q$;
    ativar text := $q$-- teste sob demanda
    if to_regclass('cron.job') is not null then
        perform pg_advisory_xact_lock(9510, 30);
        perform cron.alter_job(job_id := j.jobid, active := true)
        from cron.job j where j.jobname = 'suiri-push-testes' and not j.active;
    end if;
    return disparo;$q$;
begin
    foreach assinatura in array array[
        'suiri_private.push_registrar(uuid,uuid,text,text[])'::regprocedure,
        'suiri_private.agendar_teste_push(uuid,uuid)'::regprocedure
    ] loop
        fonte := pg_get_functiondef(assinatura);
        if strpos(fonte, antigo) = 0 and strpos(fonte, novo) = 0 then
            raise exception 'Verifique o intervalo de %', assinatura;
        end if;
        fonte := replace(fonte, antigo, novo);
        if assinatura = 'suiri_private.agendar_teste_push(uuid,uuid)'::regprocedure
            and strpos(fonte, '-- teste sob demanda') = 0 then
            if strpos(fonte, 'return disparo;') = 0 then raise exception 'Revise a função de teste'; end if;
            fonte := replace(fonte, 'return disparo;', ativar);
        end if;
        execute fonte;
    end loop;

    -- O servidor e o dispositivo devem reconhecer a mesma ocorrência.
    -- A referência só sai pela reserva autenticada do worker, sem expor a audiência.
    fonte := pg_get_functiondef('public.suiri_push_reservar_v1()'::regprocedure);
    antigo := $q$e.audiencia->'conteudo' as conteudo$q$;
    novo := $q$coalesce(e.audiencia->'conteudo', '{}'::jsonb)
            || jsonb_build_object('referencia', case when e.categoria <> 'teste' then e.referencia end) as conteudo$q$;
    if strpos(fonte, antigo) > 0 then
        execute replace(fonte, antigo, novo);
    elsif strpos(fonte, novo) = 0 then
        raise exception 'Revise a função de reserva';
    end if;
end
$ajuste$;

do $agenda$
declare
    tarefa record;
    -- O teste de 30 s tem janela de dois minutos. Nada fica consultando a cada 5 s em repouso.
    pausar text := $q$
        -- pausa automática do teste
        select pg_advisory_xact_lock(9510, 30);
        select cron.alter_job(job_id := j.jobid, active := false)
        from cron.job j where j.jobname = 'suiri-push-testes' and j.active
          and not exists (
            select 1 from suiri_private.push_eventos e
            join suiri_private.push_entregas d on d.evento = e.id
            where e.categoria = 'teste' and e.criado_em > now() - interval '2 minutes'
              and not d.concluido and d.tentativas < 6
          );$q$;
begin
    if to_regclass('cron.job') is null then return; end if;
    perform pg_advisory_xact_lock(9510, 30);
    for tarefa in select jobid, jobname, schedule, command from cron.job
        where jobname in ('suiri-push-enviar','suiri-push-testes')
    loop
        if tarefa.jobname = 'suiri-push-enviar' then
            if tarefa.schedule not in ('* * * * *','*/5 * * * *') then raise exception 'Agenda de envio inesperada'; end if;
            perform cron.alter_job(job_id := tarefa.jobid, schedule := '*/5 * * * *');
        elsif strpos(tarefa.command, '-- pausa automática do teste') = 0 then
            if tarefa.schedule <> '5 seconds' or strpos(tarefa.command, $q$e.categoria = 'teste'$q$) = 0
                or right(rtrim(tarefa.command, E' \t\n\r'),1) <> ';' then raise exception 'Revise a agenda de teste'; end if;
            perform cron.alter_job(job_id := tarefa.jobid, command := tarefa.command || pausar);
        end if;
    end loop;
end
$agenda$;

commit;
