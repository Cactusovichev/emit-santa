begin;
create or replace function public.santa_reset(p jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$ declare e santa.event; new_round uuid; selected_ids uuid[]; begin
 perform santa.check_admin(p->>'key');
 if p->>'confirm' is distinct from 'СБРОСИТЬ' then raise exception 'invalid_confirmation'; end if;
 select * into e from santa.event where id for update;
 select coalesce(array_agg(id), ARRAY[]::uuid[]) into selected_ids from santa.person;
 if not found or e.round_id::text is distinct from (p->>'round') or e.status is distinct from (p->>'status')
    or cardinality(selected_ids)::text is distinct from (p->>'count') then
   raise exception 'round_changed';
 end if;
 delete from santa.person where id = any(selected_ids);
 update santa.event set status='open',budget=null,round_id=gen_random_uuid() where id returning round_id into new_round;
 return jsonb_build_object('status','open','round',new_round);
end $$;
commit;
