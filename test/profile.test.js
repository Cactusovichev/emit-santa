import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

test('private profiles are compatible with existing participants and only go to assigned givers', async()=>{
 const db=new PGlite(), admin=randomUUID(),invite=randomUUID(),a=randomUUID(),b=randomUUID();
 const rpc=async(name,p)=>(await db.query('select public.santa_'+name+'($1::jsonb) as v',[JSON.stringify(p)])).rows[0].v;
 try {
  await db.exec('create role anon; create role authenticated;');
  await db.exec(await readFile(new URL('../backend/schema.sql',import.meta.url),'utf8'));
  await db.query('insert into santa.event(invite_hash,admin_hash) values(santa.hash($1),santa.hash($2))',[invite,admin]);
  await db.exec('set role anon');
  await rpc('join',{invite,key:a,name:'Старый псевдоним',wishes:'Книга'});
  await db.exec('reset role');
  await db.exec(await readFile(new URL('../backend/participant-profile.sql',import.meta.url),'utf8'));
  await db.exec('set role anon');
  const person={invite,key:b,profile:1,name:'Анна Смирнова',wishes:'Альбом',interests:'Фото',telegram:'https://t.me/emit_demo',portrait:''};
  await assert.rejects(rpc('join',{...person,name:'Анна'}),/invalid_form/);
  await assert.rejects(rpc('join',{...person,interests:''}),/invalid_form/);
  await assert.rejects(rpc('join',{...person,telegram:'https://t.me.example/emit_demo'}),/invalid_telegram/);
  await assert.rejects(rpc('join',{...person,portrait:'SGVsbG8='}),/invalid_portrait/);
  await rpc('join',person);
  assert.equal((await rpc('me',{key:a})).recipient,null);
  assert.equal((await rpc('me',{key:b})).recipient,null);
  assert.equal(JSON.stringify(await rpc('info',{invite})).includes('emit_demo'),false);
  assert.equal(JSON.stringify(await rpc('admin',{key:admin})).includes('emit_demo'),false);
  await assert.rejects(db.query('select telegram from santa.person'),/permission denied/);
  await rpc('close',{key:admin});
  await rpc('draw',{key:admin});
  const newProfile=(await rpc('me',{key:a})).recipient;
  assert.equal(newProfile.telegram,person.telegram);
  assert.equal(newProfile.interests,'Фото');
  assert.equal('portrait' in newProfile,false);
  assert.deepEqual((await rpc('me',{key:b})).recipient,{name:'Старый псевдоним',wishes:'Книга',avoid:''});
  assert.equal((await rpc('me',{key:a,summary:true})).recipient,null);
  await assert.rejects(rpc('me',{key:invite}),/invalid_key/);
 } finally {await db.close();}
});

test('new registrations require a personal Telegram username and old channels are never shown as contacts', async()=>{
 const db=new PGlite(), admin=randomUUID(),invite=randomUUID(),a=randomUUID(),b=randomUUID();
 const rpc=async(name,p)=>(await db.query('select public.santa_'+name+'($1::jsonb) as v',[JSON.stringify(p)])).rows[0].v;
 try {
  await db.exec('create role anon; create role authenticated;');
  for(const name of ['schema','participant-profile'])await db.exec(await readFile(new URL('../backend/'+name+'.sql',import.meta.url),'utf8'));
  await db.query('insert into santa.event(invite_hash,admin_hash) values(santa.hash($1),santa.hash($2))',[invite,admin]);
  await db.exec('set role anon');
  await rpc('join',{invite,key:a,profile:1,name:'Вася Зимин',interests:'Лыжи',wishes:'Книга',telegram:'https://t.me/old_channel'});
  await db.exec('reset role');
  await db.exec(await readFile(new URL('../backend/participant-telegram.sql',import.meta.url),'utf8'));
  await db.exec('set role anon');
  const person={invite,key:b,profile:2,name:'Анна Смирнова',wishes:'Альбом',interests:'Фото'};
  await assert.rejects(rpc('join',person),/invalid_telegram/);
  await assert.rejects(rpc('join',{...person,telegram_username:'https://t.me/a_channel'}),/invalid_telegram/);
  await assert.rejects(rpc('join',{...person,telegram_username:'+79991234567'}),/invalid_telegram/);
  await rpc('join',{...person,telegram_username:'@Anna_test'});
  assert.equal((await rpc('me',{key:a})).recipient,null);
  assert.equal(JSON.stringify(await rpc('admin',{key:admin})).includes('Anna_test'),false);
  await rpc('close',{key:admin});
  await rpc('draw',{key:admin});
  assert.equal((await rpc('me',{key:a})).recipient.telegram_username,'Anna_test');
  const old=(await rpc('me',{key:b})).recipient;
  assert.equal(old.name,'Вася Зимин');
  assert.equal('telegram_username' in old,false);
  assert.equal('telegram' in old,false);
 } finally {await db.close();}
});
