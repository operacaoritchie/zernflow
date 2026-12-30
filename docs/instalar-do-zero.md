# Instalar o ZernFlow do zero, em qualquer conta

Guia para subir **GitHub + Supabase + Vercel + Zernio** em contas novas. Serve para uma pessoa ou para uma IA com acesso ao terminal. Leva o sistema vazio, pronto para usar.

> Conferido em 30/12/2026: as 28 migrations rodaram em ordem num Postgres 16 vazio, com as partes próprias do Supabase simuladas, e `ALL_MIGRATIONS.sql` deu exatamente o mesmo banco (36 tabelas). Os comandos de `supabase/setup/` também passaram, com `pg_cron` e `pg_net` simulados. O caminho completo em contas novas de verdade ainda não foi percorrido.

## Regras para quem instala (pessoa ou IA)

- **Confirme antes de criar algo que custe dinheiro** (plano pago, domínio, número de WhatsApp).
- **Peça à pessoa** para criar as contas, fazer login e digitar senhas. A IA não cria conta nem digita senha.
- **Nunca** grave segredo no repositório, em issue, em commit ou na conversa. Segredo mora na Vercel e no cofre do Supabase.
- Siga a ordem e só passe adiante quando a conferência do passo der certo.
- Instalação nova usa projeto **novo** e vazio. Nunca rode estes comandos em um banco que já está em uso.
- Os dados da instalação antiga (leads, conversas, usuários) **não vêm junto**: este guia sobe o sistema vazio. Para levar dados, veja "Mudar uma instalação existente de conta".

## O que você vai precisar

| Conta | Para quê | Observação |
|---|---|---|
| GitHub | Guardar o código | |
| Supabase | Banco, login e tempo real | O plano grátis funciona para começar, mas não tem cópia de segurança e o servidor é o menor |
| Vercel | Hospedar o app | O plano Hobby não permite uso comercial. Para uma empresa, use o Pro |
| Zernio | Instagram, WhatsApp e outros canais | A chave é digitada dentro do app, não na Vercel |

No computador: Node 22, Git, `openssl` e, se for usar terminal, as CLIs `supabase` e `vercel` (`npx supabase`, `npx vercel`).

## Passo 1. Código

Faça um fork ou crie um repositório na conta nova e envie o código. Confira que ele está íntegro:

```bash
npm ci
npx tsc --noEmit && npm test
```

## Passo 2. Supabase

1. Crie um projeto novo, de preferência em **São Paulo (`sa-east-1`)**. **A região não pode ser trocada depois.**
2. Rode as migrations de um destes jeitos, **nunca os dois**:
   - **Terminal:** `npx supabase login`, `npx supabase link --project-ref REF_DO_PROJETO`, `npx supabase db push`.
   - **Painel:** cole `supabase/migrations/ALL_MIGRATIONS.sql` inteiro no SQL Editor e rode.

**Conferência:** `select count(*) from pg_tables where schemaname = 'public';` devolve 36.

## Passo 3. Vercel

1. Importe o repositório. O framework (Next.js) é detectado sozinho.
2. Cadastre as variáveis em **Production**:

| Variável | De onde vem | Obrigatória |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase, configurações de API | Sim |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase, chave pública (`anon` ou `publishable`) | Sim |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase, chave `service_role` ou `secret`. **Ignora todas as regras de acesso: só na Vercel** | Sim |
| `NEXT_PUBLIC_APP_URL` | Endereço público do app. É com ele que o webhook é registrado na Zernio. Use o domínio de produção: o endereço `...-NOME-DA-CONTA.vercel.app` pode estar atrás da proteção da Vercel | Sim |
| `AI_GATEWAY_API_KEY` | Vercel AI Gateway. Só para o bloco de IA fora da Vercel | Não |
| `MCP_ENABLED` | `false` desliga o servidor MCP | Não |

   As variáveis `ZERNCRM_*` ligavam o bloco "Lead to Zerncrm". O Zerncrm atual não tem mais a rota que recebia esses leads: deixe sem preencher.

3. **Antes do primeiro deploy, confira a região em `vercel.json`.** Ela vem como `pdx1` (Oregon), ao lado do banco da instalação original. Se o seu banco ficar em São Paulo, troque por `gru1`.
- **Região:** o servidor precisa ficar **ao lado do banco**. Cada tela faz várias idas ao banco, e a distância é cobrada em cada uma. Recomendado no Brasil: Supabase em `sa-east-1` e Vercel em `gru1`.
- **Proteção:** em *Deployment Protection*, use *Standard Protection*. A opção *All Deployments* bloqueia o domínio de produção, e o webhook e as tarefas agendadas passam a receber 401.
- **Trocou variável?** Faça um deploy novo a partir do Git. As que começam com `NEXT_PUBLIC_` são gravadas no build.

