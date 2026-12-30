-- Rode UMA vez no SQL Editor, depois de todas as migrations. Pode ser repetido sem estragar nada.
-- Antes, troque os dois valores entre << >>. Nunca salve este arquivo preenchido no repositório.
--   <<CRON_SECRET>>      o mesmo valor da variável CRON_SECRET na Vercel
--   <<ENDERECO_DO_APP>>  https://seu-app.vercel.app, sem barra no fim

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 1. O segredo mora no cofre, não no texto das tarefas (que fica gravado no histórico do cron).
do $$
declare
  v_id uuid;
begin
  select id into v_id from vault.decrypted_secrets where name = 'zernflow_cron_secret';
  if v_id is null then
    perform vault.create_secret('<<CRON_SECRET>>', 'zernflow_cron_secret');
  else
    perform vault.update_secret(v_id, '<<CRON_SECRET>>');
  end if;
end;
$$;

-- 2. Tarefas de cada minuto. Cada uma só chama o servidor quando há trabalho.
select cron.schedule('zernflow-jobs', '* * * * *', $job$
  select net.http_get(
    url := '<<ENDERECO_DO_APP>>/api/cron/jobs',
    headers := jsonb_build_object('Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'zernflow_cron_secret')),
    timeout_milliseconds := 55000)
  where exists (select 1 from public.scheduled_jobs j
                 where j.run_at <= now()
                   and (j.status = 'pending'
                     or (j.status = 'processing' and (j.claimed_at is null or j.claimed_at < now() - interval '5 minutes'))));
$job$);

select cron.schedule('zernflow-sequences', '* * * * *', $job$
  select net.http_get(
    url := '<<ENDERECO_DO_APP>>/api/cron/sequences',
    headers := jsonb_build_object('Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'zernflow_cron_secret')),
    timeout_milliseconds := 55000)
  where exists (select 1 from public.sequence_enrollments e
                 where e.status in ('active', 'paused_window') or e.step_job_id is not null);
$job$);

select cron.schedule('zernflow-broadcasts', '* * * * *', $job$
  select net.http_get(
    url := '<<ENDERECO_DO_APP>>/api/cron/broadcasts',
    headers := jsonb_build_object('Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'zernflow_cron_secret')),
    timeout_milliseconds := 55000)
  where exists (select 1 from public.broadcasts b
                 where b.status = 'scheduled' and b.scheduled_for <= now());
$job$);

-- 3. Limpeza diária: histórico do cron (7 dias) e avisos já tratados (48 horas).
select cron.schedule('limpar-historico-do-cron', '17 6 * * *',
  $job$delete from cron.job_run_details where end_time < now() - interval '7 days'$job$);
select cron.schedule('limpar-avisos-tratados', '27 6 * * *',
  $job$delete from public.webhook_events where received_at < now() - interval '48 hours'$job$);
