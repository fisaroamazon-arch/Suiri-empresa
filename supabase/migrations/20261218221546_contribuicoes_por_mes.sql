-- Complementa apenas a semana que cruza a virada do mês. Não expõe turnos nem identificação da empresa.
do $guarda$
begin
 if (select md5(prosrc) from pg_proc where oid='suiri_private.familia_semanas(public.perfis,timestamptz,timestamptz)'::regprocedure)
    is distinct from '953410746cb3e79de622c3e807fd93fb' then raise exception 'Revisar a função semanal instalada';end if;
end $guarda$;
create or replace function suiri_private.familia_semanas(
    pessoa public.perfis, desde timestamptz, ate timestamptz
) returns jsonb language sql stable security invoker set search_path='' as $$
with calendario as (
    select dia::date as inicio,dia::date+6 as fim,
        dia at time zone 'America/Sao_Paulo' as abre,
        (dia+interval '7 days') at time zone 'America/Sao_Paulo' as fecha
    from generate_series(date_trunc('week',desde at time zone 'America/Sao_Paulo'),
        date_trunc('week',ate at time zone 'America/Sao_Paulo'),interval '7 days') dia
    where desde<=ate
), semanas as (
    select c.*,tstzmultirange(tstzrange(greatest(c.abre,desde),least(c.fecha,ate),'[)')) as faixa
    from calendario c
), turnos as (
    -- Trabalho entre missões também faz parte da jornada. Não presumir saídas.
    select p.suiri_descansos,greatest(desde,p.horario_entrada) as entrada,p.horario_saida as saida
    from public.livro_ponto p
    where p.empresa_id=pessoa.empresa_id and p.perfil_id=pessoa.id
        and p.status_turno in ('presente','diaria_aprovada')
        and p.horario_entrada<p.horario_saida and p.horario_saida>desde and p.horario_saida<=ate
), intervalos as (
    select t.entrada,t.saida,coalesce((
        select range_agg(tstzrange(x.inicio,x.fim,'[)'))
        from (
            select greatest(t.entrada,(item->>'inicio')::timestamptz) inicio,
                least(t.saida,(item->>'fim')::timestamptz) fim
            from jsonb_array_elements(case when jsonb_typeof(t.suiri_descansos)='array'
                then t.suiri_descansos else '[]' end) item where item->>'inicio' is not null
        ) x where x.inicio<x.fim
    ),'{}'::tstzmultirange) as pausas
    from turnos t where t.entrada<t.saida
), jornada as (
    select coalesce(range_agg(tstzrange(entrada,saida,'[)')),'{}'::tstzmultirange) as registrada,
        coalesce(range_agg(pausas),'{}'::tstzmultirange) as descansos
    from intervalos
), incompletos as (
    select p.horario_entrada as inicio,
        coalesce(p.horario_saida,least(ate,p.horario_entrada + interval '1 day')) fim
    from public.livro_ponto p where p.empresa_id=pessoa.empresa_id and p.perfil_id=pessoa.id
        and p.horario_entrada<=ate and p.horario_entrada>=desde-interval '1 day'
        and (p.status_turno='aguardando_aprovacao_diaria' or
            (p.status_turno in ('presente','diaria_aprovada') and (p.horario_saida is null or p.horario_saida>ate)))
), execucoes as (
    -- Um ajudante, o responsável e quem finalizou podem ser a mesma pessoa.
    select coalesce(nullif(h.registro->>'suiri_execucao_pontos',''),h.id::text) chave,
        max(h.concluida_em) as conclusao
    from public.suiri_historico_tarefas h
    where h.empresa_id=pessoa.empresa_id and h.concluida_em>=desde and h.concluida_em<=ate
        and (h.registro->>'assumido_por'=pessoa.id::text or (h.registro->'ajudantes') ? pessoa.id::text
            or h.registro->>'suiri_finalizado_por'=pessoa.id::text)
    group by 1
), contagem as (
    select date_trunc('week',conclusao at time zone 'America/Sao_Paulo')::date inicio,count(*) total
    from execucoes group by 1
)
select coalesce(jsonb_agg(jsonb_build_object(
    'inicio',s.inicio,'fim',s.fim,
    'parcial',s.abre<desde or s.fecha>ate or exists (
        select 1 from incompletos i where i.inicio<s.fecha and i.fim>s.abre and i.fim>desde),
    'segundos_trabalhados',case when j.registrada && s.faixa then
        suiri_private.segundos_faixas((j.registrada - j.descansos) * s.faixa) end,
    'missoes_concluidas',coalesce(m.total,0)
) || case when date_trunc('month',s.inicio::timestamp) <> date_trunc('month',s.fim::timestamp) then
    -- Somente nos limites do mês. Mesmas autorizações, intervalos e deduplicação da semana.
    jsonb_build_object('por_mes', (
        select jsonb_object_agg(to_char(mes,'YYYY-MM'), jsonb_build_object(
            'missoes_concluidas',(select count(*) from execucoes e
                where e.conclusao>=greatest(s.abre,abre_mes) and e.conclusao<least(s.fecha,fecha_mes)),
            'segundos_trabalhados',case when j.registrada && faixa_mes
                then suiri_private.segundos_faixas((j.registrada - j.descansos) * faixa_mes) end
        ))
        from (select distinct date_trunc('month',d::timestamp) mes from (values(s.inicio),(s.fim)) limites(d)) meses
        cross join lateral (select mes at time zone 'America/Sao_Paulo' abre_mes,
            (mes+interval '1 month') at time zone 'America/Sao_Paulo' fecha_mes) limites
        cross join lateral (select s.faixa * tstzmultirange(tstzrange(abre_mes,fecha_mes,'[)')) faixa_mes) r
        where fecha_mes>desde and abre_mes<=ate
    ))
    else '{}'::jsonb end order by s.inicio desc),'[]'::jsonb)
from semanas s cross join jornada j left join contagem m using(inicio)
$$;