**Conferência:** `curl -s -o /dev/null -w "%{http_code}" https://ENDERECO_DO_APP/login` devolve 200.

## Passo 4. Login no Supabase

Em **Authentication**:

1. **URL Configuration:** *Site URL* com o endereço do app e, em *Redirect URLs*, `https://ENDERECO_DO_APP/auth/callback`.
2. **E-mails (opcional):** cole os modelos de `supabase/email-templates/`. O envio padrão do Supabase é limitado; para uso real, configure um SMTP.
3. O botão do GitHub na tela de login só funciona se o provedor GitHub for ligado aqui.

## Passo 5. Primeira conta

A pessoa dona se cadastra em `/register` e confirma o e-mail. Cada conta nova ganha um workspace próprio, do qual é dona. **Depois, desligue o cadastro aberto** em Authentication. Quem recebe convite também precisa ter conta: religue o cadastro só enquanto a pessoa se cadastra, ou crie o usuário pelo painel do Supabase.

## Passo 6. Pós-instalação do banco

Abra `supabase/setup/pos-instalacao.sql`, troque o endereço entre `<< >>` e rode no SQL Editor. Ele cria o segredo das tarefas dentro do banco: não há nada para copiar para a Vercel. **Sem este passo, esperas, sequências e transmissões não saem**, porque quem chama `/api/cron/*` são as tarefas do banco.

**Conferência:** rode `supabase/setup/conferir.sql`. Todas as linhas com `ok = true`. Para testar a chamada de ponta a ponta, rode no SQL Editor:

```sql
select net.http_get('https://ENDERECO_DO_APP/api/cron/broadcasts', headers := jsonb_build_object('Authorization',
  'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'zernflow_cron_secret')));
-- alguns segundos depois: status 200 e {"processed":0}
select status_code, left(content, 80) from net._http_response order by created desc limit 1;
```

## Passo 7. Zernio

1. Na Zernio, conecte as contas e gere uma chave de API.
2. No app, em **Settings**, cole a chave. Em **Channels**, sincronize.
3. A sincronização registra o webhook sozinha, em `NEXT_PUBLIC_APP_URL/api/webhooks/late`, com os eventos de mensagem, comentário e entrega. Não crie outro à mão.

**Conferência:** mande uma mensagem de um perfil seu. A conversa precisa aparecer no Inbox.

## Passo 8. Opcional: assistente de IA (MCP)

No Supabase, em **Authentication**, ligue o *OAuth Server*, com *Authorization Path* `/oauth/consent` e registro dinâmico de clientes. As permissões ficam em **Settings → MCP**.

## Quando algo falha

| Sintoma | Causa provável |
|---|---|
| `/api/cron/*` responde 401 em JSON | Falta o segredo `zernflow_cron_secret` no cofre ou a migration 00028 |
| `/api/cron/*` responde 401 em HTML | A proteção da Vercel está bloqueando (passo 3) |
| Mensagem não chega | `NEXT_PUBLIC_APP_URL` errado no momento da sincronização. Corrija, publique de novo e sincronize |
| Espera ou sequência não anda | `select status, return_message from cron.job_run_details order by start_time desc limit 5;` |
| Tudo funciona, mas é lento | Servidor longe do banco (passo 3) |

## Mudar uma instalação existente de conta

- **Supabase para outra organização, na mesma região:** use *Transfer project* nas configurações do projeto. Dados, usuários e chaves continuam iguais. A pessoa precisa ser dona da organização de origem e membro da de destino.
- **Supabase para outra região:** a região não muda depois de criada. É preciso criar outro projeto e copiar os dados, seguindo o guia "Migrating within Supabase" da documentação oficial. Segredos do cofre e tarefas agendadas devem ser refeitos com `supabase/setup/pos-instalacao.sql`.
- **Vercel:** crie o projeto na conta nova por este guia e só mova o domínio depois de tudo conferido.
- **Zernio:** com o sistema antigo e o novo ligados na mesma conta, os dois recebem as mensagens e os robôs dos dois podem responder. Desligue o webhook antigo antes de ligar o novo.
