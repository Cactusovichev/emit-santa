begin;
alter table santa.event add column if not exists budget_min integer
 check(budget_min is null or (budget_min between 1 and 100000 and budget is not null and budget_min<=budget));

create or replace function public.santa_info(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; begin
 select * into e from santa.event where invite_hash=santa.hash(p->>'invite');
 if not found then raise exception 'invalid_key'; end if;
 if e.status='open' and e.budget is null then raise exception 'budget_required'; end if;
 return jsonb_build_object('status',e.status,'budget',e.budget,'budget_min',coalesce(e.budget_min,e.budget));
end $$;

create or replace function public.santa_budget(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; low_input text:=p->>'budget_min'; high_input text:=p->>'budget_max'; low_amount integer; high_amount integer; selected_code uuid; begin
 perform santa.check_admin(p->>'key');
 select * into e from santa.event where id for update;
 if not found or e.round_id::text is distinct from p->>'round' then raise exception 'round_changed'; end if;
 if e.budget is not null or e.status<>'open' then raise exception 'budget_locked'; end if;
 if low_input is null or high_input is null or low_input !~ '^[0-9]{1,6}$' or high_input !~ '^[0-9]{1,6}$' then raise exception 'invalid_budget'; end if;
 low_amount:=low_input::integer; high_amount:=high_input::integer;
 if low_amount not between 1 and 100000 or high_amount not between 1 and 100000 then raise exception 'invalid_budget'; end if;
 if low_amount>high_amount then raise exception 'invalid_budget_range'; end if;
 selected_code:=coalesce(e.invite_code,gen_random_uuid());
 update santa.event set budget=high_amount,budget_min=low_amount,invite_code=selected_code,invite_hash=santa.hash(selected_code::text) where id;
 return jsonb_build_object('budget',high_amount,'budget_min',low_amount,'invite',selected_code);
end $$;

create or replace function public.santa_me(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare result jsonb; begin
 select jsonb_build_object('name',x.name,'status',e.status,'budget',e.budget,'budget_min',coalesce(e.budget_min,e.budget),'organizer_access',x.organizer_access,'recipient',
  case when y.id is not null then jsonb_strip_nulls(jsonb_build_object('name',y.name,'wishes',y.wishes,'avoid',y.avoid,
    'interests',y.interests,'telegram_username',y.telegram_username,'portrait',case when y.portrait_jpeg is not null
      then replace(encode(y.portrait_jpeg,'base64'),chr(10),'') else null end)) else null end)
 into result from santa.person x cross join santa.event e
 left join santa.person y on e.status='drawn' and p->>'summary' is distinct from 'true' and y.id=x.recipient
 where x.key_hash=santa.hash(p->>'key');
 if not found then raise exception 'invalid_key'; end if;
 return result;
end $$;

create or replace function public.santa_admin(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare result jsonb; begin
 perform santa.check_admin(p->>'key');
 select jsonb_build_object('status',e.status,'budget',e.budget,'budget_min',coalesce(e.budget_min,e.budget),'round',e.round_id,
   'invite',case when e.budget is not null then e.invite_code end,
   'names',coalesce((select jsonb_agg(name order by name,id) from santa.person),'[]'::jsonb),
   'participants',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
     'name',name,'can_view',organizer_access,'id',case when organizer_access then id end)) order by name,id) from santa.person),'[]'::jsonb))
 into result from santa.event e where e.id;
 return result;
end $$;


create or replace function public.santa_reset(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; new_round uuid; selected_ids uuid[]; begin
 perform santa.check_admin(p->>'key');
 if p->>'confirm' is distinct from 'СБРОСИТЬ' then raise exception 'invalid_confirmation'; end if;
 select * into e from santa.event where id for update;
 if not found then raise exception 'round_changed'; end if;
 select coalesce(array_agg(id), ARRAY[]::uuid[]) into selected_ids from santa.person;
 if e.round_id::text is distinct from (p->>'round') or e.status is distinct from (p->>'status')
    or cardinality(selected_ids)::text is distinct from (p->>'count') then
   raise exception 'round_changed';
 end if;
 delete from santa.person where id = any(selected_ids);
 update santa.event set status='open',budget=null,budget_min=null,invite_code=null,invite_hash=santa.hash(gen_random_uuid()::text),round_id=gen_random_uuid() where id returning round_id into new_round;
 return jsonb_build_object('status','open','round',new_round);
end $$;

commit;
