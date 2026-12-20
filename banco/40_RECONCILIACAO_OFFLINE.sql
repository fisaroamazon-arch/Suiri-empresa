-- 4.4.45 — conciliação revisável de jornadas fechadas; não reaplica missões.
-- Requer 03, 20, 25, 26, 34, 37, 39 e as dependências anteriores.
begin;

create table if not exists suiri_private.conciliacoes_offline (
    id uuid primary key default gen_random_uuid(),
    empresa_id text not null,
    perfil_id uuid not null references public.perfis(id) on delete cascade,
    dia date not null,
    ponto_id uuid not null unique,
    eventos uuid[] not null,
    previa text not null,
    resultado jsonb not null,
    motivo text not null check (length(btrim(motivo)) between 5 and 400),
    criado_por uuid references public.perfis(id) on delete set null,
    criado_em timestamptz not null default clock_timestamp(),
    unique (empresa_id,perfil_id,dia)
);
alter table suiri_private.conciliacoes_offline enable row level security;
revoke all on suiri_private.conciliacoes_offline from public,anon,authenticated;
create index if not exists suiri_eventos_offline_pessoa_ocorrido
    on suiri_private.eventos_offline(empresa_id,perfil_id,ocorrido_em);
create index if not exists suiri_eventos_offline_empresa_ocorrido
    on suiri_private.eventos_offline(empresa_id,ocorrido_em,perfil_id);

alter table public.livro_ponto add column if not exists suiri_conciliacao_offline uuid;
create index if not exists suiri_ponto_empresa_pessoa_dia on public.livro_ponto(empresa_id,perfil_id,data_registro);

-- Sincroniza a criação/alteração de ponto convencional com a conciliação.
-- O vínculo no registro oficial é somente de escrita interna. A gestão pode
-- corrigir os horários no fluxo habitual, mas não mover o registro de identidade.
create or replace function suiri_private.proteger_ponto_conciliado()
returns trigger language plpgsql security definer set search_path = '' as $$
declare emp text; pessoa uuid;
begin
    if tg_op='DELETE' then emp:=old.empresa_id::text;pessoa:=old.perfil_id;
    else emp:=new.empresa_id::text;pessoa:=new.perfil_id; end if;
    -- A inserção normal não pode criar um segundo registro para uma jornada conciliada.
    perform pg_advisory_xact_lock(hashtextextended(emp||':ponto-offline:'||pessoa::text,0));
    if tg_op='DELETE' then return old; end if;
    if tg_op='UPDATE' then
        if old.empresa_id is distinct from new.empresa_id or old.perfil_id is distinct from new.perfil_id then
            if old.suiri_conciliacao_offline is not null then
                raise exception 'A identidade de um ponto conciliado não pode mudar.' using errcode='22023';
            end if;
            -- Evita mover um ponto de outra conta durante a conciliação desta.
            perform pg_advisory_xact_lock(hashtextextended(old.empresa_id::text||':ponto-offline:'||old.perfil_id::text,0));
        end if;
        if old.suiri_conciliacao_offline is not null and old.data_registro is distinct from new.data_registro then
            raise exception 'A data de um ponto conciliado não pode mudar.' using errcode='22023';
        end if;
        if new.suiri_conciliacao_offline is distinct from old.suiri_conciliacao_offline then
            raise exception 'A origem de conciliação não pode mudar.' using errcode='42501';
        end if;
    end if;
    -- Para INSERT com origem, só o registro previamente reservado no ledger é aceito.
    if new.suiri_conciliacao_offline is not null and not exists (
        select 1 from suiri_private.conciliacoes_offline c
        where c.id=new.suiri_conciliacao_offline and c.ponto_id=new.id
        and c.empresa_id=emp and c.perfil_id=pessoa and c.dia=new.data_registro
    ) then raise exception 'Origem de conciliação inválida.' using errcode='42501'; end if;
    if exists(select 1 from suiri_private.conciliacoes_offline c
        where c.empresa_id=emp and c.perfil_id=pessoa and c.dia=new.data_registro and c.ponto_id<>new.id
          and (not suiri_private.admin() or exists(select 1 from public.livro_ponto p
              where p.empresa_id=new.empresa_id and p.perfil_id=pessoa and p.data_registro=new.data_registro and p.id<>new.id))) then
        raise exception 'Já existe uma conciliação oficial nesta data. Use o ajuste administrativo.' using errcode='23505';
    end if;
    return new;
