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
