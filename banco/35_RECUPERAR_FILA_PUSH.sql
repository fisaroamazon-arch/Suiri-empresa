begin;

-- Um evento recente pode chegar antes do primeiro registro ou da reconexão do aparelho.
create or replace function suiri_private.push_enfileirar(empresa_atual text, tipo text, ref text, dados jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare evento_id bigint;
begin
    if empresa_atual is null or ref is null then return; end if;

    insert into suiri_private.push_eventos(empresa,categoria,referencia,audiencia)
    values (empresa_atual,tipo,ref,dados)
    on conflict (empresa,categoria,referencia) do nothing returning id into evento_id;

    if evento_id is null then return; end if;
    insert into suiri_private.push_entregas(evento,instalacao,sessao)
    select evento_id,a.instalacao,a.sessao
    from suiri_private.push_aparelhos a
    join public.perfis p on p.id = a.perfil_id and p.empresa_id::text = a.empresa
    join suiri_private.vinculos_empresa v on v.usuario_id = p.id and v.empresa_id = p.empresa_id and v.ativo
    where a.empresa = empresa_atual and tipo = any(a.categorias)
        and a.atualizado_em >= now() - interval '60 days' and suiri_private.push_permite(p,tipo,dados);
end
$$;

create or replace function suiri_private.push_recuperar_recentes()
returns trigger language plpgsql set search_path = ''
as $$
begin
    insert into suiri_private.push_entregas as entrega(evento,instalacao,sessao)
    select e.id, new.instalacao, new.sessao
    from suiri_private.push_eventos e
    join public.perfis p on p.id = new.perfil_id and p.empresa_id::text = new.empresa
    join suiri_private.vinculos_empresa v on v.usuario_id = p.id and v.empresa_id = p.empresa_id and v.ativo
    where e.empresa = new.empresa and e.categoria = any(new.categorias)
        and e.criado_em >= now() - interval '5 minutes'
        and suiri_private.push_permite(p,e.categoria,e.audiencia)
    on conflict (evento,instalacao) do update
        set sessao = excluded.sessao, depois_de = now(), tentativas = 0, lease = null
        where not entrega.concluido and entrega.sessao is distinct from excluded.sessao;
    return new;
end
$$;

revoke all on function suiri_private.push_recuperar_recentes() from public, anon, authenticated;
create or replace trigger suiri_push_recuperar_recentes
    after insert or update of sessao, token, categorias on suiri_private.push_aparelhos
    for each row execute function suiri_private.push_recuperar_recentes();

commit;
