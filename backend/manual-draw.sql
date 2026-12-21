begin;
alter table santa.login_config add column manual_password_hash text;
alter table santa.login_session add column manual boolean not null default false;
alter table santa.event add column manual_published_round uuid;

create or replace function santa.check_admin(key text) returns void language plpgsql set search_path=pg_catalog
as $$ begin
 if not exists(select 1 from santa.event where admin_hash=santa.hash(key))
    and not exists(select 1 from santa.login_session where key_hash=santa.hash(key) and not manual and expires_at>statement_timestamp())
 then raise exception 'invalid_key'; end if;
end $$;

create or replace function public.santa_login(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare
 setting santa.login_config;
 supplied text:=p->>'password';
 issued text;
 now_at timestamptz:=clock_timestamp();
 tries integer;
 normal_ok boolean:=false;
 manual_ok boolean:=false;
 first_at timestamptz;
begin
 select * into setting from santa.login_config where id for update;
 if not found then return jsonb_build_object('error','login_unavailable'); end if;
 now_at:=clock_timestamp();
 if setting.locked_until>now_at then
   return jsonb_build_object('error','rate_limited');
 end if;
 if supplied is not null and octet_length(supplied) between 1 and 72 then
   normal_ok:=extensions.crypt(supplied,setting.password_hash) is not distinct from setting.password_hash;
   manual_ok:=setting.manual_password_hash is not null and
     extensions.crypt(supplied,setting.manual_password_hash) is not distinct from setting.manual_password_hash;
 end if;
 if not normal_ok and not manual_ok then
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
 insert into santa.login_session(key_hash,expires_at,manual) values(santa.hash(issued),now_at+interval '8 hours',not normal_ok);
 if not normal_ok then return jsonb_build_object('token',issued,'mode','manual'); end if;
 return jsonb_build_object('token',issued,'invite',(select e.invite_code from santa.event e where e.id and e.budget is not null));
end $$;

create function santa.check_manual(key text) returns void language plpgsql stable set search_path=pg_catalog
as $$ begin
 if not exists(select 1 from santa.login_session where key_hash=santa.hash(key)
   and manual and expires_at>statement_timestamp()) then raise exception 'invalid_key'; end if;
end $$;

create function public.santa_manual(p jsonb) returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $$ declare e santa.event; people jsonb; begin
 perform santa.check_manual(p->>'key');
 select * into e from santa.event where id;
 if e.status<>'drawn' or e.manual_published_round=e.round_id then
   select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
     'id',id,'name',name,'recipient',case when e.status='drawn' then recipient end
   )) order by name,id),'[]'::jsonb) into people from santa.person;
 end if;
 return jsonb_build_object('status',e.status,'round',e.round_id,'participants',coalesce(people,'[]'::jsonb));
end $$;

create function public.santa_manual_draw(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare
 e santa.event; choices jsonb:=p->'assignments'; all_ids uuid[];
 selected_givers uuid[]:=array[]::uuid[]; selected_recipients uuid[]:=array[]::uuid[];
 givers uuid[]; recipients uuid[]; g uuid; t uuid; item record; i integer; j integer; n integer;
begin
 perform santa.check_manual(p->>'key');
 select * into e from santa.event where id for update;
 if not found or e.round_id::text is distinct from (p->>'round') then raise exception 'round_changed'; end if;
 if e.status='drawn' then raise exception 'already_drawn'; end if;
 if e.status<>'closed' then raise exception 'close_first'; end if;
 select array_agg(id order by gen_random_uuid()) into all_ids from santa.person;
 if coalesce(cardinality(all_ids),0)<2 then raise exception 'need_two'; end if;
 if jsonb_typeof(choices) is distinct from 'object' or octet_length(choices::text)>25000 then raise exception 'invalid_assignment'; end if;
 for item in select key,value from jsonb_each_text(choices) loop
   if item.key !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' or item.value is null
      or item.value !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then raise exception 'invalid_assignment'; end if;
   g:=item.key::uuid; t:=item.value::uuid;
   if g=t or not (g=any(all_ids)) or not (t=any(all_ids)) or t=any(selected_recipients) then raise exception 'invalid_assignment'; end if;
   selected_givers:=array_append(selected_givers,g);
   selected_recipients:=array_append(selected_recipients,t);
 end loop;
 if cardinality(selected_givers)=0 then
   givers:=all_ids; recipients:=all_ids[2:cardinality(all_ids)] || all_ids[1];
 else
   select array(select x from unnest(all_ids) x where not (x=any(selected_givers))) into givers;
   select array(select x from unnest(all_ids) x where not (x=any(selected_recipients)) order by gen_random_uuid()) into recipients;
   n:=cardinality(givers);
   for i in 1..n loop
     if givers[i]=recipients[i] then
       if n=1 then raise exception 'manual_impossible'; end if;
       j:=i%n+1;
       t:=recipients[i]; recipients[i]:=recipients[j]; recipients[j]:=t;
     end if;
   end loop;
 end if;
 givers:=selected_givers || givers; recipients:=selected_recipients || recipients;
 update santa.person x set recipient=pair.to_id from unnest(givers,recipients) as pair(from_id,to_id) where x.id=pair.from_id;
 update santa.event set status='drawn',manual_published_round=e.round_id where id;
 return jsonb_build_object('status','drawn');
end $$;

revoke all on function santa.check_manual(text),public.santa_manual(jsonb),public.santa_manual_draw(jsonb) from public,anon,authenticated;
grant execute on function public.santa_manual(jsonb),public.santa_manual_draw(jsonb) to anon;
commit;
