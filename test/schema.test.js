import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

test('closed envelopes: whole flow with three participants and role isolation', async () => {
 const db=new PGlite(); try {
 await db.exec('create role anon; create role authenticated;');
 await db.exec(await readFile(new URL('../backend/schema.sql',import.meta.url),'utf8').catch(()=> ''));
 const admin=randomUUID(), invite=randomUUID(), a=randomUUID(), b=randomUUID(), c=randomUUID();
 const q=async(sql,params=[]) => (await db.query(sql,params)).rows[0]?.v;
 await q("insert into santa.event(id,invite_hash,admin_hash) values(true,santa.hash($1),santa.hash($2))",[invite,admin]);
 await db.exec('set role anon');
 await assert.rejects(q('select count(*) from santa.person'), /permission denied/);
 await assert.rejects(q("select santa.hash($1)",[admin]), /permission denied/);
 const rpc=(name,value)=>q('select public.santa_'+name+'($1::jsonb) as v',[JSON.stringify(value)]);
 await assert.rejects(rpc('admin',{key:invite}),/invalid_key/);
 await assert.rejects(rpc('info',{invite:a}),/invalid_key/);
 await assert.rejects(rpc('join',{invite,key:a,name:'',wishes:'a'}),/invalid_form/);
 await assert.rejects(rpc('draw',{key:admin}),/close_first/);
 for (const [key,name] of [[a,'Миша'],[b,'Варя'],[c,'Ира']]) {
   await rpc('join',{invite,key,name,wishes:'Книга: '+name});
 }
 await rpc('join',{invite,key:a,name:'Миша',wishes:'Повтор запроса'});
 assert.equal((await rpc('admin',{key:admin})).names.length,3);
 assert.equal((await rpc('me',{key:a})).recipient,null);
 await rpc('close',{key:admin,budget:700});
 await assert.rejects(rpc('join',{invite,key:randomUUID(),name:'Дима',wishes:'чай'}),/closed/);
 await assert.rejects(rpc('draw',{key:a}),/invalid_key/);
 await rpc('draw',{key:admin});
 const results=await Promise.all([a,b,c].map(key=>rpc('me',{key})));
 assert.equal(new Set(results.map(r=>r.recipient.name)).size,3);
 for (const r of results) {
   assert.notEqual(r.name,r.recipient.name);
   assert.equal(r.recipient.wishes,'Книга: '+r.recipient.name);
   assert.deepEqual(Object.keys(r.recipient).sort(),['avoid','name','wishes']);
   assert.equal(r.budget,700);
 }
 await rpc('draw',{key:admin});
 assert.deepEqual(await Promise.all([a,b,c].map(key=>rpc('me',{key}))),results);
 assert.equal('pairs' in await rpc('admin',{key:admin}),false);
 } finally {await db.close()}
});