end $$;
revoke all on function suiri_private.proteger_ponto_conciliado() from public,anon,authenticated;
drop trigger if exists suiri_00_ponto_conciliado on public.livro_ponto;
create trigger suiri_00_ponto_conciliado before insert or update or delete on public.livro_ponto
for each row execute function suiri_private.proteger_ponto_conciliado();

-- A função de autorização é invoker: a API não pode declarar uma importação
-- nem recriar um lançamento excluído reutilizando o ID reservado no ledger.
create or replace function suiri_private.proteger_origem_offline()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
    if current_user in ('anon','authenticated') then
        if tg_op='INSERT' and new.suiri_conciliacao_offline is not null then
            raise exception 'A origem offline é reservada ao reconciliador.' using errcode='42501';
        elsif tg_op='UPDATE' and new.suiri_conciliacao_offline is distinct from old.suiri_conciliacao_offline then
            raise exception 'A origem offline não pode mudar.' using errcode='42501';
        end if;
    end if;
    return new;
end $$;
revoke all on function suiri_private.proteger_origem_offline() from public,anon,authenticated;
drop trigger if exists suiri_00_origem_offline on public.livro_ponto;
create trigger suiri_00_origem_offline before insert or update on public.livro_ponto
for each row execute function suiri_private.proteger_origem_offline();

-- O push de entrada/saída convencional não representa a hora desta importação.
-- O registro original e sua trilha continuam disponíveis na Central e no ponto.
do $$ begin
    if exists(select 1 from pg_trigger where tgrelid='public.livro_ponto'::regclass and tgname='suiri_push_ponto' and not tgisinternal) then
        drop trigger suiri_push_ponto on public.livro_ponto;
        create trigger suiri_push_ponto after insert or update on public.livro_ponto
          for each row when (new.suiri_conciliacao_offline is null) execute function suiri_private.push_ao_gravar();
    end if;
end $$;

create or replace function suiri_private.excluir_conciliacoes_offline_empresa()
returns trigger language plpgsql security definer set search_path = '' as $$
begin delete from suiri_private.conciliacoes_offline where empresa_id=old.id::text;return old;end $$;
revoke all on function suiri_private.excluir_conciliacoes_offline_empresa() from public,anon,authenticated;
drop trigger if exists suiri_excluir_conciliacoes_offline_empresa on public.empresas;
create trigger suiri_excluir_conciliacoes_offline_empresa after delete on public.empresas
for each row execute function suiri_private.excluir_conciliacoes_offline_empresa();

