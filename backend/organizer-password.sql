begin;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table santa.login_config (
 id boolean primary key default true check(id),
 password_hash text not null,
 invite uuid not null,
 failed smallint not null default 0,
 first_failed timestamptz,
 locked_until timestamptz
);
create table santa.login_session (
 key_hash bytea primary key,
 expires_at timestamptz not null
);
alter table santa.login_config enable row level security;
alter table santa.login_session enable row level security;
revoke all on santa.login_config,santa.login_session from public,anon,authenticated;

create or replace function santa.check_admin(key text) returns void language plpgsql set search_path=pg_catalog
as $$ begin
 if not exists(select 1 from santa.event where admin_hash=santa.hash(key))
    and not exists(select 1 from santa.login_session where key_hash=santa.hash(key) and expires_at>statement_timestamp())
 then raise exception 'invalid_key'; end if;
end $$;

create function public.santa_login(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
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
 return jsonb_build_object('token',issued,'invite',setting.invite);
end $$;

create function public.santa_logout(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ begin
 delete from santa.login_session where key_hash=santa.hash(p->>'key');
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.santa_login(jsonb),public.santa_logout(jsonb) from public,anon,authenticated;
grant execute on function public.santa_login(jsonb),public.santa_logout(jsonb) to anon;
commit;
