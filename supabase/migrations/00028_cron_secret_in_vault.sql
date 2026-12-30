-- 00028 The secret of the cron calls lives only in the vault (zernflow_cron_secret).
-- The app asks whether what arrived matches, instead of keeping a copy.

create or replace function public.cron_secret_ok(p_secret text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if length(coalesce(p_secret, '')) < 32 then
    return false;
  end if;
  return exists (
    select 1 from vault.decrypted_secrets s
     where s.name = 'zernflow_cron_secret'
       and sha256(convert_to(s.decrypted_secret, 'UTF8')) = sha256(convert_to(p_secret, 'UTF8'))
  );
end;
$$;
revoke all on function public.cron_secret_ok(text) from public, anon, authenticated;
grant execute on function public.cron_secret_ok(text) to service_role;
