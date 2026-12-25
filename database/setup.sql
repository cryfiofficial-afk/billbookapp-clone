-- Galla: run this once in Supabase, in the SQL Editor. Safe to run again.
-- The tables cannot be reached directly. The app only uses the three functions
-- below, and each one works only on the records of the person signed in.

create table if not exists public.galla_shops (
  owner uuid primary key references auth.users on delete cascade,
  rev bigint not null default 0
);
create table if not exists public.galla_devices (
  owner uuid not null references public.galla_shops on delete cascade,
  id text not null, name text not null, series text not null,
  primary key (owner, id), unique (owner, series)
);
create table if not exists public.galla_records (
  owner uuid not null references public.galla_shops on delete cascade,
  kind text not null check (kind in ('business','parties','items','docs','payments','expenses','transfers','adjustments')),
  id text not null, data jsonb not null, deleted boolean not null default false,
  rev bigint not null, updated_at timestamptz not null default now(),
  primary key (owner, kind, id)
);
create index if not exists galla_records_rev on public.galla_records (owner, rev);

alter table public.galla_shops enable row level security;
alter table public.galla_devices enable row level security;
alter table public.galla_records enable row level security;
revoke all on public.galla_shops, public.galla_devices, public.galla_records from anon, authenticated;

-- Locks the shop, so changes from two devices are numbered strictly one after the other.
create or replace function public.galla_lock() returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  insert into public.galla_shops (owner) values (me) on conflict do nothing;
  perform 1 from public.galla_shops where owner = me for update;
  return me;
end $$;

-- Gives each device its own bill series: '' for the first, then B, C, D...
create or replace function public.galla_device(p_id text, p_name text) returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := public.galla_lock(); s text; n int;
begin
  select series into s from public.galla_devices where owner = me and id = p_id;
  if found then return s; end if;
  select count(*) into n from public.galla_devices where owner = me;
  if n > 25 then raise exception 'Too many devices'; end if;
  s := case when n = 0 then '' else chr(65 + n) end;
  insert into public.galla_devices values (me, p_id, left(p_name, 80), s);
  return s;
end $$;

create or replace function public.galla_pull(p_since bigint) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.rev), '[]') from (
    select kind, id, data, deleted, rev from public.galla_records
    where owner = auth.uid() and rev > p_since order by rev limit 500) r
$$;

-- Each change names the revision it was based on. If the stored record is newer, nothing is
-- overwritten: the newer record is sent back and the app merges the two.
create or replace function public.galla_push(p_changes jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.galla_lock(); c jsonb; cur public.galla_records; r bigint; gone boolean; party text; out jsonb := '[]';
begin
  if jsonb_array_length(p_changes) > 500 then raise exception 'Too many changes at once'; end if;
  select rev into r from public.galla_shops where owner = me;
  for c in select value from jsonb_array_elements(p_changes) loop
    gone := (c->>'deleted')::boolean;
    select * into cur from public.galla_records where owner = me and kind = c->>'kind' and id = c->>'id';
    if not found and gone then
      out := out || jsonb_build_object('kind', c->'kind', 'id', c->'id', 'ok', true, 'rev', 0); continue;
    end if;
    if found then
      -- Already stored: the reply to an earlier attempt was lost.
      if cur.deleted = gone and (gone or cur.data = c->'data') then
        out := out || jsonb_build_object('kind', cur.kind, 'id', cur.id, 'ok', true, 'rev', cur.rev); continue;
      end if;
      -- A party that another device has billed must stay.
      if cur.rev > (c->>'base')::bigint or (gone and cur.kind = 'parties' and exists (
          select 1 from public.galla_records x where x.owner = me and x.kind in ('docs','payments') and not x.deleted and x.data->>'partyId' = cur.id)) then
        out := out || jsonb_build_object('kind', cur.kind, 'id', cur.id, 'ok', false, 'rev', cur.rev, 'data', cur.data, 'deleted', cur.deleted); continue;
      end if;
    end if;
    r := r + 1;
    insert into public.galla_records (owner, kind, id, data, deleted, rev)
      values (me, c->>'kind', c->>'id', case when gone then cur.data else c->'data' end, gone, r)
      on conflict (owner, kind, id) do update set data = excluded.data, deleted = excluded.deleted, rev = excluded.rev, updated_at = now();
    out := out || jsonb_build_object('kind', c->'kind', 'id', c->'id', 'ok', true, 'rev', r);
    party := c->'data'->>'partyId';
    if not gone and c->>'kind' in ('docs','payments') and party <> '' then
      update public.galla_records set deleted = false, rev = r + 1, updated_at = now() where owner = me and kind = 'parties' and id = party and deleted;
      if found then r := r + 1; end if;
    end if;
  end loop;
  update public.galla_shops set rev = r where owner = me;
  return out;
end $$;

revoke execute on function public.galla_lock(), public.galla_device(text, text), public.galla_pull(bigint), public.galla_push(jsonb) from public, anon, authenticated;
grant execute on function public.galla_device(text, text), public.galla_pull(bigint), public.galla_push(jsonb) to authenticated;
