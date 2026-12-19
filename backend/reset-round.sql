begin;
alter table santa.event add column round_id uuid not null default gen_random_uuid();

create or replace function public.santa_admin(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare result jsonb; begin
 perform santa.check_admin(p->>'key');
 select jsonb_build_object('status',e.status,'budget',e.budget,'round',e.round_id,
   'names',coalesce((select jsonb_agg(name order by name) from santa.person),'[]'::jsonb))
 into result from santa.event e where e.id;
 return result;
end $$;

create function public.santa_reset(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; new_round uuid; begin
 perform santa.check_admin(p->>'key');
 if p->>'confirm' is distinct from 'СБРОСИТЬ' then raise exception 'invalid_confirmation'; end if;
 select * into e from santa.event where id for update;
 if not found or e.round_id::text is distinct from (p->>'round') or e.status is distinct from (p->>'status')
    or (select count(*)::text from santa.person) is distinct from (p->>'count') then
   raise exception 'round_changed';
 end if;
 delete from santa.person;
 update santa.event set status='open',budget=null,round_id=gen_random_uuid() where id returning round_id into new_round;
 return jsonb_build_object('status','open','round',new_round);
end $$;
revoke all on function public.santa_reset(jsonb) from public,anon,authenticated;
grant execute on function public.santa_reset(jsonb) to anon;
commit;
