create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  email text,
  city text,
  category text not null default 'Lead' check (category in ('Lead', 'Guest', 'Customer')),
  status text not null default 'New',
  source text not null default 'Manual',
  opted_in boolean not null default false,
  consent_source text,
  consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, phone_e164),
  unique (id, user_id)
);

create table if not exists public.contact_groups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (user_id, name),
  unique (id, user_id)
);

create table if not exists public.contact_group_memberships (
  user_id uuid not null references auth.users(id) on delete cascade,
  group_id uuid not null,
  contact_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (group_id, contact_id),
  foreign key (group_id, user_id) references public.contact_groups(id, user_id) on delete cascade,
  foreign key (contact_id, user_id) references public.contacts(id, user_id) on delete cascade
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  contact_id uuid not null,
  wa_id text,
  status text not null default 'open' check (status in ('open', 'closed', 'archived')),
  assigned_to text,
  handoff_requested_at timestamptz,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (contact_id, user_id) references public.contacts(id, user_id) on delete cascade,
  unique (user_id, contact_id),
  unique (id, user_id)
);

alter table public.conversations
  add column if not exists handoff_requested_at timestamptz;

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  whatsapp_message_id text,
  direction text not null check (direction in ('inbound', 'outbound')),
  message_type text not null default 'text',
  body text not null default '',
  status text not null default 'received',
  template_name text,
  created_at timestamptz not null default now(),
  foreign key (conversation_id, user_id) references public.conversations(id, user_id) on delete cascade,
  unique (user_id, whatsapp_message_id)
);

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'sending', 'completed', 'failed')),
  template_name text,
  template_language text not null default 'en_US',
  template_parameters jsonb not null default '[]'::jsonb,
  audience_category text check (audience_category in ('Lead', 'Guest', 'Customer')),
  audience_group_id uuid,
  scheduled_at timestamptz,
  total_recipients integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

alter table public.campaigns
  add column if not exists audience_group_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'campaigns_audience_group_id_user_id_fkey'
      and conrelid = 'public.campaigns'::regclass
  ) then
    alter table public.campaigns
      add constraint campaigns_audience_group_id_user_id_fkey
      foreign key (audience_group_id, user_id)
      references public.contact_groups(id, user_id);
  end if;
end;
$$;

create table if not exists public.campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid not null,
  contact_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'delivered', 'read', 'failed', 'skipped')),
  whatsapp_message_id text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (campaign_id, user_id) references public.campaigns(id, user_id) on delete cascade,
  foreign key (contact_id, user_id) references public.contacts(id, user_id) on delete cascade,
  unique (campaign_id, contact_id)
);

create table if not exists public.whatsapp_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  meta_template_id text,
  name text not null,
  category text not null,
  language text not null,
  status text not null,
  components jsonb not null default '[]'::jsonb,
  synced_at timestamptz not null default now(),
  unique (user_id, name, language)
);

create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.automations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  trigger_type text not null,
  configuration jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  automation_id uuid not null references public.automations(id) on delete cascade,
  conversation_id uuid not null,
  trigger_message_id uuid not null,
  last_inbound_message_id uuid not null,
  current_node_index integer not null default 0 check (current_node_index >= 0),
  status text not null default 'pending' check (status in ('pending', 'processing', 'waiting_reply', 'waiting_time', 'handed_off', 'completed', 'failed')),
  next_run_at timestamptz default now(),
  claimed_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (conversation_id, user_id) references public.conversations(id, user_id) on delete cascade,
  unique (user_id, automation_id, trigger_message_id)
);

create table if not exists public.workspace_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  workspace_name text not null default 'Spido Workspace',
  workspace_slug text not null default 'spido-workspace',
  business_description text not null default '',
  timezone text not null default 'UTC',
  notification_preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.whatsapp_webhook_events (
  id bigint generated always as identity primary key,
  event_key text not null unique,
  event_type text not null,
  payload jsonb not null,
  received_at timestamptz not null default now()
);

create index if not exists contacts_user_created_idx on public.contacts(user_id, created_at desc);
create index if not exists contact_group_memberships_user_contact_idx on public.contact_group_memberships(user_id, contact_id, group_id);
create index if not exists messages_conversation_created_idx on public.messages(user_id, conversation_id, created_at);
create index if not exists conversations_user_updated_idx on public.conversations(user_id, last_message_at desc nulls last);
create index if not exists campaigns_user_created_idx on public.campaigns(user_id, created_at desc);
create index if not exists campaign_recipients_campaign_idx on public.campaign_recipients(user_id, campaign_id, status);
create index if not exists automation_runs_due_idx on public.automation_runs(status, next_run_at);
create index if not exists automation_runs_conversation_idx on public.automation_runs(user_id, conversation_id, status);

create unique index if not exists automations_one_active_inbound_idx
  on public.automations(user_id, trigger_type)
  where is_active and trigger_type = 'A contact sends a message';

