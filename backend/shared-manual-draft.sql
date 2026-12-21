begin;
alter table santa.event
  add column manual_draft jsonb not null default '{}'::jsonb,
  add column manual_draft_version integer not null default 0;

create function santa.clear_manual_draft() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if new.round_id is distinct from old.round_id or new.status='drawn' then
    new.manual_draft:='{}'::jsonb;
    new.manual_draft_version:=0;
  end if;
  return new;
end $$;

create trigger clear_manual_draft before update of round_id,status on santa.event
for each row execute function santa.clear_manual_draft();

create or replace function public.santa_manual(p jsonb) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
declare e santa.event; people jsonb; result jsonb;
begin
  perform santa.check_manual(p->>'key');
  select * into e from santa.event where id;
  if e.status<>'drawn' or e.manual_published_round=e.round_id then
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',id,'name',name,'recipient',case when e.status='drawn' then recipient end
    )) order by name,id),'[]'::jsonb) into people from santa.person;
  end if;
  result:=jsonb_build_object('status',e.status,'round',e.round_id,'participants',coalesce(people,'[]'::jsonb));
  if e.status in ('open','closed') then
    result:=result||jsonb_build_object('assignments',e.manual_draft,'draft_version',e.manual_draft_version);
  end if;
  return result;
end $$;

create function public.santa_manual_save(p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare e santa.event; choices jsonb:=p->'assignments'; item record; g uuid; t uuid;
  recipients uuid[]:=array[]::uuid[]; next_version integer;
begin
  perform santa.check_manual(p->>'key');
  select * into e from santa.event where id for update;
  if not found or e.round_id::text is distinct from (p->>'round') then raise exception 'round_changed'; end if;
  if e.status='drawn' then raise exception 'already_drawn'; end if;
  if e.manual_draft_version::text is distinct from (p->>'version') then raise exception 'draft_conflict'; end if;
  if jsonb_typeof(choices) is distinct from 'object' or octet_length(choices::text)>25000 then raise exception 'invalid_assignment'; end if;
  for item in select key,value from jsonb_each_text(choices) loop
    if item.key !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' or item.value is null
       or item.value !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then raise exception 'invalid_assignment'; end if;
    g:=item.key::uuid; t:=item.value::uuid;
    if g=t or t=any(recipients) or not exists(select 1 from santa.person where id=g)
      or not exists(select 1 from santa.person where id=t) then raise exception 'invalid_assignment'; end if;
    recipients:=array_append(recipients,t);
  end loop;
  update santa.event set manual_draft=choices,manual_draft_version=manual_draft_version+1
    where id returning manual_draft_version into next_version;
  return jsonb_build_object('draft_version',next_version);
end $$;

-- Keep older tabs compatible only while no shared draft has been saved.
alter function public.santa_manual_draw(jsonb) set schema santa;
alter function santa.santa_manual_draw(jsonb) rename to finish_manual_draw;
revoke all on function santa.finish_manual_draw(jsonb) from public,anon,authenticated;

create function public.santa_manual_draw(p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare e santa.event;
begin
  perform santa.check_manual(p->>'key');
  select * into e from santa.event where id for update;
  if not found or e.round_id::text is distinct from (p->>'round') then raise exception 'round_changed'; end if;
  if e.status='drawn' then raise exception 'already_drawn'; end if;
  if e.manual_draft_version<>0 then raise exception 'draft_conflict'; end if;
  return santa.finish_manual_draw(p);
end $$;

create function public.santa_manual_publish(p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare e santa.event;
begin
  perform santa.check_manual(p->>'key');
  select * into e from santa.event where id for update;
  if not found or e.round_id::text is distinct from (p->>'round') then raise exception 'round_changed'; end if;
  if e.status='drawn' then raise exception 'already_drawn'; end if;
  if e.manual_draft_version::text is distinct from (p->>'version') then raise exception 'draft_conflict'; end if;
  return santa.finish_manual_draw(jsonb_build_object('key',p->>'key','round',e.round_id,'assignments',e.manual_draft));
end $$;

revoke all on function santa.clear_manual_draft(),public.santa_manual_save(jsonb),public.santa_manual_publish(jsonb),public.santa_manual_draw(jsonb) from public,anon,authenticated;
grant execute on function public.santa_manual_save(jsonb),public.santa_manual_publish(jsonb),public.santa_manual_draw(jsonb) to anon;
commit;
