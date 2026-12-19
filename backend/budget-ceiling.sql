begin;
create or replace function public.santa_budget(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; raw text:=p->>'budget_max'; ceiling integer; selected_code uuid; begin
 perform santa.check_admin(p->>'key');
 select * into e from santa.event where id for update;
 if not found or e.round_id::text is distinct from p->>'round' then raise exception 'round_changed'; end if;
 if e.budget is not null or e.status<>'open' then raise exception 'budget_locked'; end if;
 if raw is null or raw !~ '^[0-9]{1,6}$' then raise exception 'invalid_budget'; end if;
 ceiling:=raw::integer;
 if ceiling not between 1 and 100000 then raise exception 'invalid_budget'; end if;
 selected_code:=coalesce(e.invite_code,gen_random_uuid());
 update santa.event set budget=ceiling,budget_min=null,invite_code=selected_code,invite_hash=santa.hash(selected_code::text) where id;
 return jsonb_build_object('budget',ceiling,'invite',selected_code);
end $$;

commit;
