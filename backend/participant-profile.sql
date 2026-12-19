begin;
alter table santa.person
  add column if not exists interests text check(length(interests) between 1 and 500),
  add column if not exists telegram text check(telegram ~ '^https://t[.]me/[A-Za-z0-9_]{1,64}$'),
  add column if not exists portrait_jpeg bytea check(octet_length(portrait_jpeg) between 4 and 147456);

create or replace function public.santa_join(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare
 e santa.event; k text:=p->>'key'; n text:=btrim(p->>'name'); w text:=btrim(p->>'wishes'); a text:=btrim(coalesce(p->>'avoid',''));
 i text:=nullif(btrim(p->>'interests'),''); t text:=nullif(btrim(p->>'telegram'),''); image_text text:=nullif(p->>'portrait',''); image_bytes bytea;
begin
 select * into e from santa.event where invite_hash=santa.hash(p->>'invite') for update;
 if not found then raise exception 'invalid_key'; end if;
 if k is null or k !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' then raise exception 'invalid_key'; end if;
 if exists(select 1 from santa.person where key_hash=santa.hash(k)) then return jsonb_build_object('saved',true); end if;
 if e.status<>'open' then raise exception 'closed'; end if;
 if n is null or w is null or length(n) not between 2 and 80 or length(w) not between 1 and 800 or length(a)>400 then raise exception 'invalid_form'; end if;
 -- Preserve compatibility with an old form already open in a browser during deployment.
 if p->>'profile'='1' or p ?| array['interests','telegram','portrait'] then
  if n !~ '[^[:space:]]+[[:space:]]+[^[:space:]]' or i is null or length(i)>500 then raise exception 'invalid_form'; end if;
  if t is not null and t !~ '^https://t[.]me/[A-Za-z0-9_]{1,64}$' then raise exception 'invalid_telegram'; end if;
  if image_text is not null then
   if length(image_text)>196608 or length(image_text)%4<>0 or image_text !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'invalid_portrait'; end if;
   begin image_bytes:=decode(image_text,'base64');
   exception when invalid_parameter_value then raise exception 'invalid_portrait'; end;
   if octet_length(image_bytes)<4 or octet_length(image_bytes)>147456 or
      substring(image_bytes from 1 for 3)<>decode('ffd8ff','hex') or
      substring(image_bytes from octet_length(image_bytes)-1 for 2)<>decode('ffd9','hex') then raise exception 'invalid_portrait'; end if;
  end if;
 end if;
 if (select count(*) from santa.person)>=250 then raise exception 'capacity'; end if;
 insert into santa.person(key_hash,name,wishes,avoid,interests,telegram,portrait_jpeg)
 values(santa.hash(k),n,w,a,i,t,image_bytes);
 return jsonb_build_object('saved',true);
end $$;

create or replace function public.santa_me(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare result jsonb; begin
 select jsonb_build_object('name',x.name,'status',e.status,'budget',e.budget,'recipient',
  case when y.id is not null then jsonb_strip_nulls(jsonb_build_object('name',y.name,'wishes',y.wishes,'avoid',y.avoid,
    'interests',y.interests,'telegram',y.telegram,'portrait',case when y.portrait_jpeg is not null
      then replace(encode(y.portrait_jpeg,'base64'),chr(10),'') else null end)) else null end)
 into result from santa.person x cross join santa.event e
 left join santa.person y on e.status='drawn' and p->>'summary' is distinct from 'true' and y.id=x.recipient
 where x.key_hash=santa.hash(p->>'key');
 if not found then raise exception 'invalid_key'; end if;
 return result;
end $$;
commit;
