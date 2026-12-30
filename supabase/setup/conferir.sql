-- Só leitura. Toda linha precisa sair com ok = true.
select 'tabelas públicas: 36' as conferencia,
       (select count(*) from pg_tables where schemaname = 'public') = 36 as ok
union all select 'RLS ligado em todas',
       not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity)
union all select 'segredo das tarefas no cofre',
       exists (select 1 from vault.decrypted_secrets where name = 'zernflow_cron_secret' and decrypted_secret not like '%<<%')
union all select 'três tarefas de cada minuto',
       (select count(*) from cron.job where jobname in ('zernflow-jobs', 'zernflow-sequences', 'zernflow-broadcasts')
          and active and command not like '%<<%') = 3
union all select 'duas limpezas diárias',
       (select count(*) from cron.job where jobname in ('limpar-historico-do-cron', 'limpar-avisos-tratados') and active) = 2
union all select 'existe um workspace com dono',
       exists (select 1 from public.workspace_members where role = 'owner');
