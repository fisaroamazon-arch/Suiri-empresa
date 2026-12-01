begin;

alter table public.empresas
    add column if not exists suiri_historico_inicio time not null default time '06:00',
    add column if not exists suiri_historico_fim time not null default time '23:30',
    add column if not exists suiri_entrada_prevista time not null default time '09:30',
    add column if not exists suiri_falta_a_partir time not null default time '14:30';

do $$
begin
    if not exists (select 1 from pg_constraint
        where conrelid = 'public.empresas'::regclass and conname = 'suiri_horarios_mesmo_dia') then
        alter table public.empresas add constraint suiri_horarios_mesmo_dia check (
            suiri_historico_inicio < suiri_historico_fim
            and suiri_entrada_prevista < suiri_falta_a_partir
            and suiri_historico_fim < time '24:00'
            and suiri_falta_a_partir < time '24:00'
        );
    end if;
end
$$;

notify pgrst, 'reload schema';
commit;