-- Lista diária separada da caixa de evidências (não depende das 200 primeiras).
create or replace function suiri_private.jornadas_offline(p_empresa text,p_dia date,p_equipe boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid:=auth.uid();emp text:=suiri_private.empresa();r jsonb;
begin
    if uid is null or emp is null or emp is distinct from p_empresa
        or (p_equipe is true and not suiri_private.admin()) then
        raise exception 'Acesso não autorizado.' using errcode='42501';
    end if;
    if p_dia is null or p_dia < date '2000-01-01' or p_dia>(now() at time zone 'America/Sao_Paulo')::date then
        raise exception 'Data inválida.' using errcode='22023';end if;
    select coalesce(jsonb_agg(to_jsonb(x) order by x.nome,x.perfil_id),'[]'::jsonb) into r from (
        select p.id perfil_id,p.nome,count(e.id)::int total,
            count(*) filter(where e.evento->>'tipo' like 'ponto_%')::int ponto,
            count(*) filter(where e.estado='pendente')::int pendentes,
            exists(select 1 from suiri_private.conciliacoes_offline c where c.empresa_id=emp and c.perfil_id=p.id and c.dia=p_dia) conciliado
        from suiri_private.eventos_offline e join public.perfis p on p.id=e.perfil_id
        where e.empresa_id=emp and p.empresa_id::text=emp and (p_equipe is true or e.perfil_id=uid)
        and exists(select 1 from suiri_private.vinculos_empresa v where v.usuario_id=p.id and v.empresa_id=p.empresa_id and v.ativo)
        and e.ocorrido_em>=p_dia::timestamp at time zone 'America/Sao_Paulo'
        and e.ocorrido_em<(p_dia+1)::timestamp at time zone 'America/Sao_Paulo'
        group by p.id,p.nome order by p.nome,p.id
    ) x;
    return r;
end $$;
create or replace function public.suiri_jornadas_offline_v1(p_empresa text,p_dia date,p_equipe boolean default false)
returns jsonb language sql stable security invoker set search_path = '' as $$
select suiri_private.jornadas_offline(p_empresa,p_dia,p_equipe) $$;

-- Motor determinístico: os horários declarados e a ordem local determinam o
-- plano; recebido_em e a ordem de reconexão não concedem prioridade.
create or replace function suiri_private.previa_jornada_offline(p_empresa text,p_perfil uuid,p_dia date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
    uid uuid:=auth.uid();emp text:=suiri_private.empresa();
    pessoa public.perfis; e suiri_private.eventos_offline; c suiri_private.conciliacoes_offline;
    inicio_dia timestamptz;fim_dia timestamptz;
    entrada timestamptz;saida timestamptz;pausa timestamptz;ultimo timestamptz;
    ultimo_ordem int:=0; lote_ref uuid; estado text:='sem_registro';
    ids uuid[]:='{}'; descansos jsonb:='[]'; segundos_pausa numeric:=0;
    problemas text[]:='{}'; evidencias jsonb:='[]'; missoes jsonb:='[]';
    m record; me record; tarefa public.tarefas; m_estado text; m_inicio timestamptz; m_fim timestamptz;
    m_pausa timestamptz; m_ultimo timestamptz; m_ordem int; m_lote uuid; m_tempos tstzmultirange;
    m_erros text[]; m_itens text[]; m_conflito boolean; m_segundos numeric; m_concorrentes jsonb;
    faixas tstzmultirange:='{}'::tstzmultirange; dias_trabalho tstzmultirange:='{}'::tstzmultirange;
    total_seg numeric; ativo_seg numeric; r jsonb; ja boolean:=false;
begin
    if uid is null or emp is null or emp is distinct from p_empresa or p_perfil is null
        or (p_perfil<>uid and not suiri_private.admin()) then
        raise exception 'Acesso não autorizado.' using errcode='42501';end if;
    if p_dia is null or p_dia<date '2000-01-01' or p_dia>(now() at time zone 'America/Sao_Paulo')::date then
        raise exception 'Data inválida.' using errcode='22023';end if;
    inicio_dia:=p_dia::timestamp at time zone 'America/Sao_Paulo';
    fim_dia:=(p_dia+1)::timestamp at time zone 'America/Sao_Paulo';
    select * into pessoa from public.perfis p where p.id=p_perfil and p.empresa_id::text=emp and exists(
        select 1 from suiri_private.vinculos_empresa v where v.usuario_id=p.id and v.empresa_id=p.empresa_id and v.ativo);
    if not found then raise exception 'Perfil sem vínculo ativo.' using errcode='42501';end if;
    select * into c from suiri_private.conciliacoes_offline where empresa_id=emp and perfil_id=p_perfil and dia=p_dia;
    ja:=found;
    if (select count(*) from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil
        and x.ocorrido_em>=inicio_dia and x.ocorrido_em<fim_dia)>2000 then
        raise exception 'Dia acima do limite de conciliação. Encaminhe para revisão manual.' using errcode='54000';end if;
    for e in select * from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil
        and x.ocorrido_em>=inicio_dia and x.ocorrido_em<fim_dia order by x.ocorrido_em,x.lote,x.ordem,x.id
    loop
        evidencias:=evidencias||jsonb_build_array(jsonb_build_object('id',e.id,'lote',e.lote,'ordem',e.ordem,'tipo',e.evento->>'tipo',
            'descricao',e.evento->>'descricao','ocorrido_em',e.ocorrido_em,'estado',e.estado,
            'relogio_suspeito',e.relogio_suspeito,'referencia_atual',e.referencia_atual));
        if e.evento->>'tipo' not like 'ponto_%' then continue;end if;
        ids:=array_append(ids,e.id);
        if lote_ref is null then lote_ref:=e.lote;end if;
        if lote_ref<>e.lote or e.ordem<=ultimo_ordem or (ultimo is not null and e.ocorrido_em<=ultimo) then
            problemas:=array_append(problemas,'ordem_ou_lotes');end if;
        ultimo_ordem:=e.ordem;ultimo:=e.ocorrido_em;
        if e.estado='recusado' then problemas:=array_append(problemas,'evidencia_recusada');end if;
        if e.relogio_suspeito or e.ocorrido_em>now() then problemas:=array_append(problemas,'relogio');end if;
        if not e.referencia_atual or e.evento->>'estado_base' is distinct from 'sem_registro' then
            problemas:=array_append(problemas,'referencia');end if;
        case e.evento->>'tipo'
        when 'ponto_entrada' then
            if estado<>'sem_registro' then problemas:=array_append(problemas,'sequencia');else entrada:=e.ocorrido_em;estado:='aberto';end if;
        when 'ponto_pausa' then
            if estado<>'aberto' then problemas:=array_append(problemas,'sequencia');else pausa:=e.ocorrido_em;estado:='pausado';end if;
        when 'ponto_retorno' then
            if estado<>'pausado' then problemas:=array_append(problemas,'sequencia');else
                descansos:=descansos||jsonb_build_array(jsonb_build_object('inicio',pausa,'fim',e.ocorrido_em));
                segundos_pausa:=segundos_pausa+extract(epoch from e.ocorrido_em-pausa);pausa:=null;estado:='aberto';
            end if;
        when 'ponto_saida' then
            if estado not in ('aberto','pausado') then problemas:=array_append(problemas,'sequencia');else
                saida:=e.ocorrido_em;
                if pausa is not null then
                    descansos:=descansos||jsonb_build_array(jsonb_build_object('inicio',pausa,'fim',saida));
                    segundos_pausa:=segundos_pausa+extract(epoch from saida-pausa);pausa:=null;
                end if;
                estado:='fechado';
            end if;
        else problemas:=array_append(problemas,'sequencia');
        end case;
    end loop;
    if estado<>'fechado' or entrada is null or saida is null or saida<=entrada then
        problemas:=array_append(problemas,'jornada_incompleta');
    else
        total_seg:=extract(epoch from saida-entrada)-segundos_pausa;
        if total_seg<=0 then problemas:=array_append(problemas,'jornada_sem_tempo');end if;
        dias_trabalho:=tstzmultirange(tstzrange(entrada,saida,'[)'));
        for m in select value from jsonb_array_elements(descansos) loop
            if (m.value->>'inicio')::timestamptz < (m.value->>'fim')::timestamptz then
                dias_trabalho:=dias_trabalho-tstzmultirange(tstzrange((m.value->>'inicio')::timestamptz,(m.value->>'fim')::timestamptz,'[)'));
            end if;
        end loop;
    end if;
    if lote_ref is not null and (exists(select 1 from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil
        and x.lote=lote_ref and x.evento->>'tipo' like 'ponto_%' and (x.ocorrido_em<inicio_dia or x.ocorrido_em>=fim_dia))
        or (select count(*) from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil
            and x.lote=lote_ref and x.ordem<=ultimo_ordem)<>ultimo_ordem) then
        problemas:=array_append(problemas,'lote_incompleto_ou_multidia');end if;
    if pessoa.suiri_livre_ponto is not true or coalesce(pessoa.tipo_contrato,'fixo')<>'fixo' then
        problemas:=array_append(problemas,'perfil_ou_contrato');end if;
    if exists(select 1 from public.empresas x where x.id::text=emp and x.ponto_raio_m is not null) then
        problemas:=array_append(problemas,'gps_ausente');end if;
    if exists(select 1 from suiri_private.fechamentos_pagamento f where f.empresa=emp and f.perfil_id=p_perfil and p_dia between f.inicio and f.fim) then
        problemas:=array_append(problemas,'folha_fechada');end if;
    if exists(select 1 from public.livro_ponto p where p.empresa_id=pessoa.empresa_id and p.perfil_id=p_perfil
        and (p.data_registro=p_dia or (entrada is not null and saida is not null and p.horario_entrada<saida
            and (p.horario_saida is null or p.horario_saida>entrada)))) then
        problemas:=array_append(problemas,'ponto_existente');end if;
    if ja then problemas:=array_append(problemas,'ja_conciliado');end if;

    -- Missões: examina execução completa, checklist e concorrência; não altera
    -- tarefa/XP oficial. Intervalos de missões sobrepostas são unidos uma vez.
    for m in select distinct x.evento->>'tarefa' as tid from suiri_private.eventos_offline x
        where x.empresa_id=emp and x.perfil_id=p_perfil and x.ocorrido_em>=inicio_dia and x.ocorrido_em<fim_dia
        and nullif(x.evento->>'tarefa','') is not null order by tid
    loop
        m_estado:='pendente';m_inicio:=null;m_fim:=null;m_pausa:=null;m_ultimo:=null;m_ordem:=0;m_lote:=null;
        m_tempos:='{}';m_erros:='{}';m_itens:='{}';m_segundos:=0;
        select * into tarefa from public.tarefas t where t.id::text=m.tid and t.empresa_id=pessoa.empresa_id;
        if not found then m_erros:=array_append(m_erros,'missao_ausente');
        elsif tarefa.status<>'pendente' or tarefa.assumido_por is not null or tarefa.autonoma is true
            or tarefa.suiri_execucao_pontos is not null or pessoa.suiri_participa_missoes is not true then
            m_erros:=array_append(m_erros,'missao_alterada');end if;
        for me in select x.* from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil
            and x.ocorrido_em>=inicio_dia and x.ocorrido_em<fim_dia and x.evento->>'tarefa'=m.tid
            order by x.ocorrido_em,x.lote,x.ordem,x.id
        loop
            if m_lote is null then m_lote:=me.lote;end if;
            if m_lote<>me.lote or me.ordem<=m_ordem or (m_ultimo is not null and me.ocorrido_em<=m_ultimo)
                or me.estado='recusado' or me.relogio_suspeito or not me.referencia_atual or me.ocorrido_em>now()
                or me.evento->>'estado_base' is distinct from 'pendente' or nullif(me.evento->>'execucao','') is not null then
                m_erros:=array_append(m_erros,'evidencia_missao');end if;
            m_ordem:=me.ordem;m_ultimo:=me.ocorrido_em;
            case me.evento->>'tipo'
            when 'missao_inicio' then
                if m_estado='pendente' then m_inicio:=me.ocorrido_em;m_estado:='ativa';else m_erros:=array_append(m_erros,'sequencia_missao');end if;
            when 'missao_pausa' then
                if m_estado='ativa' and m_inicio<me.ocorrido_em then
                    m_tempos:=m_tempos+tstzmultirange(tstzrange(m_inicio,me.ocorrido_em,'[)'));m_pausa:=me.ocorrido_em;m_estado:='pausada';
                else m_erros:=array_append(m_erros,'sequencia_missao');end if;
            when 'missao_retorno' then
                if m_estado='pausada' then m_inicio:=me.ocorrido_em;m_pausa:=null;m_estado:='ativa';else m_erros:=array_append(m_erros,'sequencia_missao');end if;
            when 'subtarefa_concluir' then
                if m_estado='ativa' and not (me.evento->>'item'=any(m_itens)) then m_itens:=array_append(m_itens,me.evento->>'item');
                else m_erros:=array_append(m_erros,'sequencia_missao');end if;
            when 'missao_fim' then
                if m_estado='ativa' and m_inicio<me.ocorrido_em then
                    m_tempos:=m_tempos+tstzmultirange(tstzrange(m_inicio,me.ocorrido_em,'[)'));m_fim:=me.ocorrido_em;m_estado:='fechada';
                else m_erros:=array_append(m_erros,'sequencia_missao');end if;
            else m_erros:=array_append(m_erros,'sequencia_missao');
            end case;
        end loop;
        if m_estado<>'fechada' then m_erros:=array_append(m_erros,'missao_incompleta');end if;
        if tarefa.id is not null and (exists(select 1 from unnest(m_itens) i where not exists(
            select 1 from jsonb_array_elements(coalesce(tarefa.subitens,'[]')) s where s->>'id'=i))
            or (tarefa.suiri_checklist_obrigatorio is not false and exists(select 1 from jsonb_array_elements(coalesce(tarefa.subitens,'[]')) s
                where s->'opcional' is distinct from 'true'::jsonb and s->'concluido' is distinct from 'true'::jsonb
                and not coalesce(s->>'id'=any(m_itens),false)))) then m_erros:=array_append(m_erros,'checklist');end if;
        select exists(select 1 from suiri_private.eventos_offline o where o.empresa_id=emp and o.perfil_id<>p_perfil
            and o.evento->>'tarefa'=m.tid and o.estado<>'recusado'
            and o.ocorrido_em>=inicio_dia-interval '24 hours' and o.ocorrido_em<fim_dia+interval '24 hours'
            and o.evento->>'tipo' in ('missao_inicio','missao_fim')) into m_conflito;
        m_concorrentes:='[]';
        if m_conflito then
            m_erros:=array_append(m_erros,'conflito_equipe');
            if suiri_private.admin() then
                select coalesce(jsonb_agg(to_jsonb(x) order by x.ocorrido_em,x.id),'[]') into m_concorrentes from (
                    select o.id,p.nome,o.evento->>'tipo' tipo,o.ocorrido_em,o.recebido_em,o.relogio_suspeito
                    from suiri_private.eventos_offline o join public.perfis p on p.id=o.perfil_id and p.empresa_id::text=emp
                    where o.empresa_id=emp and o.evento->>'tarefa'=m.tid and o.estado<>'recusado'
                    and o.ocorrido_em>=inicio_dia-interval '24 hours' and o.ocorrido_em<fim_dia+interval '24 hours'
                    and o.evento->>'tipo' in ('missao_inicio','missao_fim')
                    order by o.ocorrido_em,o.id limit 20
                ) x;
            end if;
        end if;
        if not (m_tempos <@ dias_trabalho) then m_erros:=array_append(m_erros,'fora_jornada');end if;
        select coalesce(sum(extract(epoch from upper(f)-lower(f))),0) into m_segundos from unnest(m_tempos) f;
        if cardinality(m_erros)=0 then faixas:=faixas+m_tempos;end if;
        select coalesce(array_agg(distinct v order by v),'{}') into m_erros from unnest(m_erros) v;
        missoes:=missoes||jsonb_build_array(jsonb_build_object('tarefa',m.tid,'titulo',coalesce(tarefa.titulo,'Missão indisponível'),
            'fim',m_fim,'segundos',floor(m_segundos),'conflitos',m_erros,'compativel',cardinality(m_erros)=0,
            'concorrentes',m_concorrentes));
    end loop;
    select coalesce(sum(extract(epoch from upper(f)-lower(f))),0) into ativo_seg from unnest(faixas) f;
    select coalesce(array_agg(distinct v order by v),'{}') into problemas from unnest(problemas) v;
    r:=jsonb_build_object('perfil_id',p_perfil,'nome',pessoa.nome,'dia',p_dia,'entrada',entrada,'saida',saida,
        'descansos',descansos,'segundos_trabalhados',case when total_seg>=0 then floor(total_seg) end,
        'eventos_ponto',ids,'evidencias',evidencias,'problemas',problemas,
        'missoes',missoes,'segundos_missao_compativeis',floor(ativo_seg),
        'elegivel',cardinality(problemas)=0,'conciliado',ja,
        'conciliacao',case when ja then jsonb_build_object('id',c.id,'ponto_id',c.ponto_id,'criado_em',c.criado_em,'motivo',c.motivo,'resultado',c.resultado,
            'ponto_presente',exists(select 1 from public.livro_ponto p where p.id=c.ponto_id and p.suiri_conciliacao_offline=c.id)) end);
    return r||jsonb_build_object('previa',encode(sha256(convert_to(r::text,'UTF8')),'hex'));
end $$;
create or replace function public.suiri_previa_jornada_offline_v1(p_empresa text,p_perfil uuid,p_dia date)
returns jsonb language sql stable security invoker set search_path = '' as $$
select suiri_private.previa_jornada_offline(p_empresa,p_perfil,p_dia) $$;

-- Uma confirmação administrativa aplica a jornada inteira de uma vez. Não
-- usa a hora de sincronização nem desarma os gatilhos normais.
create or replace function suiri_private.conciliar_jornada_offline(p_empresa text,p_perfil uuid,p_dia date,p_previa text,p_motivo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid:=auth.uid();emp text:=suiri_private.empresa();r jsonb;c suiri_private.conciliacoes_offline;
    pessoa public.perfis; cid uuid:=gen_random_uuid();pid uuid:=gen_random_uuid();eventos uuid[];
begin
    if uid is null or emp is null or emp is distinct from p_empresa or not suiri_private.admin() or p_perfil is null then
        raise exception 'Somente administrador total da empresa pode conciliar.' using errcode='42501';end if;
    if p_dia is null or p_previa is null or p_motivo is null or length(btrim(p_motivo)) not between 5 and 400 then
        raise exception 'Confirme a prévia e informe uma justificativa.' using errcode='22023';end if;
    -- Mesmo lock da recepção 39 e o mesmo lock do fechamento 37.
    perform pg_advisory_xact_lock(hashtextextended(emp||':'||p_perfil::text,0));
    perform pg_advisory_xact_lock(hashtextextended(emp||':folha:'||p_perfil::text,0));
    perform pg_advisory_xact_lock(hashtextextended(emp||':ponto-offline:'||p_perfil::text,0));
    select * into pessoa from public.perfis p where p.id=p_perfil and p.empresa_id::text=emp for share;
    if not found then raise exception 'Perfil indisponível.' using errcode='42501';end if;
    perform 1 from suiri_private.vinculos_empresa v where v.usuario_id=p_perfil and v.empresa_id=pessoa.empresa_id and v.ativo for share;
    if not found then raise exception 'Vínculo inativo.' using errcode='42501';end if;
    perform 1 from public.empresas x where x.id=pessoa.empresa_id for share;
    select * into c from suiri_private.conciliacoes_offline where empresa_id=emp and perfil_id=p_perfil and dia=p_dia;
    if found then
        if c.previa is distinct from p_previa then raise exception 'Jornada já conciliada; consulte a trilha.' using errcode='40001';end if;
        if not exists(select 1 from public.livro_ponto p where p.id=c.ponto_id and p.suiri_conciliacao_offline=c.id) then
            raise exception 'O lançamento original foi removido. Não será reaplicado.' using errcode='40001';end if;
        return jsonb_build_object('id',c.id,'ponto_id',c.ponto_id,'conciliado',true,'repetido',true);
    end if;
    perform 1 from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil
        and x.ocorrido_em>=p_dia::timestamp at time zone 'America/Sao_Paulo'
        and x.ocorrido_em<(p_dia+1)::timestamp at time zone 'America/Sao_Paulo' for update;
    r:=suiri_private.previa_jornada_offline(p_empresa,p_perfil,p_dia);
    if r->>'previa' is distinct from p_previa then raise exception 'A prévia mudou. Atualize e confira novamente.' using errcode='40001';end if;
    if r->'elegivel' is distinct from 'true'::jsonb then raise exception 'Jornada não elegível; confira as pendências.' using errcode='22023';end if;
    select array_agg(v::uuid) into eventos from jsonb_array_elements_text(r->'eventos_ponto') v;
    insert into suiri_private.conciliacoes_offline(id,empresa_id,perfil_id,dia,ponto_id,eventos,previa,resultado,motivo,criado_por)
        values(cid,emp,p_perfil,p_dia,pid,eventos,p_previa,r-array['evidencias','missoes','previa'],btrim(p_motivo),uid);
    insert into public.livro_ponto(id,empresa_id,perfil_id,data_registro,status_turno,horario_entrada,horario_saida,suiri_conciliacao_offline)
        values(pid,pessoa.empresa_id,p_perfil,p_dia,'presente',(r->>'entrada')::timestamptz,(r->>'saida')::timestamptz,cid);
    -- O trigger 20 exige INSERT sem descansos; a atualização é interna validada.
    if jsonb_array_length(r->'descansos')>0 then
        update public.livro_ponto set suiri_descansos=r->'descansos' where id=pid;
    end if;
    update suiri_private.eventos_offline set estado='conferido',revisado_por=uid,revisado_em=clock_timestamp(),motivo=btrim(p_motivo)
        where empresa_id=emp and perfil_id=p_perfil and id=any(eventos) and estado='pendente';
    return jsonb_build_object('id',cid,'ponto_id',pid,'conciliado',true,'repetido',false);
end $$;
create or replace function public.suiri_conciliar_jornada_offline_v1(p_empresa text,p_perfil uuid,p_dia date,p_previa text,p_motivo text)
returns jsonb language sql security invoker set search_path = '' as $$
select suiri_private.conciliar_jornada_offline(p_empresa,p_perfil,p_dia,p_previa,p_motivo) $$;

revoke all on function suiri_private.jornadas_offline(text,date,boolean),public.suiri_jornadas_offline_v1(text,date,boolean),
    suiri_private.previa_jornada_offline(text,uuid,date),public.suiri_previa_jornada_offline_v1(text,uuid,date),
    suiri_private.conciliar_jornada_offline(text,uuid,date,text,text),public.suiri_conciliar_jornada_offline_v1(text,uuid,date,text,text)
from public,anon,authenticated;
grant execute on function suiri_private.jornadas_offline(text,date,boolean),public.suiri_jornadas_offline_v1(text,date,boolean),
    suiri_private.previa_jornada_offline(text,uuid,date),public.suiri_previa_jornada_offline_v1(text,uuid,date),
    suiri_private.conciliar_jornada_offline(text,uuid,date,text,text),public.suiri_conciliar_jornada_offline_v1(text,uuid,date,text,text)
to authenticated;
notify pgrst,'reload schema';
commit;
