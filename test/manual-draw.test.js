import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';

test('scoped manual draw publishes only a valid complete assignment', async()=>{
 const db=new PGlite({extensions:{pgcrypto}});
 try {
  await db.exec('create role anon; create role authenticated;');
  for(const name of ['schema','organizer-password','reset-round','reset-round-scope','participant-profile','participant-telegram','organizer-profiles','fixed-budget','budget-range','budget-ceiling'])
   await db.exec(await readFile(new URL('../backend/'+name+'.sql',import.meta.url),'utf8'));
  const rpc=async(name,p)=>{
   await db.exec('set role anon');
   try{return (await db.query('select public.santa_'+name+'($1::jsonb) v',[JSON.stringify(p)])).rows[0].v}
   finally{await db.exec('reset role')}
  };
  const invite=randomUUID(),admin=randomUUID(),password=randomUUID(),manualPassword=randomUUID();
  await db.query("insert into santa.event(invite_hash,admin_hash,budget,invite_code) values(santa.hash($1),santa.hash($2),700,$1::uuid)",[invite,admin]);
  await db.query("insert into santa.login_config(password_hash,invite) values(extensions.crypt($1,extensions.gen_salt('bf',4)),$2)",[password,invite]);
  const old=(await rpc('login',{password})).token;
  await db.exec(await readFile(new URL('../backend/manual-draw.sql',import.meta.url),'utf8'));
  assert.equal((await rpc('admin',{key:old})).status,'open');
  await db.query("update santa.login_config set manual_password_hash=extensions.crypt($1,extensions.gen_salt('bf',4)) where id",[manualPassword]);
  const people=Array.from({length:4},()=>({id:randomUUID(),token:randomUUID()})); 
  for(const p of people)await db.query("insert into santa.person(id,key_hash,name,wishes) values($1,santa.hash($2),'Тестовый Участник','Чай')",[p.id,p.token]);
  const [a,b,c]=people.map(p=>p.id);
  const login=await rpc('login',{password:manualPassword}), key=login.token;
  assert.equal(login.mode,'manual');assert.equal(login.invite,undefined);
  await db.exec(await readFile(new URL('../backend/full-manual-access.sql',import.meta.url),'utf8'));
  assert.equal((await rpc('admin',{key})).status,'open');
  assert.equal((await rpc('admin',{key})).invite,invite);
  await assert.rejects(rpc('manual',{key:old}),/invalid_key/);
  const state=await rpc('manual',{key});
  assert.equal(state.participants.length,4);
  assert.deepEqual(Object.keys(state.participants[0]).sort(),['id','name']);
  const draw=(assignments,round=state.round)=>rpc('manual_draw',{key,round,assignments});
  await assert.rejects(draw({[a]:b}),/close_first/);
  const draft=(assignments,version=0,who=key,round=state.round)=>rpc('manual_save',{key:who,round,version,assignments});
  const publish=(version,who=key)=>rpc('manual_publish',{key:who,round:state.round,version});
  // The new client starts saving while enrollment is still open.
  const migration=await readFile(new URL('../backend/shared-manual-draft.sql',import.meta.url),'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(migration) await db.exec(migration);
  assert.equal((await rpc('manual',{key})).draft_version,0);
  await assert.rejects(draft({[a]:b},0,old),/invalid_key/);
  await assert.rejects(draft({[a]:a}),/invalid_assignment/);
  await assert.rejects(draft({[a]:b,[c]:b}),/invalid_assignment/);
  await assert.rejects(draft({[a]:b},0,key,randomUUID()),/round_changed/);
  assert.equal((await draft({[a]:b})).draft_version,1);
  const second=(await rpc('login',{password:manualPassword})).token;
  assert.deepEqual((await rpc('manual',{key:second})).assignments,{[a]:b});
  await assert.rejects(draft({},0,second),/draft_conflict/);
  await assert.rejects(publish(1),/close_first/);
  assert.equal((await rpc('me',{key:people[0].token})).recipient,null);
  assert.equal(Object.hasOwn(await rpc('admin',{key:old}),'assignments'),false);
  assert.equal((await rpc('close',{key})).status,'closed');
  await assert.rejects(draw({[a]:b}),/draft_conflict/);
  await assert.rejects(draft({[a]:randomUUID()},1),/invalid_assignment/);
  await assert.rejects(draw({[a]:b},randomUUID()),/round_changed/);
  assert.equal((await draft({[a]:b,[b]:c,[c]:a},1)).draft_version,2);
  await assert.rejects(publish(2),/manual_impossible/);
  assert.equal((await draft({[a]:b},2)).draft_version,3);
  assert.equal((await rpc('me',{key:people[0].token})).recipient,null);
  await assert.rejects(publish(0,second),/draft_conflict/);
  assert.equal((await publish(3,second)).status,'drawn');
  const results=(await db.query('select id, recipient from santa.person')).rows;
  assert.equal(results.find(p=>p.id===a).recipient,b);
  assert.equal(new Set(results.map(p=>p.recipient)).size,4);
  assert.ok(results.every(p=>p.id!==p.recipient));
  await assert.rejects(draw({[a]:c}),/already_drawn/);
  assert.equal(Object.hasOwn(await rpc('manual',{key}),'assignments'),false);
  const reset=await rpc('reset',{key,confirm:'СБРОСИТЬ',round:state.round,status:'drawn',count:4});
  assert.notEqual(reset.round,state.round);
  assert.deepEqual((await rpc('manual',{key})).assignments,{});
  assert.equal((await rpc('manual',{key})).draft_version,0);
  await rpc('logout',{key});
  await assert.rejects(rpc('manual',{key}),/invalid_key/);
 }finally{await db.close()}
});
