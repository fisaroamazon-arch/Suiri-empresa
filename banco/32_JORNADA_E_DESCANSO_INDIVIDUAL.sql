-- Amplia o resumo pessoal de 30_DESEMPENHO_INDIVIDUAL.
-- Turnos antigos sem saída conservam os descansos encerrados, mas não acumulam horas presumidas.
begin;

create or replace function suiri_private.meu_desempenho(p_mes date)
returns jsonb language sql stable security definer set search_path = ''
as $$
    with mes_selecionado as (
        select date_trunc('month', p_mes::timestamp)::date as mes
        where isfinite(p_mes)
    ), limites as (
        select perfil.id as pessoa, perfil.empresa_id, m.mes,
            m.mes::timestamp at time zone 'America/Sao_Paulo' as inicio,
            least(now(), (m.mes + interval '1 month') at time zone 'America/Sao_Paulo') as fim,
            case when atual.horario_saida is null and atual.status_turno = 'presente' then atual.id end as turno_atual
        from suiri_private.perfil_vinculado perfil cross join mes_selecionado m
        cross join lateral (select (now() at time zone 'America/Sao_Paulo')::date as hoje) dia
        left join lateral (
            select p.id, p.horario_saida, p.status_turno
            from public.livro_ponto p
            where p.empresa_id = perfil.empresa_id and p.perfil_id = perfil.id
                and (p.data_registro = dia.hoje or (p.data_registro = dia.hoje - 1
                    and p.status_turno = 'presente' and p.horario_saida is null))
            order by p.data_registro desc, p.criado_em desc, p.id desc limit 1
        ) atual on true
        where auth.uid() is not null and perfil.id = auth.uid() and m.mes <= dia.hoje
    ), ponto as (
        select p.id, p.horario_entrada, p.horario_saida, p.status_turno, p.suiri_descansos,
            p.id is not distinct from l.turno_atual as em_andamento,
            greatest(l.inicio, p.horario_entrada) as inicio,
            least(l.fim, coalesce(p.horario_saida, case when p.id = l.turno_atual then l.fim
                else (p.data_registro + 1)::timestamp at time zone 'America/Sao_Paulo' end)) as fim
        from public.livro_ponto p join limites l
            on p.empresa_id = l.empresa_id and p.perfil_id = l.pessoa
        where p.status_turno in ('presente', 'diaria_aprovada', 'aguardando_aprovacao_diaria')
            and p.horario_entrada < l.fim
            and (p.horario_saida > l.inicio or p.id = l.turno_atual
                or (p.horario_saida is null and p.horario_entrada >= l.inicio))
    ), turnos as (
        select p.*, tstzmultirange(tstzrange(p.inicio, p.fim, '[)')) as faixa,
            coalesce((
                select range_agg(tstzrange(d.inicio, d.fim, '[)'))
                from (
                    select greatest(p.inicio, (r.item->>'inicio')::timestamptz) as inicio,
                        least(p.fim, coalesce((r.item->>'fim')::timestamptz, p.fim)) as fim
                    from jsonb_array_elements(case when jsonb_typeof(p.suiri_descansos) = 'array'
                        then p.suiri_descansos else '[]' end) r(item)
                    where r.item->>'inicio' is not null
                        and (r.item->>'fim' is not null or p.horario_saida is not null or p.em_andamento)
                ) d where d.fim > d.inicio
            ), '{}'::tstzmultirange) as descanso
        from ponto p where p.fim >= p.inicio
    ), turnos_fechados as (
        select * from turnos where horario_saida is not null
    ), jornada as (
        select coalesce(range_agg(f), '{}'::tstzmultirange) as faixa
        from turnos t cross join lateral unnest(t.faixa) f
        where t.horario_saida is not null or t.em_andamento
    ), descansos as (
        select coalesce(range_agg(f) filter (where f is not null), '{}'::tstzmultirange) as faixa
        from turnos t cross join lateral unnest(t.descanso) f
    ), atividade as (
        select i.execucao, range_agg(tstzrange(greatest(l.inicio, i.inicio),
            least(l.fim, i.fim), '[)')) as faixa
        from suiri_private.atividade_pontos i join limites l
            on i.empresa_id = l.empresa_id and i.perfil_id = l.pessoa
        where i.inicio < l.fim and greatest(l.inicio, i.inicio) < least(l.fim, i.fim)
        group by i.execucao
    ), atividade_mes as (
        select coalesce(range_agg(f), '{}'::tstzmultirange) as faixa
        from atividade a cross join lateral unnest(a.faixa) f
    ), tarefas as (
        select h.concluida_em, h.registro->>'titulo' as titulo,
            case when h.registro->>'assumido_por' = l.pessoa::text then 'responsavel'
                when (h.registro->'ajudantes') ? l.pessoa::text then 'ajudante'
                else 'finalizou' end as participacao,
            case when a.faixa is not null then suiri_private.segundos_faixas(a.faixa - d.faixa) end as segundos,
            case when a.faixa is null and h.registro->>'assumido_por' = l.pessoa::text then
                jsonb_build_object('hora_inicio', h.registro->'hora_inicio',
                    'hora_fim', h.registro->'hora_fim', 'suiri_pontos_inicio', h.registro->'suiri_pontos_inicio',
                    'suiri_pontos_fim', h.registro->'suiri_pontos_fim', 'suiri_pausa_total_ms', h.registro->'suiri_pausa_total_ms')
            end as tempo_anterior
        from public.suiri_historico_tarefas h join limites l on h.empresa_id = l.empresa_id
        cross join descansos d
        left join atividade a on a.execucao = case when (h.registro->>'suiri_execucao_pontos')
            ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then (h.registro->>'suiri_execucao_pontos')::uuid end
        where h.concluida_em >= l.inicio and h.concluida_em < l.fim
            and (h.registro->>'assumido_por' = l.pessoa::text
                or (h.registro->'ajudantes') ? l.pessoa::text
                or h.registro->>'suiri_finalizado_por' = l.pessoa::text)
    )
    select jsonb_build_object(
        'mes', to_char(l.mes, 'YYYY-MM'),
        'segundos_trabalhados', case when exists (
            select 1 from turnos where horario_saida is not null or em_andamento
        ) then suiri_private.segundos_faixas(j.faixa - d.faixa) end,
        'segundos_descanso', case when exists (select 1 from ponto)
            then suiri_private.segundos_faixas(d.faixa) end,
        'turno_em_andamento', exists (select 1 from turnos where em_andamento),
        'segundos_em_tarefas', case when l.fim > vigente.desde or exists (select 1 from atividade)
            then suiri_private.segundos_faixas(a.faixa - d.faixa) end,
        'atividade_desde', vigente.desde,
        'turnos_abertos', (select count(*) from ponto where horario_saida is null),
        'turnos', coalesce((select jsonb_agg(jsonb_build_object(
            'entrada', t.horario_entrada, 'saida', t.horario_saida, 'status', t.status_turno,
            'segundos', suiri_private.segundos_faixas(t.faixa - t.descanso),
            'descanso', suiri_private.segundos_faixas(t.descanso)) order by t.horario_entrada desc, t.id)
            from turnos_fechados t), '[]'::jsonb),
        'tarefas', coalesce((select jsonb_agg(to_jsonb(t) order by t.concluida_em desc, t.titulo)
            from tarefas t), '[]'::jsonb)
    )
    from limites l cross join jornada j cross join atividade_mes a cross join descansos d
    cross join suiri_private.vigencia_pontos_jornada vigente
$$;

notify pgrst, 'reload schema';
commit;
