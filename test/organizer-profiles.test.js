import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';

test('organizer review requires organizer access and the participant’s own consent',async()=>{
 const db=new PGlite({extensions:{pgcrypto}}), admin=randomUUID(),invite=randomUUID(),oldKey=randomUUID(),newKey=randomUUID(),oldId=randomUUID();
 const rpc=async(name,p)=>(await db.query('select public.santa_'+name+'($1::jsonb) as v',[JSON.stringify(p)])).rows[0].v;
 try {
  await db.exec('create role anon; create role authenticated;');
  for(const name of ['schema','organizer-password','reset-round','reset-round-scope','participant-profile','participant-telegram'])
   await db.exec(await readFile(new URL('../backend/'+name+'.sql',import.meta.url),'utf8'));
  await db.query('insert into santa.event(invite_hash,admin_hash) values(santa.hash($1),santa.hash($2))',[invite,admin]);
  await db.query("insert into santa.person(id,key_hash,name,wishes,interests,telegram_username) values($1,santa.hash($2),'Старая анкета','Книга','Лыжи','oldperson')",[oldId,oldKey]);
  await db.exec(await readFile(new URL('../backend/organizer-profiles.sql',import.meta.url),'utf8'));
  await db.exec('set role anon');
  await rpc('join',{invite,key:newKey,name:'Анна Смирнова',wishes:'Альбом',interests:'Фото',telegram_username:'Annatest',organizer_access:true});
  const list=(await rpc('admin',{key:admin})).participants;
  assert.deepEqual(list.find(v=>v.name==='Старая анкета'),{name:'Старая анкета',can_view:false});
  assert.equal((await rpc('me',{key:oldKey})).organizer_access,false);
  const newId=list.find(v=>v.name==='Анна Смирнова').id;
  await assert.rejects(rpc('profile',{key:invite,id:newId}),/invalid_key/);
  await assert.rejects(rpc('profile',{key:oldKey,id:newId}),/invalid_key/);
  await assert.rejects(rpc('profile',{key:admin,id:oldId}),/profile_unavailable/);
  assert.deepEqual(await rpc('profile',{key:admin,id:newId}),{name:'Анна Смирнова',interests:'Фото',wishes:'Альбом',avoid:'',telegram_username:'Annatest'});
  await assert.rejects(rpc('consent',{key:invite,allow:true}),/invalid_key/);
  await assert.rejects(rpc('consent',{key:oldKey,allow:'true'}),/invalid_confirmation/);
  assert.equal((await rpc('me',{key:oldKey})).organizer_access,false);
  await rpc('consent',{key:oldKey,allow:true});
  assert.equal((await rpc('me',{key:oldKey})).organizer_access,true);
  assert.equal((await rpc('admin',{key:admin})).participants.find(v=>v.name==='Старая анкета').id,oldId);
  assert.equal((await rpc('profile',{key:admin,id:oldId})).wishes,'Книга');
  assert.equal((await rpc('me',{key:newKey})).recipient,null);
 } finally {await db.close();}
});