create unique index if not exists automation_runs_one_active_conversation_idx
  on public.automation_runs(user_id, conversation_id)
  where status in ('pending', 'processing', 'waiting_reply', 'waiting_time');

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'contacts', 'contact_groups', 'contact_group_memberships', 'conversations', 'messages', 'campaigns', 'campaign_recipients',
    'whatsapp_templates', 'media_assets', 'automations', 'automation_runs', 'workspace_settings'
  ]
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_owner_access', table_name);
    execute format(
      'create policy %I on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())',
      table_name || '_owner_access', table_name
    );
    execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
    execute format('grant all on public.%I to service_role', table_name);
  end loop;
end;
$$;

alter table public.whatsapp_webhook_events enable row level security;

do $$
declare
  table_name text;
begin
  foreach table_name in array array['contacts', 'conversations', 'campaigns', 'campaign_recipients', 'automations', 'automation_runs']
  loop
    execute format('drop trigger if exists %I on public.%I', table_name || '_set_updated_at', table_name);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      table_name || '_set_updated_at', table_name
    );
  end loop;
  drop trigger if exists workspace_settings_set_updated_at on public.workspace_settings;
  create trigger workspace_settings_set_updated_at
    before update on public.workspace_settings
    for each row execute function public.set_updated_at();
end;
$$;

create or replace function public.claim_campaign_recipients(p_campaign_id uuid, p_limit integer)
returns setof public.campaign_recipients
language sql
security invoker
set search_path = public
as $$
  update public.campaign_recipients as recipients
  set status = 'processing', updated_at = now()
  where recipients.id in (
    select candidate.id
    from public.campaign_recipients as candidate
    where candidate.campaign_id = p_campaign_id
      and candidate.user_id = auth.uid()
      and candidate.status in ('pending', 'failed')
    order by candidate.created_at
    for update skip locked
    limit greatest(1, least(p_limit, 10))
  )
  returning recipients.*;
$$;

grant execute on function public.claim_campaign_recipients(uuid, integer) to authenticated;

create or replace function public.claim_campaign_recipients_for_user(p_campaign_id uuid, p_user_id uuid, p_limit integer)
returns setof public.campaign_recipients
language sql
security definer
set search_path = public
as $$
  update public.campaign_recipients as recipients
  set status = 'processing', updated_at = now()
  where recipients.id in (
    select candidate.id
    from public.campaign_recipients as candidate
    join public.campaigns as campaign
      on campaign.id = candidate.campaign_id
      and campaign.user_id = candidate.user_id
    where candidate.campaign_id = p_campaign_id
      and candidate.user_id = p_user_id
      and candidate.status in ('pending', 'failed')
      and campaign.status in ('scheduled', 'sending', 'failed')
    order by candidate.created_at
    for update of candidate skip locked
    limit greatest(1, least(p_limit, 10))
  )
  returning recipients.*;
$$;

revoke all on function public.claim_campaign_recipients_for_user(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_campaign_recipients_for_user(uuid, uuid, integer) to service_role;

create or replace function public.claim_automation_runs(p_limit integer)
returns setof public.automation_runs
language sql
security definer
set search_path = public
as $$
  with candidates as (
    select run.id
    from public.automation_runs as run
    where run.status = 'pending'
      or (run.status = 'waiting_time' and run.next_run_at <= now())
    order by run.next_run_at, run.created_at
    for update skip locked
    limit greatest(1, least(p_limit, 25))
  )
  update public.automation_runs as runs
  set status = 'processing', claimed_at = now(), updated_at = now()
  from candidates
  where runs.id = candidates.id
  returning runs.*;
$$;

revoke all on function public.claim_automation_runs(integer) from public, anon, authenticated;
grant execute on function public.claim_automation_runs(integer) to service_role;

create or replace function public.delete_contact_group_and_contacts(p_group_id uuid)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  expected_contacts integer;
  deleted_contacts integer;
begin
  if not exists (
    select 1
    from public.contact_groups
    where id = p_group_id
      and user_id = auth.uid()
  ) then
    raise exception 'Contact group not found';
  end if;

  select count(distinct membership.contact_id)::integer
  into expected_contacts
  from public.contact_group_memberships as membership
  where membership.user_id = auth.uid()
    and membership.group_id = p_group_id;

  delete from public.contacts
  where user_id = auth.uid()
    and id in (
      select membership.contact_id
      from public.contact_group_memberships as membership
      where membership.user_id = auth.uid()
        and membership.group_id = p_group_id
    );
  get diagnostics deleted_contacts = row_count;
    if deleted_contacts <> expected_contacts then
      raise exception 'Could not delete every contact in the group';
    end if;

  delete from public.contact_groups
  where id = p_group_id
    and user_id = auth.uid();

  return deleted_contacts;
end;
$$;

grant execute on function public.delete_contact_group_and_contacts(uuid) to authenticated;

insert into storage.buckets (id, name, public)
values ('spido-media', 'spido-media', false)
on conflict (id) do nothing;

drop policy if exists "spido_media_owner_select" on storage.objects;
drop policy if exists "spido_media_owner_insert" on storage.objects;
drop policy if exists "spido_media_owner_delete" on storage.objects;
create policy "spido_media_owner_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'spido-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "spido_media_owner_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'spido-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "spido_media_owner_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'spido-media' and (storage.foldername(name))[1] = auth.uid()::text);

