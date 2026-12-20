-- 4.4.46: evidência de localização de entrada/saída sem rastreamento contínuo.
-- Requer 03, 39, 40 e 41. Coordenadas não ficam no banco após conferência.
begin;
alter table suiri_private.eventos_offline
    add column if not exists conteudo_hash text,
    add column if not exists gps_selo jsonb;
-- A impressão identifica precisamente a configuração da área, não revela suas coordenadas.
create or replace function suiri_private.regra_gps_offline(p_empresa text)
returns text language sql stable security definer set search_path='' as $$
select case when e.ponto_raio_m is not null then encode(sha256(convert_to(jsonb_build_array(e.ponto_latitude,e.ponto_longitude,e.ponto_raio_m)::text,'UTF8')),'hex') end
from public.empresas e where e.id::text=p_empresa
$$;
revoke all on function suiri_private.regra_gps_offline(text) from public,anon,authenticated;

create or replace function suiri_private.politica_gps_offline(p_empresa text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare emp text:=suiri_private.empresa(); regra text;
begin
    if auth.uid() is null or emp is null or emp is distinct from p_empresa then raise exception 'Vínculo inativo.' using errcode='42501';end if;
    regra:=suiri_private.regra_gps_offline(emp);
    return jsonb_build_object('exigir',regra is not null,'regra',regra);
end $$;
create or replace function public.suiri_politica_gps_offline_v1(p_empresa text)
returns jsonb language sql stable security invoker set search_path='' as $$
select suiri_private.politica_gps_offline(p_empresa) $$;
revoke all on function suiri_private.politica_gps_offline(text), public.suiri_politica_gps_offline_v1(text) from public,anon,authenticated;
grant execute on function suiri_private.politica_gps_offline(text), public.suiri_politica_gps_offline_v1(text) to authenticated;

-- Retém apenas o resultado, a impressão da área, e o motivo. A coordenada
-- declarada não é uma atestação de presença nem permite aprovação automática.
create or replace function suiri_private.validar_gps_offline(p_empresa text,p_gps jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare emp public.empresas; regra text; lat double precision; lon double precision; prec double precision;
    h double precision; distancia double precision; motivo text:='invalido'; valido boolean:=false;
begin
    select * into emp from public.empresas e where e.id::text=p_empresa;
    regra:=suiri_private.regra_gps_offline(p_empresa);
    if p_gps is null then motivo:='sem_leitura';
    elsif jsonb_typeof(p_gps) is distinct from 'object' then motivo:='invalido';
    elsif regra is null or p_gps->>'regra' is distinct from regra then motivo:='regra_alterada';
    elsif p_gps->'indisponivel'='true'::jsonb then motivo:='sem_leitura';
    elsif jsonb_typeof(p_gps->'latitude') is distinct from 'number'
       or jsonb_typeof(p_gps->'longitude') is distinct from 'number'
       or jsonb_typeof(p_gps->'precisao') is distinct from 'number'
       or jsonb_typeof(p_gps->'idade_ms') is distinct from 'number'
       or jsonb_typeof(p_gps->'simulado') is distinct from 'boolean'
       or p_gps->>'provedor' is distinct from 'gps'
       or (p_gps-array['latitude','longitude','precisao','idade_ms','simulado','regra','provedor'])<>'{}'::jsonb
       then motivo:='invalido';
    elsif p_gps->'simulado'='true'::jsonb then motivo:='simulado';
    elsif (p_gps->>'idade_ms')::numeric not between 0 and 30000 then motivo:='leitura_antiga';
    elsif (p_gps->>'latitude')::numeric not between -90 and 90 or (p_gps->>'longitude')::numeric not between -180 and 180
       or (p_gps->>'precisao')::numeric <=0 or (p_gps->>'precisao')::numeric>emp.ponto_raio_m then motivo:='impreciso';
    else
        lat:=(p_gps->>'latitude')::double precision;lon:=(p_gps->>'longitude')::double precision;prec:=(p_gps->>'precisao')::double precision;
        h:=sin(radians(lat-emp.ponto_latitude)/2)^2+cos(radians(emp.ponto_latitude))*cos(radians(lat))*sin(radians(lon-emp.ponto_longitude)/2)^2;
        distancia:=12742000*asin(sqrt(greatest(0,least(1,h))));
        if distancia+prec<=emp.ponto_raio_m then valido:=true;motivo:='compativel';
        else motivo:='fora_ou_impreciso';end if;
    end if;
    return jsonb_build_object('validado',valido,'regra',regra,'motivo',motivo);
exception when numeric_value_out_of_range or invalid_text_representation then
    return jsonb_build_object('validado',false,'regra',regra,'motivo','invalido');
end $$;
revoke all on function suiri_private.validar_gps_offline(text,jsonb) from public,anon,authenticated;

create or replace function suiri_private.receber_evento_offline(p_empresa text, p_evento jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
    uid uuid := auth.uid();
    empresa text := suiri_private.empresa();
    e suiri_private.eventos_offline;
    eid uuid; lote_id uuid; ordem_local integer;
    tipo text; tarefa text; item text; execucao text;
    ocorreu timestamptz; captura timestamptz;
    horario bigint; base_horario bigint; decorrido bigint;
    referencia boolean := false; suspeito boolean; gps jsonb; hash_evento text;
begin
    if uid is null or empresa is null or empresa is distinct from p_empresa then
        raise exception 'Sessão sem vínculo ativo nesta empresa.' using errcode = '42501';
    end if;
    if jsonb_typeof(p_evento) is distinct from 'object' or octet_length(p_evento::text) > 4096
       or (p_evento - array['id','lote','ordem','tipo','tarefa','item','execucao','descricao','estado_base','ocorrido_ms','captura_ms','decorrido_ms','boot_igual','ref_missao','gps']) <> '{}'::jsonb then
        raise exception 'Evento inválido.' using errcode = '22023';
    end if;
    eid := (p_evento->>'id')::uuid; lote_id := (p_evento->>'lote')::uuid;
    ordem_local := (p_evento->>'ordem')::integer;
    tipo := p_evento->>'tipo'; tarefa := nullif(p_evento->>'tarefa',''); item := nullif(p_evento->>'item','');
    execucao := nullif(p_evento->>'execucao','');
    horario := (p_evento->>'ocorrido_ms')::bigint; base_horario := (p_evento->>'captura_ms')::bigint;
    decorrido := (p_evento->>'decorrido_ms')::bigint;
    if eid is null or lote_id is null or ordem_local is null or ordem_local not between 1 and 500
       or horario is null or base_horario is null or decorrido is null
       or horario not between 946684800000 and 4102444800000
       or base_horario not between 946684800000 and 4102444800000
       or decorrido < 0 or decorrido > 4102444800000
       or jsonb_typeof(p_evento->'boot_igual') is distinct from 'boolean'
       or tipo is null or tipo not in ('missao_inicio','missao_pausa','missao_retorno','subtarefa_concluir','missao_fim','ponto_entrada','ponto_saida','ponto_pausa','ponto_retorno')
       or length(coalesce(tarefa,'')) > 100 or length(coalesce(item,'')) > 100 or length(coalesce(execucao,'')) > 100
       or length(coalesce(p_evento->>'descricao','')) > 180 or length(coalesce(p_evento->>'estado_base','')) > 50
       or (tipo like 'ponto_%' and (tarefa is not null or item is not null or execucao is not null))
       or (tipo not like 'ponto_%' and tarefa is null)
       or (p_evento ? 'gps' and tipo not in ('ponto_entrada','ponto_saida'))
       or (p_evento ? 'ref_missao' and (tipo like 'ponto_%' or coalesce(p_evento->>'ref_missao','') !~ '^[a-f0-9]{64}$'))
       or ((tipo = 'subtarefa_concluir') is distinct from (item is not null)) then
        raise exception 'Conteúdo de evento inválido.' using errcode = '22023';
    end if;
    hash_evento:=encode(sha256(convert_to(p_evento::text,'UTF8')),'hex');
    if tarefa is not null then perform pg_advisory_xact_lock(hashtextextended(empresa||':missao-offline:'||tarefa,0));end if;
    -- Serializa a cota e as recepções concorrentes da mesma conta/empresa.
    perform pg_advisory_xact_lock(hashtextextended(empresa || ':' || uid::text, 0));
    select * into e from suiri_private.eventos_offline
    where empresa_id=empresa and perfil_id=uid and id=eid;
    if found then
        if (e.conteudo_hash is not null and e.conteudo_hash is distinct from hash_evento) or (e.conteudo_hash is null and e.evento is distinct from p_evento) then
            raise exception 'Identificador de evento já utilizado com outro conteúdo.' using errcode='23505';
        end if;
        return jsonb_build_object('id',e.id,'recebido_em',e.recebido_em,'estado',e.estado);
    end if;
    if (select count(*) from suiri_private.eventos_offline
        where empresa_id=empresa and perfil_id=uid and recebido_em >= clock_timestamp()-interval '24 hours') >= 2000 then
        raise exception 'Limite de recepção atingido. Preserve a fila e tente novamente mais tarde.' using errcode='54000';
    end if;
    ocorreu := to_timestamp(horario::double precision/1000);
    captura := to_timestamp(base_horario::double precision/1000);
    suspeito := ocorreu < captura or ocorreu > captura + interval '24 hours'
        or ocorreu > clock_timestamp() + interval '5 minutes'
        or not (p_evento->>'boot_igual')::boolean
        or abs((horario-base_horario)-decorrido) > 300000;
    -- Informação para revisão, não autorização para executar. Não revela dados de outra empresa.
    if tipo like 'ponto_%' then
        select exists(select 1 from public.perfis p where p.id=uid and p.empresa_id::text=empresa
            and p.suiri_livre_ponto is not false) into referencia;
    else
        select exists(select 1 from public.tarefas t join public.perfis p on p.id=uid and p.empresa_id=t.empresa_id
            where t.empresa_id::text=empresa and t.id::text=tarefa and p.suiri_participa_missoes
              and (t.assumido_por=uid or coalesce(to_jsonb(t.ajudantes),'[]'::jsonb) ? uid::text
                or (t.status='pendente' and (t.assumido_por is null or t.assumido_por=uid)
                    and (t.destinado_a=uid or (t.destinado_a is null and
                        (t.setor_destinado is null or t.setor_destinado in ('todos',p.setor))))))
              and (execucao is null or t.suiri_execucao_pontos::text=execucao)
              and (item is null or exists(select 1 from jsonb_array_elements(coalesce(t.subitens,'[]'::jsonb)) i where i->>'id'=item))) into referencia;
    end if;
    if tipo in ('ponto_entrada','ponto_saida') and (p_evento ? 'gps' or suiri_private.regra_gps_offline(empresa) is not null) then
        gps:=suiri_private.validar_gps_offline(empresa,p_evento->'gps');
    end if;
    insert into suiri_private.eventos_offline(empresa_id,perfil_id,id,lote,ordem,evento,ocorrido_em,capturado_em,relogio_suspeito,referencia_atual,conteudo_hash,gps_selo)
    values(empresa,uid,eid,lote_id,ordem_local,p_evento-'gps',ocorreu,captura,suspeito,referencia,hash_evento,gps) returning * into e;
    return jsonb_build_object('id',e.id,'recebido_em',e.recebido_em,'estado',e.estado);
end $$;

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
    total_seg numeric; ativo_seg numeric; r jsonb; ja boolean:=false; regra_gps text;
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
            'relogio_suspeito',e.relogio_suspeito,'referencia_atual',e.referencia_atual,'gps',e.gps_selo));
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
    regra_gps:=suiri_private.regra_gps_offline(emp);
    if exists(select 1 from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil
        and x.id=any(ids) and x.evento->>'tipo' in ('ponto_entrada','ponto_saida')
        and (regra_gps is not null or x.gps_selo is not null)
        and (x.gps_selo->'validado' is distinct from 'true'::jsonb or x.gps_selo->>'regra' is distinct from regra_gps)) then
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
        'eventos_ponto',ids,'evidencias',evidencias,'problemas',problemas,'gps_exigido',regra_gps is not null,
        'missoes',missoes,'segundos_missao_compativeis',floor(ativo_seg),
        'elegivel',cardinality(problemas)=0,'conciliado',ja,
        'conciliacao',case when ja then jsonb_build_object('id',c.id,'ponto_id',c.ponto_id,'criado_em',c.criado_em,'motivo',c.motivo,'resultado',c.resultado,
            'ponto_presente',exists(select 1 from public.livro_ponto p where p.id=c.ponto_id and p.suiri_conciliacao_offline=c.id)) end);
    return r||jsonb_build_object('previa',encode(sha256(convert_to(r::text,'UTF8')),'hex'));
