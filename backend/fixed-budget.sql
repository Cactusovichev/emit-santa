begin;
alter table santa.event add column if not exists invite_code uuid;
-- Keep an existing invitation for this round, without enabling registration until a budget is fixed.
update santa.event e set invite_code=c.invite from santa.login_config c
 where e.id and c.id and e.invite_code is null and e.invite_hash=santa.hash(c.invite::text);

create or replace function public.santa_info(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; begin
 select * into e from santa.event where invite_hash=santa.hash(p->>'invite');
 if not found then raise exception 'invalid_key'; end if;
 if e.status='open' and e.budget is null then raise exception 'budget_required'; end if;
 return jsonb_build_object('status',e.status,'budget',e.budget);
end $$;

create or replace function public.santa_budget(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; raw text:=p->>'budget'; selected_code uuid; begin
 perform santa.check_admin(p->>'key');
 select * into e from santa.event where id for update;
 if not found or e.round_id::text is distinct from p->>'round' then raise exception 'round_changed'; end if;
 if e.budget is not null or e.status<>'open' then raise exception 'budget_locked'; end if;
 if raw is null or raw !~ '^[0-9]{1,6}$' or raw::integer not between 1 and 100000 then raise exception 'invalid_budget'; end if;
 selected_code:=coalesce(e.invite_code,gen_random_uuid());
 update santa.event set budget=raw::integer,invite_code=selected_code,invite_hash=santa.hash(selected_code::text) where id;
 return jsonb_build_object('budget',raw::integer,'invite',selected_code);
end $$;

create or replace function public.santa_join(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare
 e santa.event; k text:=p->>'key'; n text:=btrim(p->>'name'); w text:=btrim(p->>'wishes'); a text:=btrim(coalesce(p->>'avoid',''));
 i text:=nullif(btrim(p->>'interests'),''); t text:=nullif(regexp_replace(btrim(p->>'telegram_username'),'^@',''),''); image_text text:=nullif(p->>'portrait',''); image_bytes bytea;
begin
 select * into e from santa.event where invite_hash=santa.hash(p->>'invite') for update;
 if not found then raise exception 'invalid_key'; end if;
 if k is null or k !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' then raise exception 'invalid_key'; end if;
 if exists(select 1 from santa.person where key_hash=santa.hash(k)) then return jsonb_build_object('saved',true); end if;
 if e.status<>'open' then raise exception 'closed'; end if;
 if e.budget is null then raise exception 'budget_required'; end if;
 if n is null or w is null or length(n) not between 2 and 80 or length(w) not between 1 and 800 or length(a)>400 then raise exception 'invalid_form'; end if;
 if t is null or t !~ '^[A-Za-z0-9_]{3,32}$' then raise exception 'invalid_telegram'; end if;
  if n !~ '[^[:space:]]+[[:space:]]+[^[:space:]]' or i is null or length(i)>500 then raise exception 'invalid_form'; end if;
  if image_text is not null then
   if length(image_text)>196608 or length(image_text)%4<>0 or image_text !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'invalid_portrait'; end if;
   begin image_bytes:=decode(image_text,'base64');
   exception when invalid_parameter_value then raise exception 'invalid_portrait'; end;
   if octet_length(image_bytes)<4 or octet_length(image_bytes)>147456 or
      substring(image_bytes from 1 for 3)<>decode('ffd8ff','hex') or
      substring(image_bytes from octet_length(image_bytes)-1 for 2)<>decode('ffd9','hex') then raise exception 'invalid_portrait'; end if;
  end if;
 if (select count(*) from santa.person)>=250 then raise exception 'capacity'; end if;
 insert into santa.person(key_hash,name,wishes,avoid,interests,telegram_username,portrait_jpeg,organizer_access)
 values(santa.hash(k),n,w,a,i,t,image_bytes,(p->'organizer_access') is not distinct from 'true'::jsonb);
 return jsonb_build_object('saved',true);
end $$;

create or replace function public.santa_admin(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare result jsonb; begin
 perform santa.check_admin(p->>'key');
 select jsonb_build_object('status',e.status,'budget',e.budget,'round',e.round_id,
   'invite',case when e.budget is not null then e.invite_code end,
   'names',coalesce((select jsonb_agg(name order by name,id) from santa.person),'[]'::jsonb),
   'participants',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
     'name',name,'can_view',organizer_access,'id',case when organizer_access then id end)) order by name,id) from santa.person),'[]'::jsonb))
 into result from santa.event e where e.id;
 return result;
end $$;


create or replace function public.santa_close(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; raw text:=p->>'budget'; begin
 perform santa.check_admin(p->>'key');
 select * into e from santa.event where id for update;
 if not found then raise exception 'round_changed'; end if;
 if raw is not null and raw is distinct from e.budget::text then raise exception 'budget_locked'; end if;
 if e.status<>'open' then return jsonb_build_object('status',e.status); end if;
 if e.budget is null then raise exception 'budget_required'; end if;
 if (select count(*) from santa.person)<2 then raise exception 'need_two'; end if;
 update santa.event set status='closed' where id;
 return jsonb_build_object('status','closed');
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
 update santa.event set status='open',budget=null,invite_code=null,invite_hash=santa.hash(gen_random_uuid()::text),round_id=gen_random_uuid() where id returning round_id into new_round;
 return jsonb_build_object('status','open','round',new_round);
end $$;

create or replace function public.santa_login(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare
 setting santa.login_config;
 supplied text:=p->>'password';
 issued text;
 now_at timestamptz:=clock_timestamp();
 tries integer;
 first_at timestamptz;
begin
 select * into setting from santa.login_config where id for update;
 if not found then return jsonb_build_object('error','login_unavailable'); end if;
 now_at:=clock_timestamp();
 if setting.locked_until>now_at then
   return jsonb_build_object('error','rate_limited');
 end if;
 if supplied is null or octet_length(supplied) not between 1 and 72
   or extensions.crypt(supplied,setting.password_hash) is distinct from setting.password_hash then
   if setting.first_failed>now_at-interval '10 minutes' and setting.locked_until is null then
     tries:=setting.failed+1; first_at:=setting.first_failed;
   else
     tries:=1; first_at:=now_at;
   end if;
   update santa.login_config set failed=tries,first_failed=first_at,
     locked_until=case when tries>=5 then now_at+interval '10 minutes' else null end where id;
   return jsonb_build_object('error',case when tries>=5 then 'rate_limited' else 'bad_password' end);
 end if;
 update santa.login_config set failed=0,first_failed=null,locked_until=null where id;
 delete from santa.login_session where expires_at<=now_at;
 issued:=gen_random_uuid()::text;
 insert into santa.login_session(key_hash,expires_at) values(santa.hash(issued),now_at+interval '8 hours');
 return jsonb_build_object('token',issued,'invite',(select e.invite_code from santa.event e where e.id and e.budget is not null));
end $$;


revoke all on function public.santa_budget(jsonb) from public,anon,authenticated;
grant execute on function public.santa_budget(jsonb) to anon;
commit;
