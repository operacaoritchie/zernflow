# Instruções para agentes de IA

ZernFlow: construtor de fluxos para Instagram, WhatsApp e outros canais. Next.js 16, Supabase, Vercel e API da Zernio.

## Pediram para instalar ou subir em outra conta?

Siga [`docs/instalar-do-zero.md`](docs/instalar-do-zero.md) na ordem, com a conferência de cada passo. Não pule `supabase/setup/`: sem ele, esperas, sequências e transmissões não saem.

## Antes de mudar o código

- Leia o [`README.md`](README.md). Registre mudanças que a pessoa percebe em [`CHANGELOG.md`](CHANGELOG.md).
- Rode `npx tsc --noEmit && npm test` antes de enviar. O `npm run lint` tem 8 erros antigos (30/12/2026): confira só os arquivos que você mudou, com `npx eslint CAMINHO`.
- **Push em `main` publica em produção.** Trabalhe em outra branch e peça autorização antes de juntar.
- O Next.js 16 difere de versões anteriores: na dúvida, leia `node_modules/next/dist/docs/`.

## Regras que não podem quebrar

- O repositório pode ser público: nada de segredo, id de conta, telefone ou nome de contato em código, teste, documento ou commit.
- `SUPABASE_SERVICE_ROLE_KEY` ignora as regras de acesso. Use só no servidor (`createServiceClient`) e filtre sempre por `workspace_id`.
- Texto de tela vai em `lib/i18n/messages/` nos três idiomas (`pt-BR`, `en`, `es`). Um teste falha se faltar chave.
- Mudança de banco é um arquivo novo numerado em `supabase/migrations/`, repetido no fim de `ALL_MIGRATIONS.sql`. Se mudar o número de tabelas, atualize `supabase/setup/conferir.sql`.
- Servidor (`regions` em `vercel.json`) e banco ficam lado a lado. Se um mudar de região, o outro muda junto.
- Consultas independentes rodam juntas (`Promise.all`): cada ida ao banco tem custo de rede.
