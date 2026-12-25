-- Online tables. Only the edge function (service role) can reach them.
create table public.konkhan_tables (
  code text primary key,
  version integer not null,
  room jsonb not null,
  updated_at timestamptz not null default now()
);
create index konkhan_tables_updated_at on public.konkhan_tables (updated_at);
alter table public.konkhan_tables enable row level security;
revoke all on public.konkhan_tables from anon, authenticated;
grant select, insert, update, delete on public.konkhan_tables to service_role;

create function public.konkhan_load(p_code text) returns jsonb
language sql stable set search_path = '' as
$$ select room from public.konkhan_tables where code = p_code $$;

-- Clears tables unused for three days, then opens a new one if there is room.
create function public.konkhan_insert(p_room jsonb, p_max integer) returns boolean
language plpgsql set search_path = '' as $$
begin
  delete from public.konkhan_tables where updated_at < now() - interval '3 days';
  if (select count(*) from public.konkhan_tables) >= p_max then return false; end if;
  insert into public.konkhan_tables (code, version, room)
    values (p_room->>'code', (p_room->>'version')::integer, p_room) on conflict do nothing;
  return found;
end $$;

-- Saves only if nobody else has saved since version p_from. A null room removes the table.
create function public.konkhan_replace(p_code text, p_from integer, p_room jsonb) returns boolean
language plpgsql set search_path = '' as $$
begin
  if p_room is null or p_room = 'null'::jsonb then
    delete from public.konkhan_tables where code = p_code and version = p_from;
  else
    update public.konkhan_tables set room = p_room, version = (p_room->>'version')::integer, updated_at = now()
      where code = p_code and version = p_from;
  end if;
  return found;
end $$;

revoke execute on function public.konkhan_load(text), public.konkhan_insert(jsonb, integer), public.konkhan_replace(text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.konkhan_load(text), public.konkhan_insert(jsonb, integer), public.konkhan_replace(text, integer, jsonb) to service_role;
