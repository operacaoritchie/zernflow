# ZernFlow

The open-source ManyChat alternative. Visual flow builder for Instagram, Facebook, WhatsApp, Telegram, Twitter/X, Bluesky & Reddit.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Website](https://img.shields.io/badge/Website-zernflow.com-indigo)](https://zernflow.com)

**Live at [zernflow.com](https://zernflow.com)**

## What is ZernFlow?

ZernFlow is an open-source alternative to ManyChat. Build visual chatbot flows, manage contacts, send broadcasts, run drip campaigns, and handle live chat conversations across 7 social media platforms.

**Powered by [Zernio](https://zernio.com)** for OAuth, token refresh, rate limiting, and cross-platform messaging.

### Features

- **Visual Flow Builder** - Drag-and-drop chatbot builder with 15+ node types, laid out left to right
- **AI Response Node** - AI-powered replies via OpenAI, Anthropic, or Google (Vercel AI SDK)
- **Live Chat Inbox** - Real-time inbox with human takeover and conversation assignment
- **Contact CRM** - Tags, custom fields, segments, and contact management
- **Broadcasting** - Send targeted messages to contact segments
- **Sequences** - Drip campaigns with timed message series and automatic enrollment
- **Team Management** - Invite members, assign roles, manage permissions
- **Multi-Platform** - Instagram, Facebook, WhatsApp, Telegram, Twitter/X, Bluesky, Reddit
  - WhatsApp needs a WhatsApp Business Account; Meta's signup flow creates one during connect. Meta only accepts free-form messages within 24 hours of the contact's last message, so auto-replies work while broadcasts and delayed sequence steps can be rejected outside that window. The **Send WhatsApp Template** node sends an approved template at any time.
- **Connect Channels** - OAuth connection flow directly from ZernFlow (powered by Zernio)
- **Rich Messaging** - Buttons, quick replies, and carousel cards
- **Comment-to-DM** - Automatically DM users who comment specific keywords
- **Growth Tools** - Conversation starter links for each connected platform
- **A/B Testing** - Split test different message paths
- **Webhooks & HTTP** - Connect to external APIs from your flows
- **MCP Server** - Let Claude and other agents read, build and publish flows, within the permissions you set

## Languages

The interface is available in English, Portuguese (Brazil) and Spanish. Each person picks a language in the sidebar or in **Settings → General**; the choice is saved to their account and follows them to every device. Before anyone picks, ZernFlow uses the browser's language and falls back to English.

Translations live in `lib/i18n/messages/<locale>.json`. To add a language, add its code to `lib/i18n/config.ts`, copy `en.json` to the new file, translate it and register it in `lib/i18n/messages/index.ts`. `npm test` fails if a key or `{placeholder}` is missing in any language.

Server components use `const t = await getT("namespace")`; client components use `const t = useT("namespace")`. Dates and numbers go through `getFormatter()` / `useFormatter()` so they follow the selected language.

## Workspace Icon

Owners and admins pick an emoji or a picture in **Settings → General**. It replaces the default picture next to the workspace name and on the sign-in pages. Nobody is signed in there, so those pages show the icon of the first workspace created. Pictures are shrunk in the browser and stored in `workspaces.settings.icon`; see `lib/workspace-icon.ts`.

## Quick Start

> **Deploying to a new account (GitHub, Supabase, Vercel)?** Follow [`docs/instalar-do-zero.md`](docs/instalar-do-zero.md) (in Portuguese), with a check after each step. AI agents should start at [`AGENTS.md`](AGENTS.md).

### Prerequisites

- Node.js 20.9+
- A [Supabase](https://supabase.com) project (free tier works)
- A [Zernio](https://zernio.com) API key (entered in Settings after setup)
- A [Vercel AI Gateway](https://vercel.com/ai-gateway) key (optional, for AI node, entered in Settings or env)

### Setup

1. **Clone the repo**

```bash
git clone https://github.com/operacaoritchie/zernflow.git
cd zernflow
npm install
```

2. **Set up Supabase**

Create a free project at [supabase.com](https://supabase.com). Then run the SQL migrations in the Supabase SQL editor:

```bash
# Run every numbered file in supabase/migrations/ in order, 00001 upwards.
# Skipping later ones leaves features broken: 00016, for example, is what
# lets a WhatsApp channel be stored at all.
```

For a deployed app, also fill in and run `supabase/setup/pos-instalacao.sql`. It schedules the calls to `/api/cron/*`; without it, delays, sequences and scheduled broadcasts never run.

3. **Configure environment**

```bash
cp .env.example .env
```

Fill in your Supabase credentials:

```
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
CRON_SECRET=your-cron-secret              # For sequence processor + job scheduler
NEXT_PUBLIC_APP_URL=http://localhost:3000 # Public URL; the Zernio webhook is registered with it
# AI_GATEWAY_API_KEY=...                  # Optional, for self-hosted (Vercel handles this automatically)
```

After starting the app, go to **Settings** to enter your Zernio API key and (optionally) AI Gateway key.

4. **Run**

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), sign up, and start building flows.

## Architecture

```
Browser (Flow Builder, Inbox, CRM, Sequences)
        |
   Next.js App Router
        |
   +----+----+----+----+----+
   |    |    |    |    |    |
Webhook Flow CRM  Live  Broadcast Sequence
Recv.  Engine     Chat           Processor
   |    |    |    |    |    |
   +----+----+----+----+----+
        |         |         |
    Supabase   Zernio API AI SDK
  (PG + Auth   (7 platforms) (OpenAI /
  + Realtime)              Anthropic /
                           Google)
```

## Stack

| Layer | Tool |
|-------|------|
| Framework | Next.js 16 (App Router, Turbopack) |
| Database + Auth + Realtime | Supabase |
| Flow Builder | React Flow (@xyflow/react) |
| AI | Vercel AI SDK + [AI Gateway](https://vercel.com/ai-gateway) |
| UI | Tailwind CSS 4 |
| Icons | @icons-pack/react-simple-icons |
| Messaging | [Zernio API](https://zernio.com) |

## Flow Node Types

| Node | Description |
|------|-------------|
| Trigger | Keyword in a DM, comment on a post, comment on a live, postback, quick reply, welcome, default |
| Send Message | A list of contents: text, media, pauses, a question, buttons, quick replies, carousels (see below) |
| AI Response | AI-powered replies with conversation context (OpenAI, Anthropic, Google) |
| Condition | If/else on tags, fields, platform, variables, subscription, last interaction |
| Delay | Wait seconds/minutes/hours/days |
| Add/Remove Tag | Manage contact tags |
| Set Custom Field | Set contact field values with variable interpolation; has an output for invalid values |
| HTTP Request | Call external APIs, store responses |
| Go To Flow | Jump to another flow, optionally coming back when it ends |
| Human Takeover | Pause automation and leave an internal note for the team |
| Enroll in Sequence | Add contact to a drip campaign |
| Subscribe/Unsubscribe | Toggle contact subscription |
| A/B Split | Randomly route contacts for testing |
| Smart Delay | Wait for user response or timeout |
| Comment Reply | Public reply to comments |
| Private Reply | Instagram comment-to-DM |
| Send WhatsApp Template | Send an approved template to a phone number |
| Lead to Zerncrm | Send the contact to Zerncrm as a lead (needs the `ZERNCRM_*` variables) |

### The Send Message node

One node can hold a whole exchange. Its contents are sent in order:

- **Text and media**, with up to 3 buttons.
- **Pause** of 1 to 15 seconds. Use the Delay node for longer waits.
- **Question**, always the last content. It waits for the reply, validates and saves it in a custom field, and can add a tag. An invalid answer is asked again (twice by default).

| Output | Followed when |
|--------|---------------|
| Next step | The contents were sent, or the question was answered |
| If not answered | The time ran out, or every answer was invalid |
| One per button or quick reply | The contact tapped it, even days later (link buttons have no output) |

The model is in `lib/flow-engine/message-block.ts`. Things to know before changing it:

- **Taps** carry `znf:<flowId>:<nodeId>:<option>`. Instagram and Facebook return it as a postback or quick reply payload, WhatsApp as `interactiveId`; `tapPayload()` reads all of them.
- **Empty messages:** Instagram follows a phone number with a second, empty message (`noRenderableContent`). The webhook stores it but never hands it to a flow, which would read it as an invalid answer.
- **24-hour window:** when a comment starts a flow and Meta does not accept a DM, the first message goes as the comment's private reply. Meta allows one per comment.

### Saving and publishing

- **Save** on a published flow changes what people receive right away, but not its triggers.
- **Publish** creates a version, stores it in the history and updates the triggers. The editor and the MCP server share this code, in `lib/flow-publish.ts`.
- **Growth tab rules** are left alone. If the flow was already on air, a rule that was turned off stays off.

## MCP Server

`POST /api/mcp` exposes the workspace to Claude and other MCP clients. Connect by signing in with a ZernFlow account (recommended) or with an access key, both under **Settings → MCP**.

| Permission | Allows |
|------------|--------|
| `read` | Look up flows, contacts, conversations and reports; validate and simulate flows |
| `write` | Create and edit drafts, contacts, tags and fields. Never reaches a contact |
| `act` | Publish flows with `flow_publish`, including changes to a flow already on air |

Signed-in members get the permissions of their role, capped by the workspace setting: only owners and admins can have `write` and `act`. Every call is recorded in `mcp_audit_log`.

`flow_publish` changes the flow in place. It refuses a flow with errors or one edited since it was read, and keeps the previous version in the history. Keep the ids of the nodes where people wait, so ongoing conversations continue.

A client may cache the tool list: after changing permissions, reconnect it if a tool is missing.

## Project Structure

```
zernflow/
├── app/
│   ├── (auth)/             # Login, register pages
│   ├── (dashboard)/        # Flows, inbox, contacts, sequences, settings
│   ├── invite/             # Team invite acceptance page
│   └── api/
│       ├── webhooks/late/   # Webhook receiver
│       ├── cron/jobs/       # Job scheduler
│       ├── cron/sequences/  # Sequence step processor
│       ├── cron/broadcasts/ # Broadcast processor
│       ├── mcp/             # MCP server
│       └── v1/              # CRUD API routes
├── components/
│   ├── flow-builder/        # Canvas, nodes, panels
│   ├── inbox/               # Conversation list, thread, contact panel
│   ├── sequences/           # Sequence editor, enrollment list
│   ├── settings/            # Team management
│   └── ui/                  # Shared UI components
├── lib/
│   ├── supabase/            # Server/client/middleware
│   ├── flow-engine/         # Engine, message block, trigger matcher, platform adapter, AI node
│   ├── flow-publish.ts      # Publishing: version, history and triggers
│   ├── mcp/                 # MCP tools, permissions and audit
│   ├── actions/             # Server actions (team, sequences, workspace)
│   └── types/               # TypeScript types
└── supabase/
    └── migrations/          # SQL schema + RLS policies (00001 upwards)
```

## Contributing

Contributions are welcome! Please open an issue or submit a pull request.

## License

MIT

<p align="center">
  <a href="https://zernio.com">
    <img src="https://zernio.com/brand/powered-by-zernio.svg" alt="Powered by Zernio" width="180">
  </a>
</p>
