import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';

test('password sessions and existing admin links work without exposing participant data',async()=>{
 const db=new PGlite({extensions:{pgcrypto}});
 try{
  await db.exec('create role anon; create role authenticated;');
  await db.exec(await readFile(new URL('../backend/schema.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../backend/organizer-password.sql',import.meta.url),'utf8'));
  const password=randomUUID(),invite=randomUUID(),oldAdmin=randomUUID();
  await db.query('insert into santa.event(invite_hash,admin_hash) values(santa.hash($1),santa.hash($2))',[invite,oldAdmin]);
  await db.query("insert into santa.login_config(password_hash,invite) values(extensions.crypt($1,extensions.gen_salt('bf',4)),$2)",[password,invite]);
  const rpc=async(name,value)=>(await db.query('select public.santa_'+name+'($1::jsonb) as v',[JSON.stringify(value)])).rows[0].v;
  await db.exec('set role anon');
  assert.equal((await rpc('admin',{key:oldAdmin})).status,'open');
  await assert.rejects(db.exec('select * from santa.login_config'),/permission denied/);
  const group = await rpc('login',{password});
  assert.equal(group.invite,invite);
  assert.match(group.token,/^[0-9a-f-]{36}$/u);
  assert.equal((await rpc('admin',{key:group.token})).status,'open');
  assert.deepEqual(await rpc('logout',{key:group.token}),{ok:true});
  await assert.rejects(rpc('admin',{key:group.token}),/invalid_key/);
  assert.equal((await rpc('admin',{key:oldAdmin})).status,'open');
  for(let i=0;i<4;i++)assert.deepEqual(await rpc('login',{password:'deliberately wrong'}),{error:'bad_password'});
  assert.equal((await rpc('login',{password:'deliberately wrong'})).error,'rate_limited');
  assert.equal((await rpc('login',{password})).error,'rate_limited');
  assert.equal((await rpc('info',{invite})).status,'open');
 } finally {await db.close()}
});