end $$;

create or replace function suiri_private.listar_eventos_offline(p_equipe boolean,p_pendentes boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid:=auth.uid(); empresa text:=suiri_private.empresa(); resultado jsonb;
begin
    if uid is null or empresa is null or (p_equipe is true and not suiri_private.admin()) then
        raise exception 'Acesso não autorizado.' using errcode='42501';
    end if;
    select coalesce(jsonb_agg(to_jsonb(r) order by r.ocorrido_em,r.recebido_em,r.id),'[]'::jsonb) into resultado
    from (
        select e.id,e.perfil_id,p.nome,e.lote,e.ordem,e.evento,e.ocorrido_em,e.recebido_em,e.relogio_suspeito,e.referencia_atual,
            e.estado,e.revisado_em,e.motivo,e.gps_selo,
            (nullif(e.evento->>'tarefa','') is not null and exists (
                select 1 from suiri_private.eventos_offline o
                where o.empresa_id=e.empresa_id and o.perfil_id<>e.perfil_id and o.estado<>'recusado'
                and o.evento->>'tarefa'=e.evento->>'tarefa'
                and o.ocorrido_em between e.ocorrido_em-interval '24 hours' and e.ocorrido_em+interval '24 hours'
                and o.evento->>'tipo' in ('missao_inicio','missao_fim') and e.evento->>'tipo' in ('missao_inicio','missao_fim')
            )) as possivel_conflito
        from suiri_private.eventos_offline e join public.perfis p on p.id=e.perfil_id
        where e.empresa_id=empresa and (p_equipe is true or e.perfil_id=uid) and (p_pendentes is not true or e.estado='pendente')
        order by e.ocorrido_em,e.recebido_em,e.id limit 200
    ) r;
    return resultado;
end $$;
notify pgrst,'reload schema';
commit;
