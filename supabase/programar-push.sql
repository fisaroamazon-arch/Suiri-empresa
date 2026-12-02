-- Depois de publicar a Edge Function e cadastrar suiri_push_url e suiri_push_worker no Vault.
do $$
begin
    if not exists(select 1 from vault.decrypted_secrets where name = 'suiri_push_url')
        or not exists(select 1 from vault.decrypted_secrets where name = 'suiri_push_worker') then
        raise exception 'Cadastre suiri_push_url e suiri_push_worker no Vault antes de ativar o envio.';
    end if;
end
$$;

select cron.schedule('suiri-push-enviar', '* * * * *', $job$
    select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'suiri_push_url' limit 1),
        headers := jsonb_build_object('x-suiri-worker',
            (select decrypted_secret from vault.decrypted_secrets where name = 'suiri_push_worker' limit 1)),
        body := '{}'::jsonb, timeout_milliseconds := 60000
    )
$job$);

select cron.schedule('suiri-push-lembretes', '0 11 * * *', $job$
    select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'suiri_push_url' limit 1) || '?lembretes=1',
        headers := jsonb_build_object('x-suiri-worker',
            (select decrypted_secret from vault.decrypted_secrets where name = 'suiri_push_worker' limit 1)),
        body := '{}'::jsonb, timeout_milliseconds := 60000
    )
$job$);
