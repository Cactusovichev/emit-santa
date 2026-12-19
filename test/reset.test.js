import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as uid} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
test('confirmed admin reset invalidates only the round, not access links', async()=>{
 const db=new PGlite({extensions:{pgcrypto}});
 try {
  await db.exec('create role anon; create role authenticated;');
  for(const file of ['schema.sql','organizer-password.sql','reset-round.sql','reset-round-scope.sql']){
   await db.exec(await readFile(new URL('../backend/'+file,import.meta.url),'utf8'));
  }
  const invite=uid(),admin=uid(),a=uid(),b=uid(),password=uid();
  await db.query('insert into santa.event(invite_hash,admin_hash) values(santa.hash($1),santa.hash($2))',[invite,admin]);
  await db.query("insert into santa.login_config(password_hash,invite) values(extensions.crypt($1,extensions.gen_salt('bf',4)),$2)",[password,invite]);
  await db.exec('set role anon');
  const rpc=async(name,p)=>(await db.query('select public.santa_'+name+'($1::jsonb) v',[JSON.stringify(p)])).rows[0].v;
  const join=(key,name)=>rpc('join',{invite,key,name,wishes:name+' хочет чай'});
  await join(a,'QA Север');await join(b,'QA Юг');
  await rpc('close',{key:admin,budget:700});await rpc('draw',{key:admin});
  const old=await rpc('admin',{key:admin}), session=await rpc('login',{password});
  assert.match(old.round,/^[a-f0-9-]{36}$/u);
  const p={key:session.token,confirm:'СБРОСИТЬ', round:old.round,status:old.status,count:2};
  await assert.rejects(rpc('reset',{...p,key:a}),/invalid_key/);
  await assert.rejects(rpc('reset',{...p,confirm:''}),/invalid_confirmation/);
  await assert.rejects(rpc('reset',{...p,count:1}),/round_changed/);
  assert.equal((await rpc('me',{key:a})).recipient.name,'QA Юг');
  assert.equal((await rpc('reset',p)).status,'open');
  const again=await rpc('admin',{key:admin});
  assert.equal(again.budget,null);assert.deepEqual(again.names,[]);assert.notEqual(again.round,old.round);
  await assert.rejects(rpc('me',{key:a}),/invalid_key/);
  assert.equal((await rpc('info',{invite})).status,'open');
  await join(uid(),'QA Новый');
  await assert.rejects(rpc('reset',p),/round_changed/);
  assert.equal((await rpc('admin',{key:session.token})).names.length,1);
 } finally{await db.close()}
});
