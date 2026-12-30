-- =============================================
-- ZERNFLOW - COMBINED MIGRATIONS
-- Generated from supabase/migrations/*.sql, in order.
-- Paste this entire file into Supabase SQL Editor
-- https://supabase.com/dashboard/project/_/sql/new
-- =============================================

-- ============================================================
-- MIGRATION 1: INITIAL SCHEMA
-- ============================================================
-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- ============================================================
-- WORKSPACES
-- ============================================================
create table workspaces (
  id uuid primary key default uuid_generate_v4(),
  name text not null,
  slug text not null unique,
  late_api_key_encrypted text,
  global_keywords jsonb default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table workspace_members (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index idx_workspace_members_user on workspace_members(user_id);

-- ============================================================
-- CHANNELS
-- ============================================================
create table channels (
  id uuid primary key default uuid_generate_v4(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  platform text not null check (platform in ('facebook', 'instagram', 'twitter', 'telegram', 'bluesky', 'reddit')),
  late_account_id text not null,
  username text,
  display_name text,
  profile_picture text,
  webhook_id text,
  webhook_secret text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, late_account_id)
);

create index idx_channels_workspace on channels(workspace_id);

-- ============================================================
-- CONTACTS (CRM)
-- ============================================================
create table contacts (
  id uuid primary key default uuid_generate_v4(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  display_name text,
  email text,
  avatar_url text,
  is_subscribed boolean not null default true,
  last_interaction_at timestamptz,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_contacts_workspace on contacts(workspace_id);
create index idx_contacts_last_interaction on contacts(workspace_id, last_interaction_at desc);

create table contact_channels (
  id uuid primary key default uuid_generate_v4(),
  contact_id uuid not null references contacts(id) on delete cascade,
  channel_id uuid not null references channels(id) on delete cascade,
  platform_sender_id text not null,
  platform_username text,
  created_at timestamptz not null default now(),
  unique (channel_id, platform_sender_id)
);

create index idx_contact_channels_contact on contact_channels(contact_id);

create table tags (
  id uuid primary key default uuid_generate_v4(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  color text default '#6366f1',
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create table contact_tags (
  contact_id uuid not null references contacts(id) on delete cascade,
  tag_id uuid not null references tags(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (contact_id, tag_id)
);

create table custom_field_definitions (
  id uuid primary key default uuid_generate_v4(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  slug text not null,
  type text not null default 'text' check (type in ('text', 'number', 'boolean', 'date', 'url', 'email')),
  created_at timestamptz not null default now(),
  unique (workspace_id, slug)
);

create table contact_custom_fields (
  contact_id uuid not null references contacts(id) on delete cascade,
  field_id uuid not null references custom_field_definitions(id) on delete cascade,
  value text not null,
  updated_at timestamptz not null default now(),
  primary key (contact_id, field_id)
);

-- ============================================================
-- FLOWS
-- ============================================================
create table flows (
  id uuid primary key default uuid_generate_v4(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  description text,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  nodes jsonb not null default '[]'::jsonb,
  edges jsonb not null default '[]'::jsonb,
  viewport jsonb,
  version integer not null default 1,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_flows_workspace on flows(workspace_id);
create index idx_flows_status on flows(workspace_id, status);

create table triggers (
  id uuid primary key default uuid_generate_v4(),
  flow_id uuid not null references flows(id) on delete cascade,
  channel_id uuid references channels(id) on delete set null,
  type text not null check (type in ('keyword', 'postback', 'quick_reply', 'welcome', 'default', 'comment_keyword')),
  config jsonb not null default '{}'::jsonb,
  priority integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index idx_triggers_channel_type on triggers(channel_id, type, is_active);
create index idx_triggers_flow on triggers(flow_id);

create table flow_sessions (
  id uuid primary key default uuid_generate_v4(),
  contact_id uuid not null references contacts(id) on delete cascade,
  flow_id uuid not null references flows(id) on delete cascade,
  channel_id uuid not null references channels(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'completed', 'expired', 'cancelled')),
  current_node_id text,
  variables jsonb not null default '{}'::jsonb,
  flow_stack jsonb not null default '[]'::jsonb,
  waiting_until timestamptz,
  waiting_for_input boolean not null default false,
  human_takeover_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_flow_sessions_contact_active on flow_sessions(contact_id, channel_id) where status = 'active';

-- ============================================================
-- CONVERSATIONS & MESSAGES
-- ============================================================
create table conversations (
  id uuid primary key default uuid_generate_v4(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  channel_id uuid not null references channels(id) on delete cascade,
  contact_id uuid not null references contacts(id) on delete cascade,
  late_conversation_id text,
  platform text not null,
  status text not null default 'open' check (status in ('open', 'closed', 'snoozed')),
  assigned_to uuid references auth.users(id) on delete set null,
  last_message_at timestamptz,
  last_message_preview text,
  unread_count integer not null default 0,
  is_automation_paused boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (channel_id, contact_id)
);

create index idx_conversations_workspace on conversations(workspace_id, last_message_at desc);
create index idx_conversations_status on conversations(workspace_id, status);

create table messages (
  id uuid primary key default uuid_generate_v4(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  direction text not null check (direction in ('inbound', 'outbound')),
  text text,
  attachments jsonb,
  quick_reply_payload text,
  postback_payload text,
  callback_data text,
  platform_message_id text,
  sent_by_flow_id uuid references flows(id) on delete set null,
  sent_by_node_id text,
  sent_by_user_id uuid references auth.users(id) on delete set null,
  status text not null default 'sent' check (status in ('pending', 'sent', 'delivered', 'failed')),
  created_at timestamptz not null default now()
);

create index idx_messages_conversation on messages(conversation_id, created_at);

-- ============================================================
-- BROADCASTS
-- ============================================================
create table broadcasts (
  id uuid primary key default uuid_generate_v4(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'sending', 'completed', 'cancelled')),
  message_content jsonb not null default '{}'::jsonb,
  segment_filter jsonb,
  scheduled_for timestamptz,
  total_recipients integer not null default 0,
  sent integer not null default 0,
  delivered integer not null default 0,
  failed integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_broadcasts_workspace on broadcasts(workspace_id);

create table broadcast_recipients (
  id uuid primary key default uuid_generate_v4(),
  broadcast_id uuid not null references broadcasts(id) on delete cascade,
  contact_id uuid not null references contacts(id) on delete cascade,
  channel_id uuid not null references channels(id) on delete cascade,
  status text not null default 'pending',
  sent_at timestamptz,
  error_message text
);

create index idx_broadcast_recipients_broadcast on broadcast_recipients(broadcast_id, status);

-- ============================================================
-- JOBS & ANALYTICS
-- ============================================================
create table scheduled_jobs (
  id uuid primary key default uuid_generate_v4(),
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  run_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'failed')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now()
);

create index idx_scheduled_jobs_pending on scheduled_jobs(run_at) where status = 'pending';

create table analytics_events (
  id uuid primary key default uuid_generate_v4(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  flow_id uuid references flows(id) on delete set null,
  contact_id uuid references contacts(id) on delete set null,
  event_type text not null,
  metadata jsonb,
  created_at timestamptz not null default now()
);

create index idx_analytics_workspace on analytics_events(workspace_id, created_at desc);
create index idx_analytics_flow on analytics_events(flow_id, created_at desc);

-- ============================================================
-- ENABLE REALTIME
-- ============================================================
alter publication supabase_realtime add table conversations;
alter publication supabase_realtime add table messages;

-- ============================================================
-- UPDATED_AT TRIGGER
-- ============================================================
create or replace function update_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger set_updated_at before update on workspaces for each row execute function update_updated_at();
create trigger set_updated_at before update on channels for each row execute function update_updated_at();
create trigger set_updated_at before update on contacts for each row execute function update_updated_at();
create trigger set_updated_at before update on flows for each row execute function update_updated_at();
create trigger set_updated_at before update on flow_sessions for each row execute function update_updated_at();
create trigger set_updated_at before update on conversations for each row execute function update_updated_at();
create trigger set_updated_at before update on broadcasts for each row execute function update_updated_at();

-- ============================================================
-- AUTO-CREATE WORKSPACE ON SIGNUP
-- ============================================================
create or replace function handle_new_user()
returns trigger as $$
declare
  ws_id uuid;
  user_name text;
  workspace_slug text;
begin
  user_name := coalesce(
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'name',
    split_part(new.email, '@', 1)
  );
  workspace_slug := lower(regexp_replace(user_name, '[^a-zA-Z0-9]', '-', 'g')) || '-' || substr(new.id::text, 1, 8);

  insert into public.workspaces (name, slug)
  values (user_name || '''s Workspace', workspace_slug)
  returning id into ws_id;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (ws_id, new.id, 'owner');

  return new;
exception when others then
  raise log 'handle_new_user error: % %', sqlerrm, sqlstate;
  return new;
end;
$$ language plpgsql security definer set search_path = public;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- ============================================================
-- MIGRATION 2: RLS POLICIES
-- ============================================================
-- ============================================================
-- ROW LEVEL SECURITY POLICIES
-- ============================================================
-- All tables are filtered by workspace_id.
-- Users can only access rows in workspaces they belong to.
-- Service role key bypasses RLS (used in webhook handler).
-- ============================================================

-- Helper function: check if user belongs to workspace
create or replace function is_workspace_member(ws_id uuid)
returns boolean as $$
  select exists (
    select 1 from workspace_members
    where workspace_id = ws_id and user_id = auth.uid()
  );
$$ language sql security definer stable;

-- ============================================================
-- WORKSPACES
-- ============================================================
alter table workspaces enable row level security;

create policy "Users can view their workspaces"
  on workspaces for select
  using (is_workspace_member(id));

create policy "Users can update their workspaces"
  on workspaces for update
  using (is_workspace_member(id));

-- ============================================================
-- WORKSPACE MEMBERS
-- ============================================================
alter table workspace_members enable row level security;

-- SELECT uses direct user_id check to avoid infinite recursion
-- (is_workspace_member queries workspace_members, which would trigger RLS again)
create policy "Members can view their workspace memberships"
  on workspace_members for select
  using (user_id = auth.uid());

create policy "Owners can insert members"
  on workspace_members for insert
  with check (
    exists (
      select 1 from workspace_members wm
      where wm.workspace_id = workspace_members.workspace_id
        and wm.user_id = auth.uid()
        and wm.role = 'owner'
    )
  );

create policy "Owners can update members"
  on workspace_members for update
  using (
    exists (
      select 1 from workspace_members wm
      where wm.workspace_id = workspace_members.workspace_id
        and wm.user_id = auth.uid()
        and wm.role = 'owner'
    )
  );

create policy "Owners can delete members"
  on workspace_members for delete
  using (
    exists (
      select 1 from workspace_members wm
      where wm.workspace_id = workspace_members.workspace_id
        and wm.user_id = auth.uid()
        and wm.role = 'owner'
    )
  );

-- ============================================================
-- CHANNELS
-- ============================================================
alter table channels enable row level security;

create policy "Users can view channels in their workspaces"
  on channels for select
  using (is_workspace_member(workspace_id));

create policy "Users can manage channels in their workspaces"
  on channels for all
  using (is_workspace_member(workspace_id));

-- ============================================================
-- CONTACTS
-- ============================================================
alter table contacts enable row level security;

create policy "Users can view contacts in their workspaces"
  on contacts for select
  using (is_workspace_member(workspace_id));

create policy "Users can manage contacts in their workspaces"
  on contacts for all
  using (is_workspace_member(workspace_id));

-- ============================================================
-- CONTACT CHANNELS
-- ============================================================
alter table contact_channels enable row level security;

create policy "Users can view contact channels via contact"
  on contact_channels for select
  using (
    exists (
      select 1 from contacts c
      where c.id = contact_channels.contact_id
        and is_workspace_member(c.workspace_id)
    )
  );

create policy "Users can manage contact channels"
  on contact_channels for all
  using (
    exists (
      select 1 from contacts c
      where c.id = contact_channels.contact_id
        and is_workspace_member(c.workspace_id)
    )
  );

-- ============================================================
-- TAGS
-- ============================================================
alter table tags enable row level security;

create policy "Users can view tags in their workspaces"
  on tags for select
  using (is_workspace_member(workspace_id));

create policy "Users can manage tags in their workspaces"
  on tags for all
  using (is_workspace_member(workspace_id));

-- ============================================================
-- CONTACT TAGS
-- ============================================================
alter table contact_tags enable row level security;

create policy "Users can view contact tags"
  on contact_tags for select
  using (
    exists (
      select 1 from contacts c
      where c.id = contact_tags.contact_id
        and is_workspace_member(c.workspace_id)
    )
  );

create policy "Users can manage contact tags"
  on contact_tags for all
  using (
    exists (
      select 1 from contacts c
      where c.id = contact_tags.contact_id
        and is_workspace_member(c.workspace_id)
    )
  );

-- ============================================================
-- CUSTOM FIELD DEFINITIONS
-- ============================================================
alter table custom_field_definitions enable row level security;

create policy "Users can view custom fields in their workspaces"
  on custom_field_definitions for select
  using (is_workspace_member(workspace_id));

create policy "Users can manage custom fields in their workspaces"
  on custom_field_definitions for all
  using (is_workspace_member(workspace_id));

-- ============================================================
-- CONTACT CUSTOM FIELDS
-- ============================================================
alter table contact_custom_fields enable row level security;

create policy "Users can view contact custom fields"
  on contact_custom_fields for select
  using (
    exists (
      select 1 from contacts c
      join contact_custom_fields ccf on ccf.contact_id = c.id
      where c.id = contact_custom_fields.contact_id
        and is_workspace_member(c.workspace_id)
    )
  );

create policy "Users can manage contact custom fields"
  on contact_custom_fields for all
  using (
    exists (
      select 1 from contacts c
      where c.id = contact_custom_fields.contact_id
        and is_workspace_member(c.workspace_id)
    )
  );

-- ============================================================
-- FLOWS
-- ============================================================
alter table flows enable row level security;

create policy "Users can view flows in their workspaces"
  on flows for select
  using (is_workspace_member(workspace_id));

create policy "Users can manage flows in their workspaces"
  on flows for all
  using (is_workspace_member(workspace_id));

-- ============================================================
-- TRIGGERS
-- ============================================================
alter table triggers enable row level security;

create policy "Users can view triggers via flow"
  on triggers for select
  using (
    exists (
      select 1 from flows f
      where f.id = triggers.flow_id
        and is_workspace_member(f.workspace_id)
    )
  );

create policy "Users can manage triggers via flow"
  on triggers for all
  using (
    exists (
      select 1 from flows f
      where f.id = triggers.flow_id
        and is_workspace_member(f.workspace_id)
    )
  );

-- ============================================================
-- FLOW SESSIONS
-- ============================================================
alter table flow_sessions enable row level security;

create policy "Users can view flow sessions via flow"
  on flow_sessions for select
  using (
    exists (
      select 1 from flows f
      where f.id = flow_sessions.flow_id
        and is_workspace_member(f.workspace_id)
    )
  );

-- ============================================================
-- CONVERSATIONS
-- ============================================================
alter table conversations enable row level security;

create policy "Users can view conversations in their workspaces"
  on conversations for select
  using (is_workspace_member(workspace_id));

create policy "Users can manage conversations in their workspaces"
  on conversations for all
  using (is_workspace_member(workspace_id));

-- ============================================================
-- MESSAGES
-- ============================================================
alter table messages enable row level security;

create policy "Users can view messages via conversation"
  on messages for select
  using (
    exists (
      select 1 from conversations conv
      where conv.id = messages.conversation_id
        and is_workspace_member(conv.workspace_id)
    )
  );

create policy "Users can insert messages via conversation"
  on messages for insert
  with check (
    exists (
      select 1 from conversations conv
      where conv.id = messages.conversation_id
        and is_workspace_member(conv.workspace_id)
    )
  );

-- ============================================================
-- BROADCASTS
-- ============================================================
alter table broadcasts enable row level security;

create policy "Users can view broadcasts in their workspaces"
  on broadcasts for select
  using (is_workspace_member(workspace_id));

create policy "Users can manage broadcasts in their workspaces"
  on broadcasts for all
  using (is_workspace_member(workspace_id));

-- ============================================================
-- BROADCAST RECIPIENTS
-- ============================================================
alter table broadcast_recipients enable row level security;

create policy "Users can view broadcast recipients"
  on broadcast_recipients for select
  using (
    exists (
      select 1 from broadcasts b
      where b.id = broadcast_recipients.broadcast_id
        and is_workspace_member(b.workspace_id)
    )
  );

-- ============================================================
-- SCHEDULED JOBS (service role only, no user RLS needed)
-- ============================================================
alter table scheduled_jobs enable row level security;

-- ============================================================
-- ANALYTICS EVENTS
-- ============================================================
alter table analytics_events enable row level security;

create policy "Users can view analytics in their workspaces"
  on analytics_events for select
  using (is_workspace_member(workspace_id));

create policy "Users can insert analytics in their workspaces"
  on analytics_events for insert
  with check (is_workspace_member(workspace_id));

-- ============================================================
-- MIGRATION 3: RPC FUNCTIONS
-- ============================================================
-- ============================================================
-- RPC FUNCTIONS
-- ============================================================

-- Increment unread count and update conversation preview
create or replace function increment_unread(conv_id uuid, preview text)
returns void as $$
begin
  update conversations
  set unread_count = unread_count + 1,
      last_message_at = now(),
      last_message_preview = preview,
      status = 'open'
  where id = conv_id;
end;
$$ language plpgsql security definer;

-- Increment broadcast sent counter
create or replace function increment_broadcast_sent(b_id uuid)
returns void as $$
begin
  update broadcasts
  set sent = sent + 1,
      delivered = delivered + 1
  where id = b_id;
end;
$$ language plpgsql security definer;

-- Increment broadcast failed counter
create or replace function increment_broadcast_failed(b_id uuid)
returns void as $$
begin
  update broadcasts
  set failed = failed + 1
  where id = b_id;
end;
$$ language plpgsql security definer;

-- ============================================================
-- MIGRATION 4: COMMENT AUTOMATION
-- ============================================================
-- ============================================================
-- COMMENT AUTOMATION
-- ============================================================

-- Add comment polling cursor to channels
alter table channels
  add column if not exists last_comment_cursor text,
  add column if not exists comment_rules jsonb default '[]'::jsonb;

-- Comment processing log
create table if not exists comment_logs (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references channels(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  post_id text, -- Late post ID the comment belongs to
  platform_comment_id text not null,
  author_id text,
  author_name text,
  author_username text,
  comment_text text not null,
  matched_trigger_id uuid references triggers(id) on delete set null,
  dm_sent boolean not null default false,
  reply_sent boolean not null default false,
  error text,
  created_at timestamptz not null default now()
);

-- Indexes for efficient lookups
create index if not exists idx_comment_logs_channel_id on comment_logs(channel_id);
create index if not exists idx_comment_logs_workspace_id on comment_logs(workspace_id);
create index if not exists idx_comment_logs_platform_comment_id on comment_logs(platform_comment_id);
create index if not exists idx_comment_logs_created_at on comment_logs(created_at desc);

-- Unique constraint to avoid processing the same comment twice
create unique index if not exists idx_comment_logs_unique_comment
  on comment_logs(channel_id, platform_comment_id);

-- RLS policies for comment_logs
alter table comment_logs enable row level security;

create policy "Users can view comment logs in their workspace"
  on comment_logs for select
  using (
    workspace_id in (
      select workspace_id from workspace_members where user_id = auth.uid()
    )
  );

-- ============================================================
-- MIGRATION 5: SEQUENCES
-- ============================================================
-- Sequences: drip campaigns
CREATE TABLE IF NOT EXISTS sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  steps JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE sequences ENABLE ROW LEVEL SECURITY;

CREATE POLICY "sequences_workspace" ON sequences
  FOR ALL USING (
    workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid())
  );

CREATE TABLE IF NOT EXISTS sequence_enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sequence_id UUID NOT NULL REFERENCES sequences(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES channels(id),
  current_step_index INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  enrolled_at TIMESTAMPTZ DEFAULT now(),
  next_step_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  UNIQUE(sequence_id, contact_id)
);

ALTER TABLE sequence_enrollments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "enrollments_via_sequence" ON sequence_enrollments
  FOR ALL USING (
    sequence_id IN (
      SELECT id FROM sequences WHERE workspace_id IN (
        SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid()
      )
    )
  );

-- ============================================================
-- MIGRATION 6: WORKSPACE INVITES
-- ============================================================
-- ============================================================
-- WORKSPACE INVITES
-- ============================================================

CREATE TABLE IF NOT EXISTS workspace_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  invited_by UUID NOT NULL REFERENCES auth.users(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked')),
  created_at TIMESTAMPTZ DEFAULT now(),
  expires_at TIMESTAMPTZ DEFAULT now() + interval '7 days'
);

CREATE INDEX IF NOT EXISTS idx_workspace_invites_workspace ON workspace_invites(workspace_id);
CREATE INDEX IF NOT EXISTS idx_workspace_invites_email ON workspace_invites(email);

ALTER TABLE workspace_invites ENABLE ROW LEVEL SECURITY;

-- Members of the workspace can view invites
CREATE POLICY "workspace_invites_select" ON workspace_invites
  FOR SELECT USING (
    workspace_id IN (
      SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid()
    )
  );

-- Only workspace owners can create invites
CREATE POLICY "workspace_invites_insert" ON workspace_invites
  FOR INSERT WITH CHECK (
    workspace_id IN (
      SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND role = 'owner'
    )
  );

-- Only workspace owners can delete invites
CREATE POLICY "workspace_invites_delete" ON workspace_invites
  FOR DELETE USING (
    workspace_id IN (
      SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND role = 'owner'
    )
  );

-- Only workspace owners can update invite status
CREATE POLICY "workspace_invites_update" ON workspace_invites
  FOR UPDATE USING (
    workspace_id IN (
      SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND role = 'owner'
    )
    OR
    -- Allow the invited user to accept their own invite
    email = (SELECT email FROM auth.users WHERE id = auth.uid())
  );

-- ============================================================
-- MIGRATION 7: OPENAI API KEY
-- ============================================================
-- Add OpenAI API key column to workspaces
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS openai_api_key TEXT;

-- ============================================================
-- MIGRATION 8: AI PROVIDER
-- ============================================================
-- Rename openai_api_key to ai_api_key and add ai_provider column
ALTER TABLE workspaces RENAME COLUMN openai_api_key TO ai_api_key;
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS ai_provider TEXT NOT NULL DEFAULT 'openai';

-- ============================================================
-- MIGRATION 9: FIX BROADCAST RLS
-- ============================================================
-- Fix broadcast_recipients: add INSERT/UPDATE/DELETE policies
CREATE POLICY "Users can insert broadcast recipients" ON broadcast_recipients
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM broadcasts b
      WHERE b.id = broadcast_recipients.broadcast_id
        AND is_workspace_member(b.workspace_id)
    )
  );

CREATE POLICY "Users can update broadcast recipients" ON broadcast_recipients
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM broadcasts b
      WHERE b.id = broadcast_recipients.broadcast_id
        AND is_workspace_member(b.workspace_id)
    )
  );

-- Fix scheduled_jobs: add full CRUD policies for workspace members
-- Jobs are workspace-agnostic (system-level), so allow authenticated users
CREATE POLICY "Authenticated users can insert jobs" ON scheduled_jobs
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated users can read jobs" ON scheduled_jobs
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated users can update jobs" ON scheduled_jobs
  FOR UPDATE USING (auth.uid() IS NOT NULL);

-- ============================================================
-- MIGRATION 10: FLOW VERSIONS
-- ============================================================
-- Flow version history: stores a snapshot of nodes/edges on each publish
create table flow_versions (
  id uuid primary key default uuid_generate_v4(),
  flow_id uuid not null references flows(id) on delete cascade,
  version integer not null,
  nodes jsonb not null,
  edges jsonb not null,
  viewport jsonb,
  name text not null,
  published_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (flow_id, version)
);

create index idx_flow_versions_flow on flow_versions(flow_id, version desc);

-- RLS
alter table flow_versions enable row level security;

create policy "flow_versions_select" on flow_versions for select
  using (exists (
    select 1 from flows f
    join workspace_members wm on wm.workspace_id = f.workspace_id
    where f.id = flow_versions.flow_id
      and wm.user_id = auth.uid()
  ));

create policy "flow_versions_insert" on flow_versions for insert
  with check (exists (
    select 1 from flows f
    join workspace_members wm on wm.workspace_id = f.workspace_id
    where f.id = flow_versions.flow_id
      and wm.user_id = auth.uid()
  ));

-- ============================================================
-- MIGRATION 11: WORKSPACE WEBHOOK SECRET
-- ============================================================
-- Add workspace-level webhook secret for Zernio HMAC signature verification.
-- Zernio exposes a single webhook per profile/API key, so the secret lives at the
-- workspace level (not per-channel). Used by /api/webhooks/late to verify signatures.
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS webhook_secret TEXT;

-- ============================================================
-- MIGRATION 12: WEBHOOK EVENTS
-- ============================================================
-- Idempotency ledger for inbound Zernio webhook deliveries. Zernio retries a
-- delivery with the same event id whenever our 200 doesn't arrive within its 5s
-- timeout; /api/webhooks/late claims the id here before processing so retries
-- and redeliveries never re-run a flow (which was double-sending DMs).
CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Rows are only needed for the retry window (hours); allow cheap pruning.
CREATE INDEX IF NOT EXISTS webhook_events_received_at_idx ON webhook_events (received_at);

ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- MIGRATION 13: SEQUENCE ENROLLMENTS CHANNEL CASCADE
-- ============================================================
-- sequence_enrollments.channel_id was declared without an ON DELETE action
-- (00005_sequences.sql), so deleting a channel with enrollments failed with a
-- 23503 FK violation. Every other channel FK cascades (or sets null); align
-- this one so channel deletion works.
ALTER TABLE sequence_enrollments
  DROP CONSTRAINT sequence_enrollments_channel_id_fkey,
  ADD CONSTRAINT sequence_enrollments_channel_id_fkey
    FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE;

-- ============================================================
-- MIGRATION 14: SCHEDULED JOBS CLAIMED AT
-- ============================================================
-- The cron claims a job by flipping status to 'processing'. If that UPDATE
-- commits but the response is lost, the job is stranded: the fetch only read
-- 'pending' rows. claimed_at lets the cron reclaim 'processing' jobs whose
-- claim is older than a few minutes.
ALTER TABLE scheduled_jobs ADD COLUMN claimed_at timestamptz;

CREATE INDEX idx_scheduled_jobs_processing ON scheduled_jobs(claimed_at)
  WHERE status = 'processing';

-- ============================================================
-- MIGRATION 15: BACKFILL CLAIMED AT
-- ============================================================
-- 00014 added claimed_at but did not backfill rows already stuck in
-- 'processing', and old-code invocations claim without stamping it. Stamp
-- existing NULL claims so the cron's staleness clock (claimed_at older than
-- 5 minutes) applies to them; genuinely stranded rows become reclaimable
-- shortly after this runs, while a claim still live at migration time gets
-- the full window to finish before being reclaimed.
UPDATE scheduled_jobs
SET claimed_at = now()
WHERE status = 'processing' AND claimed_at IS NULL;

-- ============================================================
-- MIGRATION 16: WHATSAPP CHANNEL PLATFORM
-- ============================================================
-- WhatsApp was advertised on the site, offered in the channel picker and
-- already handled by the flow engine, but 00001's platform check constraint
-- never listed it, so the channel row could not be stored (issue #16).
ALTER TABLE channels DROP CONSTRAINT IF EXISTS channels_platform_check;

ALTER TABLE channels ADD CONSTRAINT channels_platform_check
  CHECK (platform IN ('facebook', 'instagram', 'twitter', 'telegram', 'bluesky', 'reddit', 'whatsapp'));

-- ============================================================
-- MIGRATION 17: SCHEDULED JOBS SERVICE ROLE ONLY
-- ============================================================
-- scheduled_jobs is service-role only (00002). 00009 added user policies so
-- the broadcast send route could insert with its session client; that route
-- now uses the service client, so the policies go.
DROP POLICY IF EXISTS "Authenticated users can insert jobs" ON scheduled_jobs;
DROP POLICY IF EXISTS "Authenticated users can read jobs" ON scheduled_jobs;
DROP POLICY IF EXISTS "Authenticated users can update jobs" ON scheduled_jobs;

-- 00018_live_comment_trigger.sql
-- Live comment trigger: comments made during an Instagram Live arrive on the
-- same comment.received webhook with comment.isLive = true, and run flows whose
-- trigger is `live_comment` (never `comment_keyword`).
ALTER TABLE public.triggers DROP CONSTRAINT IF EXISTS triggers_type_check;
ALTER TABLE public.triggers
  ADD CONSTRAINT triggers_type_check
  CHECK (type IN ('keyword', 'postback', 'quick_reply', 'welcome', 'default', 'comment_keyword', 'live_comment'));

-- 00019_quick_wins.sql
-- ============================================================================
-- 00019 Quick Wins: features for ManyChat parity
-- (originally 00011_quick_wins on feat/manychat-parity-quick-wins; renumbered
-- to run after 00018. Safe to re-run.)
-- 1. Ref Links + QR Codes (growth tools)
-- 2. Saved Replies (canned responses for inbox)
-- 3. Bot Fields (workspace-level global variables)
-- 4. Workspace settings (auto-assignment mode)
-- ============================================================================

-- ── 1. Ref Links (QR Code + Ref URL growth tool) ────────────────────────────

CREATE TABLE IF NOT EXISTS ref_links (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  flow_id UUID NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  channel_id UUID REFERENCES channels(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  clicks INT NOT NULL DEFAULT 0,
  conversions INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Slug must be unique globally (used in public URL)
CREATE UNIQUE INDEX IF NOT EXISTS idx_ref_links_slug ON ref_links(slug);
CREATE INDEX IF NOT EXISTS idx_ref_links_workspace ON ref_links(workspace_id);

ALTER TABLE ref_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view ref_links in their workspaces" ON ref_links;
CREATE POLICY "Users can view ref_links in their workspaces"
  ON ref_links FOR SELECT
  USING (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Users can manage ref_links in their workspaces" ON ref_links;
CREATE POLICY "Users can manage ref_links in their workspaces"
  ON ref_links FOR ALL
  USING (is_workspace_member(workspace_id));

DROP TRIGGER IF EXISTS set_ref_links_updated_at ON ref_links;
CREATE TRIGGER set_ref_links_updated_at BEFORE UPDATE ON ref_links
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── 2. Saved Replies (canned responses) ─────────────────────────────────────

CREATE TABLE IF NOT EXISTS saved_replies (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  shortcut TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saved_replies_workspace ON saved_replies(workspace_id);

ALTER TABLE saved_replies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view saved_replies in their workspaces" ON saved_replies;
CREATE POLICY "Users can view saved_replies in their workspaces"
  ON saved_replies FOR SELECT
  USING (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Users can manage saved_replies in their workspaces" ON saved_replies;
CREATE POLICY "Users can manage saved_replies in their workspaces"
  ON saved_replies FOR ALL
  USING (is_workspace_member(workspace_id));

DROP TRIGGER IF EXISTS set_saved_replies_updated_at ON saved_replies;
CREATE TRIGGER set_saved_replies_updated_at BEFORE UPDATE ON saved_replies
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── 3. Bot Fields (workspace-level global variables) ────────────────────────

CREATE TABLE IF NOT EXISTS bot_fields (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  value TEXT NOT NULL DEFAULT '',
  description TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_bot_fields_workspace_slug ON bot_fields(workspace_id, slug);
CREATE INDEX IF NOT EXISTS idx_bot_fields_workspace ON bot_fields(workspace_id);

ALTER TABLE bot_fields ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view bot_fields in their workspaces" ON bot_fields;
CREATE POLICY "Users can view bot_fields in their workspaces"
  ON bot_fields FOR SELECT
  USING (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Users can manage bot_fields in their workspaces" ON bot_fields;
CREATE POLICY "Users can manage bot_fields in their workspaces"
  ON bot_fields FOR ALL
  USING (is_workspace_member(workspace_id));

DROP TRIGGER IF EXISTS set_bot_fields_updated_at ON bot_fields;
CREATE TRIGGER set_bot_fields_updated_at BEFORE UPDATE ON bot_fields
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── 4. Workspace settings (auto-assignment + AI intent) ─────────────────────

ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS auto_assign_mode TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS last_assigned_member_index INT NOT NULL DEFAULT 0;

-- ── 5. RPC for atomic ref link click tracking ───────────────────────────────

CREATE OR REPLACE FUNCTION increment_ref_link_clicks(link_id UUID)
RETURNS void AS $$
  UPDATE ref_links SET clicks = clicks + 1 WHERE id = link_id;
$$ LANGUAGE sql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION increment_ref_link_conversions(link_id UUID)
RETURNS void AS $$
  UPDATE ref_links SET conversions = conversions + 1 WHERE id = link_id;
$$ LANGUAGE sql SECURITY DEFINER SET search_path = public;

-- ── 7. API Keys (external developer authentication) ─────────────────────────

CREATE TABLE IF NOT EXISTS api_keys (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  -- Store only the hash. The full key is shown once on creation.
  key_hash TEXT NOT NULL UNIQUE,
  -- Prefix for identification (e.g. "zf_abc1") without revealing the full key
  key_prefix TEXT NOT NULL,
  last_used_at TIMESTAMPTZ,
  created_by UUID,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_workspace ON api_keys(workspace_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);

ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view api_keys in their workspaces" ON api_keys;
CREATE POLICY "Users can view api_keys in their workspaces"
  ON api_keys FOR SELECT
  USING (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Users can manage api_keys in their workspaces" ON api_keys;
CREATE POLICY "Users can manage api_keys in their workspaces"
  ON api_keys FOR ALL
  USING (is_workspace_member(workspace_id));

-- ── 6. Conversation Notes (internal notes for agents) ───────────────────────

CREATE TABLE IF NOT EXISTS conversation_notes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conversation_notes_conversation ON conversation_notes(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_conversation_notes_workspace ON conversation_notes(workspace_id);

ALTER TABLE conversation_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view notes in their workspaces" ON conversation_notes;
CREATE POLICY "Users can view notes in their workspaces"
  ON conversation_notes FOR SELECT
  USING (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Users can manage notes in their workspaces" ON conversation_notes;
CREATE POLICY "Users can manage notes in their workspaces"
  ON conversation_notes FOR ALL
  USING (is_workspace_member(workspace_id));

DROP TRIGGER IF EXISTS set_conversation_notes_updated_at ON conversation_notes;
CREATE TRIGGER set_conversation_notes_updated_at BEFORE UPDATE ON conversation_notes
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── 8. Outbound Webhooks (event notifications to external URLs) ─────────────

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  name TEXT NOT NULL,
  events TEXT[] NOT NULL DEFAULT '{}',
  secret TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_triggered_at TIMESTAMPTZ,
  failure_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_workspace ON webhook_endpoints(workspace_id);

ALTER TABLE webhook_endpoints ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view webhook_endpoints in their workspaces" ON webhook_endpoints;
CREATE POLICY "Users can view webhook_endpoints in their workspaces"
  ON webhook_endpoints FOR SELECT
  USING (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Users can manage webhook_endpoints in their workspaces" ON webhook_endpoints;
CREATE POLICY "Users can manage webhook_endpoints in their workspaces"
  ON webhook_endpoints FOR ALL
  USING (is_workspace_member(workspace_id));

DROP TRIGGER IF EXISTS set_webhook_endpoints_updated_at ON webhook_endpoints;
CREATE TRIGGER set_webhook_endpoints_updated_at BEFORE UPDATE ON webhook_endpoints
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- 00020_typed_fields_and_messaging_window.sql
-- 00020: typed custom fields (phone, cpf) with default fields per workspace,
-- and the contact's last inbound message time for Meta's 24-hour window.
-- Safe to run more than once.

-- ── Field types ─────────────────────────────────────────────────────────────
ALTER TABLE public.custom_field_definitions
  DROP CONSTRAINT IF EXISTS custom_field_definitions_type_check;
ALTER TABLE public.custom_field_definitions
  ADD CONSTRAINT custom_field_definitions_type_check
  CHECK (type IN ('text', 'number', 'boolean', 'date', 'url', 'email', 'phone', 'cpf'));

-- ── Default fields: Telefone, E-mail, CPF ───────────────────────────────────
-- Every workspace gets them, so a flow can save a phone, e-mail or CPF with
-- validation without anyone creating the field first. Existing slugs win.
CREATE OR REPLACE FUNCTION public.create_default_custom_fields(ws_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.custom_field_definitions (workspace_id, name, slug, type)
  VALUES
    (ws_id, 'Telefone', 'telefone', 'phone'),
    (ws_id, 'E-mail',   'email',    'email'),
    (ws_id, 'CPF',      'cpf',      'cpf')
  ON CONFLICT (workspace_id, slug) DO NOTHING;
$$;

REVOKE ALL ON FUNCTION public.create_default_custom_fields(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.workspaces_default_custom_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.create_default_custom_fields(NEW.id);
  RETURN NEW;
END;
$$;

-- Fired by the trigger only; not callable through the API.
REVOKE ALL ON FUNCTION public.workspaces_default_custom_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_workspaces_default_custom_fields ON public.workspaces;
CREATE TRIGGER trg_workspaces_default_custom_fields
  AFTER INSERT ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.workspaces_default_custom_fields();

SELECT public.create_default_custom_fields(id) FROM public.workspaces;

-- ── Messaging window ────────────────────────────────────────────────────────
-- When the contact last sent a message in this conversation. Instagram and
-- Facebook only allow automated messages within 24 hours of it, and replies
-- typed by a person (HUMAN_AGENT tag) within 7 days.
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS last_inbound_at timestamptz;

-- 00021_lock_down_functions.sql
-- 00021 Lock down SECURITY DEFINER functions (Supabase security advisor).
--
-- Every function in public was executable by anon/authenticated through
-- /rest/v1/rpc/*. The counters below are only called by the app's server with
-- the service role (webhook, cron jobs, /r/[slug] page), so anyone could
-- otherwise inflate unread counts, broadcast stats or ref-link clicks.
--
-- is_workspace_member stays callable: the RLS policies of almost every table
-- call it as the signed-in user, and it only answers whether the caller
-- belongs to a workspace.
--
-- Safe to re-run.

-- Counters: server (service role) only.
REVOKE ALL ON FUNCTION public.increment_unread(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.increment_broadcast_sent(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.increment_broadcast_failed(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.increment_ref_link_clicks(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.increment_ref_link_conversions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_unread(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.increment_broadcast_sent(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.increment_broadcast_failed(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.increment_ref_link_clicks(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.increment_ref_link_conversions(uuid) TO service_role;

-- Trigger functions run from their triggers; nobody needs to call them over RPC.
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_updated_at() FROM PUBLIC, anon, authenticated;

-- Event trigger function created by Supabase (ensure_rls); only exists on hosted
-- projects, so guard it.
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
  END IF;
END $$;

-- Pin search_path so a caller cannot shadow the tables these functions use.
ALTER FUNCTION public.increment_unread(uuid, text) SET search_path = public;
ALTER FUNCTION public.increment_broadcast_sent(uuid) SET search_path = public;
ALTER FUNCTION public.increment_broadcast_failed(uuid) SET search_path = public;
ALTER FUNCTION public.update_updated_at() SET search_path = public;
ALTER FUNCTION public.is_workspace_member(uuid) SET search_path = public;

-- 00022_export_logs.sql
-- 00022 Export log: who exported which contact list, when, and how many rows.
-- Written by the server (service role) from /api/v1/contacts/export; workspace
-- members can read their workspace's log. Safe to re-run.

create table if not exists public.export_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  format text not null,
  preset text not null,
  filters jsonb not null default '{}'::jsonb,
  row_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_export_logs_workspace
  on public.export_logs(workspace_id, created_at desc);

alter table public.export_logs enable row level security;

drop policy if exists "Members can read export logs" on public.export_logs;
create policy "Members can read export logs"
  on public.export_logs for select
  using (public.is_workspace_member(workspace_id));

-- 00023_send_policy.sql
-- 00023 Send policy: rules for broadcasts and sequences (Meta windows, opt-in,
-- opt-out by phone, quiet hours) plus delivery tracking. Safe to re-run.

-- ── Workspace settings ────────────────────────────────────────────────────────
-- require_whatsapp_consent, quiet_hours {start,end,timeZone}, confirm_threshold,
-- bulk_sending_enabled, opt_out_reply. Defaults live in lib/workspace-settings.ts.
alter table public.workspaces
  add column if not exists settings jsonb not null default '{}'::jsonb;

-- ── Contacts: WhatsApp opt-in and opt-out record ──────────────────────────────
alter table public.contacts
  add column if not exists opt_in_whatsapp_at timestamptz,
  add column if not exists opt_in_source text,
  add column if not exists opt_in_text text,
  add column if not exists opt_out_at timestamptz,
  add column if not exists opt_out_reason text;

-- ── Opt-out by phone number ───────────────────────────────────────────────────
-- The same person can be two contacts (Instagram profile + WhatsApp number);
-- a STOP on either blocks the number for every template send.
create table if not exists public.phone_opt_outs (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  phone text not null,
  reason text,
  created_at timestamptz not null default now(),
  primary key (workspace_id, phone)
);
alter table public.phone_opt_outs enable row level security;
drop policy if exists "Members can read phone opt-outs" on public.phone_opt_outs;
create policy "Members can read phone opt-outs"
  on public.phone_opt_outs for select
  using (public.is_workspace_member(workspace_id));

-- ── Audit of every send decision ──────────────────────────────────────────────
create table if not exists public.send_attempts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source text not null,            -- broadcast | sequence | test
  source_id uuid,                  -- broadcast id / enrollment id
  contact_id uuid references public.contacts(id) on delete set null,
  channel_id uuid references public.channels(id) on delete set null,
  kind text,                       -- freeform | template
  decision text not null,          -- sent | skipped | failed | waiting
  reason text,
  platform_message_id text,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists idx_send_attempts_workspace on public.send_attempts(workspace_id, created_at desc);
create index if not exists idx_send_attempts_contact on public.send_attempts(contact_id, created_at desc);
alter table public.send_attempts enable row level security;
drop policy if exists "Members can read send attempts" on public.send_attempts;
create policy "Members can read send attempts"
  on public.send_attempts for select
  using (public.is_workspace_member(workspace_id));

-- ── Broadcasts: channel, WhatsApp template, pause ─────────────────────────────
alter table public.broadcasts
  add column if not exists channel_id uuid references public.channels(id) on delete set null,
  add column if not exists template jsonb,
  add column if not exists skipped integer not null default 0,
  add column if not exists read integer not null default 0,
  add column if not exists paused_at timestamptz;

alter table public.broadcasts drop constraint if exists broadcasts_status_check;
alter table public.broadcasts add constraint broadcasts_status_check
  check (status in ('draft', 'scheduled', 'sending', 'paused', 'completed', 'cancelled'));

alter table public.broadcast_recipients
  add column if not exists skip_reason text,
  add column if not exists phone text,
  add column if not exists platform_message_id text,
  add column if not exists delivered_at timestamptz,
  add column if not exists read_at timestamptz;
create index if not exists idx_broadcast_recipients_platform_message
  on public.broadcast_recipients(platform_message_id)
  where platform_message_id is not null;
create index if not exists idx_broadcast_recipients_broadcast_status
  on public.broadcast_recipients(broadcast_id, status);

-- Counters recomputed from the recipient rows (no drift from retries).
create or replace function public.refresh_broadcast_counts(b_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.broadcasts b set
    sent      = c.sent,
    delivered = c.delivered,
    read      = c.read,
    failed    = c.failed,
    skipped   = c.skipped
  from (
    select
      count(*) filter (where status in ('sent', 'delivered', 'read')) as sent,
      count(*) filter (where status in ('delivered', 'read'))         as delivered,
      count(*) filter (where status = 'read')                         as read,
      count(*) filter (where status = 'failed')                       as failed,
      count(*) filter (where status = 'skipped')                      as skipped
    from public.broadcast_recipients
    where broadcast_id = b_id
  ) c
  where b.id = b_id;
$$;
revoke all on function public.refresh_broadcast_counts(uuid) from public, anon, authenticated;
grant execute on function public.refresh_broadcast_counts(uuid) to service_role;

-- ── Sequences: exit on reply, pause limit ─────────────────────────────────────
alter table public.sequences
  add column if not exists exit_on_reply boolean not null default false,
  add column if not exists max_pause_days integer not null default 30;

-- status: active | paused_window | completed | cancelled | exited | failed | expired
alter table public.sequence_enrollments
  add column if not exists last_error text,
  add column if not exists exit_reason text,
  add column if not exists paused_since timestamptz,
  add column if not exists step_job_id uuid,
  add column if not exists step_claimed_at timestamptz;
create index if not exists idx_sequence_enrollments_due
  on public.sequence_enrollments(status, next_step_at);
create index if not exists idx_sequence_enrollments_contact
  on public.sequence_enrollments(contact_id, status);


-- ============================================================
-- 00024_mcp_api_keys_and_audit.sql
-- ============================================================
-- 00024 MCP: scoped API keys, audit log and two-step confirmations. Safe to re-run.
-- (Confirm 00024 is the next free number in Supabase before applying.)

-- ── api_keys: scopes, expiry, revocation ──────────────────────────────────────
-- Scopes: read (queries), write (changes data, never talks to a lead),
-- act (publishes, sends). Existing keys (none in use) default to read only.
alter table public.api_keys
  add column if not exists scopes text[] not null default array['read']::text[],
  add column if not exists expires_at timestamptz,
  add column if not exists revoked_at timestamptz;

alter table public.api_keys drop constraint if exists api_keys_scopes_check;
alter table public.api_keys
  add constraint api_keys_scopes_check
  check (scopes <@ array['read','write','act']::text[] and cardinality(scopes) > 0);

-- Members may list keys, but only the server (service role, after checking
-- owner/admin) creates, edits or revokes them. The old "manage" policy let any
-- member raise a key's scopes straight from the browser.
drop policy if exists "Users can manage api_keys in their workspaces" on public.api_keys;

-- ── MCP audit log ─────────────────────────────────────────────────────────────
create table if not exists public.mcp_audit_log (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  api_key_id uuid references public.api_keys(id) on delete set null,
  tool text not null,
  args_summary jsonb not null default '{}'::jsonb,
  ok boolean not null,
  error text,
  duration_ms integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_mcp_audit_log_workspace
  on public.mcp_audit_log(workspace_id, created_at desc);
create index if not exists idx_mcp_audit_log_key_recent
  on public.mcp_audit_log(api_key_id, created_at desc);

alter table public.mcp_audit_log enable row level security;
drop policy if exists "Members can read MCP audit log" on public.mcp_audit_log;
create policy "Members can read MCP audit log"
  on public.mcp_audit_log for select
  using (public.is_workspace_member(workspace_id));

-- ── Two-step confirmations (used from Phase 3) ────────────────────────────────
create table if not exists public.mcp_confirmations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  api_key_id uuid references public.api_keys(id) on delete cascade,
  tool text not null,
  token_hash text not null unique,
  args_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.mcp_confirmations enable row level security;
-- No policies: only the service role (the app server) touches this table.


-- ============================================================
-- 00025_mcp_oauth_audit_user.sql
-- ============================================================
-- 00025 MCP over OAuth: calls made with a signed-in user (no API key) are
-- logged and rate-limited by user. Safe to re-run.
alter table public.mcp_audit_log
  add column if not exists user_id uuid references auth.users(id) on delete set null;

create index if not exists idx_mcp_audit_log_user_recent
  on public.mcp_audit_log(user_id, created_at desc);


-- ============================================================
-- 00026_security_hardening.sql
-- ============================================================
-- 00026 Security hardening (audit of 2026-11-28). Safe to re-run.

-- 1. A Zernio account can be active in only one workspace. Without this, any
--    signed-in user could register a channel with someone else's account id in
--    their own workspace; the webhook's single-row channel lookup then failed
--    and inbound automations stopped.
create unique index if not exists channels_late_account_id_active_key
  on public.channels (late_account_id) where is_active;

-- 2. This SELECT policy joined contact_custom_fields to itself, so every read
--    as a signed-in user failed with "infinite recursion detected in policy".
--    "Users can manage contact custom fields" (FOR ALL) already covers reads.
drop policy if exists "Users can view contact custom fields" on public.contact_custom_fields;

-- 3. Only owners and admins may update a workspace row (API key, webhook
--    secret, sending rules). Plain members could do it through the Data API.
drop policy if exists "Users can update their workspaces" on public.workspaces;
drop policy if exists "Admins can update their workspaces" on public.workspaces;
create policy "Admins can update their workspaces" on public.workspaces
  for update to authenticated
  using (exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = workspaces.id
      and wm.user_id = (select auth.uid())
      and wm.role in ('owner', 'admin')))
  with check (exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = workspaces.id
      and wm.user_id = (select auth.uid())
      and wm.role in ('owner', 'admin')));

-- 4. Invites: only the workspace owner may change one (accepting goes through
--    the service role). The old policy also let the invited e-mail rewrite the
--    row, including workspace_id and role, and was only held back by a
--    permission error on auth.users.
drop policy if exists workspace_invites_update on public.workspace_invites;
create policy workspace_invites_update on public.workspace_invites
  for update to authenticated
  using (workspace_id in (
    select wm.workspace_id from public.workspace_members wm
    where wm.user_id = (select auth.uid()) and wm.role = 'owner'))
  with check (workspace_id in (
    select wm.workspace_id from public.workspace_members wm
    where wm.user_id = (select auth.uid()) and wm.role = 'owner'));

alter table public.workspace_invites
  drop constraint if exists workspace_invites_role_check,
  add constraint workspace_invites_role_check check (role in ('member', 'admin'));

alter table public.workspace_members
  drop constraint if exists workspace_members_role_check,
  add constraint workspace_members_role_check check (role in ('owner', 'admin', 'member'));

-- ============================================================
-- 00027_contact_imports.sql
-- ============================================================
-- 00027 Contact lists: who uploaded which list, with which consent, and what
-- came of it. Additive only. Safe to re-run. Apply BEFORE deploying the code
-- that uses it: the flow engine starts writing contact_custom_fields.source.

create table if not exists public.contact_imports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  tag_id uuid references public.tags(id) on delete set null,
  tag_name text not null,
  file_name text,
  -- The exact sentence the person agreed to when uploading.
  consent_text text not null,
  total_rows integer not null default 0,
  created_count integer not null default 0,
  updated_count integer not null default 0,
  opted_out_count integer not null default 0,
  rejected_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_contact_imports_workspace
  on public.contact_imports(workspace_id, created_at desc);
create index if not exists idx_contact_imports_tag on public.contact_imports(tag_id);
create index if not exists idx_contact_imports_user on public.contact_imports(user_id);

alter table public.contact_imports enable row level security;
drop policy if exists "Members can read contact imports" on public.contact_imports;
create policy "Members can read contact imports"
  on public.contact_imports for select
  using (public.is_workspace_member(workspace_id));

-- Uploaded people are not "people who arrived", and an uploaded phone is not a
-- lead the operation captured: the Início panel leaves both out.
alter table public.contacts
  add column if not exists imported_at timestamptz;
alter table public.contact_custom_fields
  add column if not exists source text;

-- When the person later gives the phone themselves (a flow writes source null),
-- it becomes a captured lead from that moment.
create or replace function public.touch_field_leaving_import()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.source = 'import' and new.source is null then
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke all on function public.touch_field_leaving_import() from public, anon, authenticated;

drop trigger if exists contact_custom_fields_leaving_import on public.contact_custom_fields;
create trigger contact_custom_fields_leaving_import
  before update on public.contact_custom_fields
  for each row execute function public.touch_field_leaving_import();

-- Finding contacts by phone. Hash: field values can be longer than a btree entry allows.
create index if not exists idx_contact_custom_fields_value
  on public.contact_custom_fields using hash (value);
create index if not exists idx_contact_channels_sender
  on public.contact_channels(platform_sender_id);

create or replace function public.match_contacts_by_phone(p_workspace uuid, p_values text[])
returns table(contact_id uuid, value text, created_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select c.id, f.value, c.created_at
    from public.contact_custom_fields f
    join public.custom_field_definitions d on d.id = f.field_id and d.type = 'phone'
    join public.contacts c on c.id = f.contact_id
   where c.workspace_id = p_workspace and f.value = any (p_values)
  union
  select c.id, cc.platform_sender_id, c.created_at
    from public.contact_channels cc
    join public.channels ch on ch.id = cc.channel_id and ch.platform = 'whatsapp'
    join public.contacts c on c.id = cc.contact_id
   where c.workspace_id = p_workspace and cc.platform_sender_id = any (p_values);
$$;
revoke all on function public.match_contacts_by_phone(uuid, text[]) from public, anon, authenticated;
grant execute on function public.match_contacts_by_phone(uuid, text[]) to service_role;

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
