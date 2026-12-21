begin;
-- Both password-based organizer modes have the shared organizer capabilities.
-- The manual-draw endpoints still require the special session mode.
create or replace function santa.check_admin(key text) returns void language plpgsql set search_path=pg_catalog
as $$ begin
 if not exists(select 1 from santa.event where admin_hash=santa.hash(key))
    and not exists(select 1 from santa.login_session where key_hash=santa.hash(key) and expires_at>statement_timestamp())
 then raise exception 'invalid_key'; end if;
end $$;
commit;
