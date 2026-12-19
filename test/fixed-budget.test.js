import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';

test('registration requires a fixed budget and reset retires the invitation',async()=>{
 const db=new PGlite({extensions:{pgcrypto}}), admin=randomUUID(),invite=randomUUID(),password=randomUUID(),a=randomUUID(),b=randomUUID();
 const rpc=async(name,p)=>(await db.query('select public.santa_'+name+'($1::jsonb) as v',[JSON.stringify(p)])).rows[0].v;
 try {
  await db.exec('create role anon; create role authenticated;');
  for(const name of ['schema','organizer-password','reset-round','reset-round-scope','participant-profile','participant-telegram','organizer-profiles'])
   await db.exec(await readFile(new URL('../backend/'+name+'.sql',import.meta.url),'utf8'));
  await db.query('insert into santa.event(invite_hash,admin_hash) values(santa.hash($1),santa.hash($2))',[invite,admin]);
  await db.query("insert into santa.login_config(password_hash,invite) values(extensions.crypt($1,extensions.gen_salt('bf',4)),$2)",[password,invite]);
  await db.exec(await readFile(new URL('../backend/fixed-budget.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../backend/budget-range.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../backend/budget-ceiling.sql',import.meta.url),'utf8'));
  await db.exec('set role anon');
  const login=await rpc('login',{password});
  assert.equal(login.invite,null);
  const state=await rpc('admin',{key:admin}), {round}=state;
  assert.equal(state.invite,null);
  await assert.rejects(rpc('info',{invite}),/budget_required/);
  const entry={invite,key:a,name:'Анна Смирнова',wishes:'Альбом',interests:'Фото',telegram_username:'Annatest'};
  await assert.rejects(rpc('join',entry),/budget_required/);
  await assert.rejects(rpc('budget',{key:a,round,budget_max:700}),/invalid_key/);
  await assert.rejects(rpc('budget',{key:login.token,round,budget_max:0}),/invalid_budget/);
  await assert.rejects(rpc('budget',{key:admin,round,budget_max:0.5}),/invalid_budget/);
  await assert.rejects(rpc('budget',{key:admin,round}),/invalid_budget/);
  assert.deepEqual(await rpc('budget',{key:login.token,round,budget_max:700}),{budget:700,invite});
  assert.equal((await rpc('admin',{key:admin})).invite,invite);
  assert.equal((await rpc('info',{invite})).budget,700);
  await assert.rejects(rpc('budget',{key:admin,round,budget_max:900}),/budget_locked/);
  await rpc('join',entry);
  await rpc('join',{...entry,key:b,name:'Борис Снегин',telegram_username:'Boristest'});
  await assert.rejects(rpc('close',{key:admin,budget:900}),/budget_locked/);
  await rpc('close',{key:admin});
  await rpc('draw',{key:admin});
  assert.equal((await rpc('me',{key:a})).budget,700);
  await db.exec('reset role');
  assert.equal((await db.query('select budget_min from santa.event')).rows[0].budget_min,null);
  await db.exec('set role anon');
  await assert.rejects(rpc('budget',{key:admin,round,budget_max:900}),/budget_locked/);
  await rpc('reset',{key:login.token,confirm:'СБРОСИТЬ',round,status:'drawn',count:2});
  const newState=await rpc('admin',{key:admin});
  assert.notEqual(newState.round,round);
  assert.equal(newState.budget,null);assert.equal(newState.budget_min,null);assert.equal(newState.invite,null);
  await assert.rejects(rpc('info',{invite}),/invalid_key/);
  await assert.rejects(rpc('budget',{key:admin,round,budget_max:900}),/round_changed/);
  const next=await rpc('budget',{key:admin,round:newState.round,budget_max:900});
  assert.notEqual(next.invite,invite);
  assert.equal((await rpc('info',{invite:next.invite})).budget,900);
  assert.equal((await rpc('info',{invite:next.invite})).budget_min,900);
 } finally {await db.close();}
});
