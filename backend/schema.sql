begin;
create schema santa;
revoke all on schema santa from public, anon, authenticated;
create table santa.event (
 id boolean primary key default true check(id),
 invite_hash bytea not null, admin_hash bytea not null,
 status text not null default 'open' check(status in ('open','closed','drawn')),
 budget integer check(budget between 1 and 100000)
);
create table santa.person (
 id uuid primary key default gen_random_uuid(),
 key_hash bytea not null unique,
 name text not null check(length(name) between 2 and 80),
 wishes text not null check(length(wishes) between 1 and 800),
 avoid text not null default '' check(length(avoid) <= 400),
 recipient uuid unique references santa.person(id) check(recipient <> id)
);
alter table santa.event enable row level security;
alter table santa.person enable row level security;
revoke all on all tables in schema santa from public, anon, authenticated;

create function santa.hash(key text) returns bytea language sql immutable strict set search_path=pg_catalog
as $$ select sha256(convert_to(key,'UTF8')); $$;
create function santa.check_admin(key text) returns void language plpgsql set search_path=pg_catalog
as $$ begin
 if not exists(select 1 from santa.event where admin_hash=santa.hash(key)) then raise exception 'invalid_key'; end if;
end $$;

create function public.santa_info(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; begin
 select * into e from santa.event where invite_hash=santa.hash(p->>'invite');
 if not found then raise exception 'invalid_key'; end if;
 return jsonb_build_object('status',e.status,'budget',e.budget);
end $$;

create function public.santa_join(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; k text:=p->>'key'; n text:=btrim(p->>'name'); w text:=btrim(p->>'wishes'); a text:=btrim(coalesce(p->>'avoid','')); begin
 select * into e from santa.event where invite_hash=santa.hash(p->>'invite') for update;
 if not found then raise exception 'invalid_key'; end if;
 if k is null or k !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' then raise exception 'invalid_key'; end if;
 if exists(select 1 from santa.person where key_hash=santa.hash(k)) then return jsonb_build_object('saved',true); end if;
 if e.status<>'open' then raise exception 'closed'; end if;
 if n is null or w is null or length(n) not between 2 and 80 or length(w) not between 1 and 800 or length(a)>400 then raise exception 'invalid_form'; end if;
 if (select count(*) from santa.person)>=250 then raise exception 'capacity'; end if;
 insert into santa.person(key_hash,name,wishes,avoid) values(santa.hash(k),n,w,a);
 return jsonb_build_object('saved',true);
end $$;

create function public.santa_me(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare x santa.person; y santa.person; e santa.event; begin
 select * into x from santa.person where key_hash=santa.hash(p->>'key');
 if not found then raise exception 'invalid_key'; end if;
 select * into e from santa.event;
 if e.status='drawn' then select * into y from santa.person where id=x.recipient; end if;
 return jsonb_build_object('name',x.name,'status',e.status,'budget',e.budget,'recipient',
  case when y.id is not null then jsonb_build_object('name',y.name,'wishes',y.wishes,'avoid',y.avoid) else null end);
end $$;

create function public.santa_admin(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; begin
 perform santa.check_admin(p->>'key');
 select * into e from santa.event;
 return jsonb_build_object('status',e.status,'budget',e.budget,'names',
 coalesce((select jsonb_agg(name order by name) from santa.person),'[]'::jsonb));
end $$;

create function public.santa_close(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; b integer; raw text:=p->>'budget'; begin
 select * into e from santa.event for update;
 perform santa.check_admin(p->>'key');
 if e.status<>'open' then return jsonb_build_object('status',e.status); end if;
 if (select count(*) from santa.person)<2 then raise exception 'need_two'; end if;
 if raw is not null and (raw !~ '^[0-9]{1,6}$' or raw::integer not between 1 and 100000) then raise exception 'invalid_form'; end if;
 b:=raw::integer;
 update santa.event set status='closed',budget=b where id;
 return jsonb_build_object('status','closed');
end $$;

create function public.santa_draw(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; ids uuid[]; i int; n int; begin
 select * into e from santa.event for update;
 perform santa.check_admin(p->>'key');
 if e.status='drawn' then return jsonb_build_object('status','drawn'); end if;
 if e.status<>'closed' then raise exception 'close_first'; end if;
 select array_agg(id order by gen_random_uuid()) into ids from santa.person;
 n:=coalesce(array_length(ids,1),0);
 if n<2 then raise exception 'need_two'; end if;
 for i in 1..n loop
  update santa.person set recipient=ids[(i%n)+1] where id=ids[i];
 end loop;
 update santa.event set status='drawn' where id;
 return jsonb_build_object('status','drawn');
end $$;

revoke all on function public.santa_info(jsonb),public.santa_join(jsonb),public.santa_me(jsonb),
 public.santa_admin(jsonb),public.santa_close(jsonb),public.santa_draw(jsonb) from public,authenticated,anon;
grant execute on function public.santa_info(jsonb),public.santa_join(jsonb),public.santa_me(jsonb),
 public.santa_admin(jsonb),public.santa_close(jsonb),public.santa_draw(jsonb) to anon;
commit;
