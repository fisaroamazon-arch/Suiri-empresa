-- 4.4.47 — Conciliação administrativa por execução/data; não alterar produção sem homologação.
-- Depende de 39,40,41,42. V1 continua disponível para a execução individual com pausas.
begin;
create or replace function suiri_private.referencias_missoes_offline_v2(p_empresa text,p_tarefas text[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); emp text:=suiri_private.empresa(); r jsonb;
begin
    if uid is null or emp is null or emp is distinct from p_empresa then raise exception 'Vínculo inativo.' using errcode='42501';end if;
    if p_tarefas is null or cardinality(p_tarefas)>180 then raise exception 'Lista inválida.' using errcode='22023';end if;
    select coalesce(jsonb_object_agg(t.id::text,jsonb_build_object('hash',suiri_private.hash_missao_offline(t),'fluxo',2,'recorrente',t.recorrente is true,
      'dados',jsonb_build_object('id',t.id,'empresa_id',t.empresa_id,'titulo',t.titulo,'status',t.status,'destinado_a',t.destinado_a,
      'assumido_por',t.assumido_por,'ajudantes',t.ajudantes,'setor_destinado',t.setor_destinado,'subitens',t.subitens,
      'suiri_pausa_inicio',t.suiri_pausa_inicio,'prioridade',t.prioridade,'suiri_execucao_pontos',t.suiri_execucao_pontos,
      'suiri_checklist_obrigatorio',t.suiri_checklist_obrigatorio))),'{}') into r
    from public.tarefas t join public.perfis p on p.id=uid and p.empresa_id=t.empresa_id
    where t.empresa_id::text=emp and t.id::text=any(p_tarefas) and p.suiri_participa_missoes
      and t.autonoma is not true and (
          (t.status='pendente' and t.assumido_por is null and t.suiri_execucao_pontos is null
            and (t.destinado_a=uid or (t.destinado_a is null and (t.setor_destinado is null or t.setor_destinado in ('todos',p.setor)))))
          or (t.status='em_andamento' and t.suiri_execucao_pontos is not null
             and (t.assumido_por=uid or coalesce(to_jsonb(t.ajudantes),'[]') ? uid::text)));
    return r;
end $$;
create or replace function public.suiri_referencias_missoes_offline_v2(p_empresa text,p_tarefas text[])
returns jsonb language sql stable security invoker set search_path='' as $$
select suiri_private.referencias_missoes_offline_v2(p_empresa,p_tarefas) $$;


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
       or tipo is null or tipo not in ('missao_inicio','missao_apoio_inicio','missao_apoio_fim','missao_pausa','missao_retorno','subtarefa_concluir','missao_fim','ponto_entrada','ponto_saida','ponto_pausa','ponto_retorno')
       or length(coalesce(tarefa,'')) > 100 or length(coalesce(item,'')) > 100 or length(coalesce(execucao,'')) > 100
       or length(coalesce(p_evento->>'descricao','')) > 180 or length(coalesce(p_evento->>'estado_base','')) > 50
       or (tipo like 'ponto_%' and (tarefa is not null or item is not null or execucao is not null))
       or (tipo not like 'ponto_%' and tarefa is null)
       or (tipo in ('missao_apoio_inicio','missao_apoio_fim') and not (p_evento ? 'ref_missao'))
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

create table if not exists suiri_private.conciliacoes_coletivas_offline (
    id uuid primary key default gen_random_uuid(),
    empresa_id text not null,tarefa_id text not null,dia date not null,
    responsavel uuid not null references public.perfis(id) on delete cascade,
    execucao uuid not null unique,previa text not null,
    motivo text not null check(length(btrim(motivo)) between 5 and 400),
    criado_por uuid references public.perfis(id) on delete set null,
    criado_em timestamptz not null default clock_timestamp(),
    unique(empresa_id,tarefa_id,dia)
);
create index if not exists suiri_eventos_offline_tarefa_dia on suiri_private.eventos_offline(empresa_id,(evento->>'tarefa'),ocorrido_em);
alter table suiri_private.conciliacoes_coletivas_offline enable row level security;
revoke all on suiri_private.conciliacoes_coletivas_offline from public,anon,authenticated;
create or replace function suiri_private.excluir_conciliacoes_coletivas_empresa()
returns trigger language plpgsql security definer set search_path='' as $$
begin delete from suiri_private.conciliacoes_coletivas_offline where empresa_id=old.id::text;return old;end $$;
revoke all on function suiri_private.excluir_conciliacoes_coletivas_empresa() from public,anon,authenticated;
drop trigger if exists suiri_excluir_conciliacoes_coletivas_empresa on public.empresas;
create trigger suiri_excluir_conciliacoes_coletivas_empresa after delete on public.empresas
for each row execute function suiri_private.excluir_conciliacoes_coletivas_empresa();

-- Todas as evidências da execução e os horários de cada integrante são comparados.
-- Sem inferir vencedor por ordem de chegada; pausas coletivas e apoios encerrados
-- antes da conclusão ficam fora deste fluxo (não inventar um intervalo).
create or replace function suiri_private.previa_coletiva_offline(p_empresa text,p_dia date,p_tarefa text)
returns jsonb language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare
    emp text:=suiri_private.empresa(); t public.tarefas; e suiri_private.eventos_offline; p public.perfis;
    ponto public.livro_ponto; recibo suiri_private.conciliacoes_coletivas_offline;
    a timestamptz;b timestamptz; ini timestamptz; fim timestamptz; ultimo timestamptz; inicio_pessoa timestamptz; final_pessoa timestamptz;
    estado text; base_estado text; base_exec text; referencia text; dono uuid; ator text; acao text; item text;
    equipe jsonb:='{}'; fim_apoio jsonb:='{}'; ultimos jsonb:='{}'; lotes jsonb:='{}'; ordens jsonb:='{}';
    trilha jsonb:='[]'; pessoas jsonb:='[]'; erros text[]:='{}'; marcados text[]:='{}'; membro record; pausa record;
    r jsonb; j tstzmultirange; vigencia timestamptz; hist timestamptz; pontos_hash text; ja boolean:=false;
begin
    if auth.uid() is null or emp is null or emp is distinct from p_empresa or not suiri_private.admin()
      then raise exception 'Somente administrador total da empresa.' using errcode='42501';end if;
    if p_dia is null or p_dia<date '2000-01-01' or p_dia>(now() at time zone 'America/Sao_Paulo')::date
      or p_tarefa is null or length(p_tarefa) not between 1 and 100 then raise exception 'Parâmetros inválidos.' using errcode='22023';end if;
    a:=p_dia::timestamp at time zone 'America/Sao_Paulo';b:=(p_dia+1)::timestamp at time zone 'America/Sao_Paulo';
    if not exists(select 1 from suiri_private.eventos_offline x where x.empresa_id=emp and x.evento->>'tarefa'=p_tarefa
      and x.ocorrido_em>=a and x.ocorrido_em<b) then raise exception 'Não há evidência nesta data.' using errcode='42501';end if;
    if (select count(*) from suiri_private.eventos_offline x where x.empresa_id=emp and x.evento->>'tarefa'=p_tarefa
      and x.ocorrido_em>=a and x.ocorrido_em<b)>500 then raise exception 'Revisão manual necessária.' using errcode='54000';end if;
    select * into recibo from suiri_private.conciliacoes_coletivas_offline x where x.empresa_id=emp and x.tarefa_id=p_tarefa and x.dia=p_dia;
    ja:=found;
    if ja then erros:=array_append(erros,'missao_ja_conciliada');end if;
    select * into t from public.tarefas x where x.empresa_id::text=emp and x.id::text=p_tarefa;
    if not found then erros:=array_append(erros,'missao_ausente');
    else
        referencia:=suiri_private.hash_missao_offline(t);
        base_estado:=t.status;base_exec:=t.suiri_execucao_pontos::text;
        if t.autonoma is true or t.status not in ('pendente','em_andamento') or t.suiri_pausa_inicio is not null
           or t.suiri_pausa_total_ms<>0 or t.hora_fim is not null then erros:=array_append(erros,'missao_alterada');end if;
        select max(h.concluida_em) into hist from public.suiri_historico_tarefas h where h.empresa_id=t.empresa_id and h.tarefa_id=p_tarefa;
        if hist is not null and (t.recorrente is not true or hist>=a or t.ultimo_reinicio is null
           or t.ultimo_reinicio <= (hist at time zone 'America/Sao_Paulo')::date or t.ultimo_reinicio>p_dia)
           then erros:=array_append(erros,'ciclo_rotina');end if;
        if exists(select 1 from suiri_private.conciliacoes_missoes_offline x where x.empresa_id=emp and x.tarefa_id=p_tarefa)
           then erros:=array_append(erros,'missao_ja_conciliada');end if;
        if jsonb_typeof(t.subitens) is distinct from 'array' then erros:=array_append(erros,'checklist');
        elsif jsonb_array_length(t.subitens)>30
          or exists(select 1 from jsonb_array_elements(t.subitens) s where nullif(s->>'id','') is null)
          or (select count(distinct s->>'id') from jsonb_array_elements(t.subitens) s)<>jsonb_array_length(t.subitens)
          then erros:=array_append(erros,'checklist');
        else
            select coalesce(array_agg(s->>'id'),'{}') into marcados from jsonb_array_elements(t.subitens) s where s->'concluido'='true'::jsonb;
        end if;
        if base_estado='pendente' then
            if t.assumido_por is not null or base_exec is not null or t.hora_inicio is not null
               or coalesce(to_jsonb(t.ajudantes),'[]')<>'[]'::jsonb or cardinality(marcados)>0
               then erros:=array_append(erros,'missao_alterada');end if;
        elsif base_estado='em_andamento' then
            dono:=t.assumido_por;ini:=t.suiri_pontos_inicio;
            if dono is null or ini is null or ini<a or ini>=b or base_exec is null then
                erros:=array_append(erros,'missao_alterada');
            else
                -- Só continua uma execução online intacta, com um trecho ainda aberto por participante.
                for membro in select distinct id from (
                    select dono id union all select value::uuid from jsonb_array_elements_text(coalesce(to_jsonb(t.ajudantes),'[]'))
                ) q loop
                    select min(i.inicio) into inicio_pessoa from suiri_private.atividade_pontos i
                      where i.empresa_id=t.empresa_id and i.execucao=t.suiri_execucao_pontos and i.perfil_id=membro.id and i.fim is null;
                    if inicio_pessoa is null or inicio_pessoa<ini or (membro.id=dono and inicio_pessoa<>ini)
                       or (select count(*) from suiri_private.atividade_pontos i where i.execucao=t.suiri_execucao_pontos and i.perfil_id=membro.id)<>1 then
                        erros:=array_append(erros,'intervalos_online');
                    else equipe:=equipe||jsonb_build_object(membro.id::text,inicio_pessoa);end if;
                end loop;
                if exists(select 1 from suiri_private.atividade_pontos i where i.execucao=t.suiri_execucao_pontos
                    and (i.empresa_id is distinct from t.empresa_id or not equipe ? i.perfil_id::text))
                    then erros:=array_append(erros,'intervalos_online');end if;
            end if;
        end if;
    end if;
    estado:=coalesce(base_estado,'ausente');
    -- Eventos recusados continuam no histórico e são explicitamente excluídos da proposta.
    for e in select * from suiri_private.eventos_offline x where x.empresa_id=emp and x.evento->>'tarefa'=p_tarefa
      and x.ocorrido_em>=a and x.ocorrido_em<b and x.estado<>'recusado' order by x.ocorrido_em,x.perfil_id,x.lote,x.ordem,x.id
    loop
        ator:=e.perfil_id::text;acao:=e.evento->>'tipo';item:=e.evento->>'item';
        trilha:=trilha||jsonb_build_array(jsonb_build_object('id',e.id,'perfil',e.perfil_id,'tipo',acao,'item',item,
          'hora',e.ocorrido_em,'recebido_em',e.recebido_em,'lote',e.lote,'ordem',e.ordem,'estado',e.estado,'ref',e.evento->>'ref_missao'));
        if e.relogio_suspeito or e.ocorrido_em>now() or e.capturado_em<a or e.capturado_em>=b or not e.referencia_atual
          or (ultimo is not null and e.ocorrido_em<=ultimo)
          or (equipe ? ator and e.ocorrido_em<(equipe->>ator)::timestamptz)
          or (lotes ? ator and (lotes->>ator<>e.lote::text or (ordens->>ator)::int>=e.ordem))
          or (select count(*) from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=e.perfil_id
             and x.lote=e.lote and x.ordem<=e.ordem)<>e.ordem
          then erros:=array_append(erros,'evidencia_missao');end if;
        if referencia is null or e.evento->>'ref_missao' is distinct from referencia
          or e.evento->>'estado_base' is distinct from base_estado or nullif(e.evento->>'execucao','') is distinct from base_exec
          or t.criado_em is null or t.criado_em>e.capturado_em or (base_estado='em_andamento' and (ini is null or e.capturado_em<ini))
          then erros:=array_append(erros,'versao_missao');end if;
        lotes:=lotes||jsonb_build_object(ator,e.lote);ordens:=ordens||jsonb_build_object(ator,e.ordem);
        ultimos:=ultimos||jsonb_build_object(ator,e.ocorrido_em);ultimo:=e.ocorrido_em;
        select * into p from public.perfis x where x.id=e.perfil_id and x.empresa_id::text=emp
          and exists(select 1 from suiri_private.vinculos_empresa v where v.usuario_id=x.id and v.empresa_id=x.empresa_id and v.ativo);
        if not found or p.suiri_participa_missoes is not true or p.suiri_livre_ponto is not true or coalesce(p.tipo_contrato,'fixo')<>'fixo'
          then erros:=array_append(erros,'perfil_ou_contrato');end if;
        if base_estado='pendente' and (t.destinado_a is not null and t.destinado_a<>e.perfil_id
          or t.destinado_a is null and t.setor_destinado is not null and t.setor_destinado<>'todos' and t.setor_destinado is distinct from p.setor)
          then erros:=array_append(erros,'perfil_ou_contrato');end if;
        case acao
        when 'missao_inicio' then
            if estado='pendente' and dono is null then dono:=e.perfil_id;ini:=e.ocorrido_em;estado:='em_andamento';
                equipe:=equipe||jsonb_build_object(ator,ini);
            else erros:=array_append(erros,'conflito_equipe');end if;
        when 'missao_apoio_inicio' then
            if base_estado='pendente' and estado='em_andamento' and not equipe ? ator and dono<>e.perfil_id then
                equipe:=equipe||jsonb_build_object(ator,e.ocorrido_em);
            else erros:=array_append(erros,'sequencia_missao');end if;
        when 'subtarefa_concluir' then
            if estado='em_andamento' and equipe ? ator and not fim_apoio ? ator
              and not coalesce(item=any(marcados),false) and exists(select 1 from jsonb_array_elements(t.subitens) s where s->>'id'=item)
              then marcados:=array_append(marcados,item);
            else erros:=array_append(erros,'checklist');end if;
        when 'missao_fim' then
            if estado='em_andamento' and dono=e.perfil_id and ini<e.ocorrido_em then fim:=e.ocorrido_em;estado:='concluida';
            else erros:=array_append(erros,'conflito_equipe');end if;
        when 'missao_apoio_fim' then
            if estado='concluida' and equipe ? ator and dono<>e.perfil_id and not fim_apoio ? ator then
                fim_apoio:=fim_apoio||jsonb_build_object(ator,e.ocorrido_em);
            else erros:=array_append(erros,'apoio_sem_confirmacao');end if;
        else erros:=array_append(erros,'pausa_coletiva');
        end case;
    end loop;
    if fim is null or ini is null or fim<=ini or dono is null then erros:=array_append(erros,'missao_incompleta');end if;
    if t.id is not null and t.suiri_checklist_obrigatorio is not false and exists (
      select 1 from jsonb_array_elements(t.subitens) s where s->'opcional' is distinct from 'true'::jsonb and not coalesce(s->>'id'=any(marcados),false))
       then erros:=array_append(erros,'checklist');end if;
    -- Evidência em outro dia da mesma cópia ou de uma execução online exige revisão.
    if exists(select 1 from suiri_private.eventos_offline x where x.empresa_id=emp and x.evento->>'tarefa'=p_tarefa and x.estado<>'recusado'
      and (x.ocorrido_em<a or x.ocorrido_em>=b) and (x.evento->>'ref_missao'=referencia or (base_exec is not null and x.evento->>'execucao'=base_exec)))
       then erros:=array_append(erros,'lote_incompleto_ou_multidia');end if;
    select greatest(desde,taxa_atual_desde) into vigencia from suiri_private.vigencia_pontos_jornada where unica;
    if ini is null or vigencia is null or ini<vigencia then erros:=array_append(erros,'periodo_xp');end if;
    for membro in select key,value from jsonb_each_text(equipe) order by key loop
        inicio_pessoa:=membro.value::timestamptz;
        final_pessoa:=greatest(fim,(ultimos->>membro.key)::timestamptz);
        if membro.key<>dono::text and not fim_apoio ? membro.key then erros:=array_append(erros,'apoio_sem_confirmacao');end if;
        select * into p from public.perfis x where x.id=membro.key::uuid and x.empresa_id::text=emp
          and exists(select 1 from suiri_private.vinculos_empresa v where v.usuario_id=x.id and v.empresa_id=x.empresa_id and v.ativo);
        if not found or p.suiri_participa_missoes is not true or p.suiri_livre_ponto is not true or coalesce(p.tipo_contrato,'fixo')<>'fixo'
          then erros:=array_append(erros,'perfil_ou_contrato');end if;
        select * into ponto from public.livro_ponto x where x.empresa_id=t.empresa_id and x.perfil_id=membro.key::uuid
          and x.data_registro=p_dia and x.status_turno='presente' and x.horario_entrada<x.horario_saida limit 1;
        pontos_hash:=null;
        if not found or (select count(*) from public.livro_ponto x where x.empresa_id=t.empresa_id and x.perfil_id=membro.key::uuid
            and (x.data_registro=p_dia or (x.horario_entrada<b and (x.horario_saida is null or x.horario_saida>a))))<>1
          then erros:=array_append(erros,'ponto_oficial_necessario');
        else
            pontos_hash:=encode(sha256(convert_to(to_jsonb(ponto)::text,'UTF8')),'hex');
            j:=tstzmultirange(tstzrange(ponto.horario_entrada,ponto.horario_saida,'[)'));
            for pausa in select value v from jsonb_array_elements(coalesce(ponto.suiri_descansos,'[]')) loop
                if pausa.v->>'inicio' is not null then
                    if pausa.v->>'fim' is null or (pausa.v->>'fim')::timestamptz<(pausa.v->>'inicio')::timestamptz then
                        erros:=array_append(erros,'ponto_oficial_necessario');
                    else j:=j-tstzmultirange(tstzrange((pausa.v->>'inicio')::timestamptz,(pausa.v->>'fim')::timestamptz,'[)'));end if;
                end if;
            end loop;
            if fim is null or inicio_pessoa>=fim or final_pessoa is null or final_pessoa<inicio_pessoa
                or not tstzrange(inicio_pessoa,final_pessoa,'[)')<@j
              then erros:=array_append(erros,'fora_jornada');end if;
        end if;
        if exists(select 1 from suiri_private.fechamentos_pagamento f where f.empresa=emp and f.perfil_id=membro.key::uuid and p_dia between f.inicio and f.fim)
          then erros:=array_append(erros,'folha_fechada');end if;
        pessoas:=pessoas||jsonb_build_array(jsonb_build_object('id',membro.key,'nome',p.nome,'inicio',inicio_pessoa,'fim',fim,
          'segundos',case when fim>inicio_pessoa then floor(extract(epoch from fim-inicio_pessoa)) else 0 end,'ponto_hash',pontos_hash,
          'confirmado',membro.key=dono::text or fim_apoio ? membro.key));
    end loop;
    select coalesce(array_agg(distinct x order by x),'{}') into erros from unnest(erros) x;
    r:=jsonb_build_object('dia',p_dia,'tarefa',p_tarefa,'titulo',coalesce(t.titulo,'Missão indisponível'),'responsavel',dono,
        'inicio',ini,'fim',fim,'base',base_estado,'execucao_base',base_exec,'recorrente',t.recorrente is true,
        'ref',referencia,'participantes',pessoas,'trilha',trilha,'problemas',erros,'elegivel',cardinality(erros)=0,'conciliada',ja,
        'recibo',case when ja then jsonb_build_object('id',recibo.id,'motivo',recibo.motivo,'execucao',recibo.execucao) end);
    return r||jsonb_build_object('previa',encode(sha256(convert_to(r::text,'UTF8')),'hex'));
end $$;
create or replace function suiri_private.conciliar_coletiva_offline(p_empresa text,p_dia date,p_tarefa text,p_previa text,p_motivo text)
returns jsonb language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
    uid uuid:=auth.uid();emp text:=suiri_private.empresa();r jsonb; membro record; e suiri_private.eventos_offline;
    t public.tarefas;c suiri_private.conciliacoes_coletivas_offline; item jsonb; pos integer; id_recibo uuid:=gen_random_uuid();
    dono uuid;exec uuid; a timestamptz;b timestamptz; anterior text:=current_setting('suiri.interno',true);
begin
    if uid is null or emp is null or emp is distinct from p_empresa or not suiri_private.admin() then
        raise exception 'Somente administrador total da empresa.' using errcode='42501';end if;
    if p_dia is null or p_tarefa is null or length(p_tarefa) not between 1 and 100 or p_previa is null
      or p_motivo is null or length(btrim(p_motivo)) not between 5 and 400 then raise exception 'Confirme a prévia e justifique.' using errcode='22023';end if;
    a:=p_dia::timestamp at time zone 'America/Sao_Paulo';b:=(p_dia+1)::timestamp at time zone 'America/Sao_Paulo';
    perform pg_advisory_xact_lock(hashtextextended(emp||':missao-offline:'||p_tarefa,0));
    select * into c from suiri_private.conciliacoes_coletivas_offline x where x.empresa_id=emp and x.tarefa_id=p_tarefa and x.dia=p_dia;
    if found then
        if c.previa=p_previa and exists(select 1 from public.suiri_historico_tarefas h where h.empresa_id::text=emp
          and h.tarefa_id=p_tarefa and h.registro->>'suiri_execucao_pontos'=c.execucao::text)
          then return jsonb_build_object('id',c.id,'execucao',c.execucao,'conciliada',true,'repetida',true);end if;
        raise exception 'Execução já conciliada.' using errcode='40001';
    end if;
    -- Leitura inicial decide a lista de bloqueios; após os bloqueios, recalcula tudo.
    r:=suiri_private.previa_coletiva_offline(emp,p_dia,p_tarefa);
    if r->>'previa' is distinct from p_previa or r->'elegivel' is distinct from 'true'::jsonb then
      raise exception 'Prévia alterada ou não elegível.' using errcode='40001';end if;
    for membro in select value->>'id' id from jsonb_array_elements(r->'participantes') order by value->>'id' loop
        perform pg_advisory_xact_lock(hashtextextended(emp||':'||membro.id,0));
        perform pg_advisory_xact_lock(hashtextextended(emp||':folha:'||membro.id,0));
        perform pg_advisory_xact_lock(hashtextextended(emp||':ponto-offline:'||membro.id,0));
        perform 1 from public.perfis p where p.id=membro.id::uuid and p.empresa_id::text=emp for share;
        perform 1 from suiri_private.vinculos_empresa v where v.usuario_id=membro.id::uuid and v.empresa_id::text=emp and v.ativo for share;
        perform 1 from public.livro_ponto x where x.empresa_id::text=emp and x.perfil_id=membro.id::uuid and x.data_registro=p_dia for share;
    end loop;
    select * into t from public.tarefas x where x.empresa_id::text=emp and x.id::text=p_tarefa for update;
    if not found then raise exception 'Missão indisponível.' using errcode='42501';end if;
    perform 1 from suiri_private.eventos_offline x where x.empresa_id=emp and x.evento->>'tarefa'=p_tarefa for update;
    r:=suiri_private.previa_coletiva_offline(emp,p_dia,p_tarefa);
    if r->>'previa' is distinct from p_previa or r->'elegivel' is distinct from 'true'::jsonb then
      raise exception 'Prévia alterada ou não elegível.' using errcode='40001';end if;
    dono:=(r->>'responsavel')::uuid;
    perform set_config('suiri.interno','sim',true);
    insert into suiri_private.replay_missao_ctx values(pg_backend_pid(),txid_current(),emp,p_tarefa,dono,(r->>'inicio')::timestamptz);
    for e in select * from suiri_private.eventos_offline x where x.empresa_id=emp and x.evento->>'tarefa'=p_tarefa
      and x.ocorrido_em>=a and x.ocorrido_em<b and x.estado<>'recusado' order by x.ocorrido_em,x.perfil_id,x.lote,x.ordem,x.id
    loop
        update suiri_private.replay_missao_ctx set ocorrido=e.ocorrido_em,perfil=e.perfil_id where backend=pg_backend_pid() and transacao=txid_current();
        case e.evento->>'tipo'
        when 'missao_inicio' then
            update public.tarefas set status='em_andamento',assumido_por=dono,hora_inicio=e.ocorrido_em where id=t.id returning * into t;
        when 'missao_apoio_inicio' then
            update public.tarefas set ajudantes=(select z.ajudantes from jsonb_populate_record(null::public.tarefas,
              jsonb_build_object('ajudantes',coalesce(to_jsonb(t.ajudantes),'[]')||jsonb_build_array(e.perfil_id))) z)
              where id=t.id returning * into t;
        when 'subtarefa_concluir' then
            select s.item,s.n::int-1 into item,pos from jsonb_array_elements(t.subitens) with ordinality s(item,n) where s.item->>'id'=e.evento->>'item';
            item:=item||jsonb_build_object('concluido',true,'feito_por',e.perfil_id,'concluido_em',e.ocorrido_em);
            update public.tarefas set subitens=jsonb_set(subitens,array[pos::text],item,false) where id=t.id returning * into t;
        when 'missao_fim' then
            update public.tarefas set status='concluida',hora_fim=e.ocorrido_em,aguardando_aprovacao=false where id=t.id returning * into t;
        when 'missao_apoio_fim' then null; -- comprovação, não estende XP além da conclusão
        else raise exception 'Evento inesperado durante replay.' using errcode='22023';
        end case;
    end loop;
    exec:=t.suiri_execucao_pontos;
    if exec is null or t.status<>'concluida' or t.suiri_finalizado_por is distinct from dono
       or t.suiri_pontos_inicio is distinct from (r->>'inicio')::timestamptz or t.suiri_pontos_fim is distinct from (r->>'fim')::timestamptz
       or (r->>'execucao_base' is not null and r->>'execucao_base'<>exec::text)
       or not exists(select 1 from public.suiri_historico_tarefas h where h.empresa_id=t.empresa_id and h.tarefa_id=p_tarefa
         and h.concluida_em=t.hora_fim and h.registro->>'suiri_execucao_pontos'=exec::text)
       or (select count(*) from suiri_private.atividade_pontos i where i.execucao=exec)<>jsonb_array_length(r->'participantes')
       or exists(select 1 from jsonb_array_elements(r->'participantes') p where not exists (
          select 1 from suiri_private.atividade_pontos i where i.execucao=exec and i.empresa_id=t.empresa_id and i.perfil_id=(p->>'id')::uuid
            and i.inicio=(p->>'inicio')::timestamptz and i.fim=(p->>'fim')::timestamptz))
       then raise exception 'Falha de integridade; lançamento revertido.' using errcode='22023';end if;
    insert into suiri_private.conciliacoes_coletivas_offline(id,empresa_id,tarefa_id,dia,responsavel,execucao,previa,motivo,criado_por)
      values(id_recibo,emp,p_tarefa,p_dia,dono,exec,p_previa,btrim(p_motivo),uid);
    update suiri_private.eventos_offline x set estado='conferido',revisado_por=uid,revisado_em=clock_timestamp(),motivo=btrim(p_motivo)
      where x.empresa_id=emp and x.evento->>'tarefa'=p_tarefa and x.ocorrido_em>=a and x.ocorrido_em<b and x.estado='pendente';
    delete from suiri_private.replay_missao_ctx where backend=pg_backend_pid() and transacao=txid_current();
    perform set_config('suiri.interno',coalesce(anterior,'nao'),true);
    return jsonb_build_object('id',id_recibo,'execucao',exec,'conciliada',true,'repetida',false);
end $$;

create or replace function public.suiri_previa_coletiva_offline_v1(p_empresa text,p_dia date,p_tarefa text)
returns jsonb language sql stable security invoker set search_path='' as $$
select suiri_private.previa_coletiva_offline(p_empresa,p_dia,p_tarefa) $$;
create or replace function public.suiri_conciliar_coletiva_offline_v1(p_empresa text,p_dia date,p_tarefa text,p_previa text,p_motivo text)
returns jsonb language sql security invoker set search_path='' as $$
select suiri_private.conciliar_coletiva_offline(p_empresa,p_dia,p_tarefa,p_previa,p_motivo) $$;
revoke all on function suiri_private.referencias_missoes_offline_v2(text,text[]),public.suiri_referencias_missoes_offline_v2(text,text[]),
  suiri_private.previa_coletiva_offline(text,date,text), public.suiri_previa_coletiva_offline_v1(text,date,text),
  suiri_private.conciliar_coletiva_offline(text,date,text,text,text),public.suiri_conciliar_coletiva_offline_v1(text,date,text,text,text)
  from public,anon,authenticated;
grant execute on function suiri_private.referencias_missoes_offline_v2(text,text[]),public.suiri_referencias_missoes_offline_v2(text,text[]),
  suiri_private.previa_coletiva_offline(text,date,text), public.suiri_previa_coletiva_offline_v1(text,date,text),
  suiri_private.conciliar_coletiva_offline(text,date,text,text,text),public.suiri_conciliar_coletiva_offline_v1(text,date,text,text,text)
  to authenticated;
notify pgrst,'reload schema';
commit;
