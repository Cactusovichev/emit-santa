import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import packagedChromium from '@sparticuz/chromium';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

test('phone browser: complete separate participant and organizer flow', {timeout:30000}, async()=>{
 const db=new PGlite({extensions:{pgcrypto}}), invite=randomUUID(), adminKey=randomUUID(), adminPassword=randomUUID();
 const session=await chromium.launch({executablePath:process.env.CHROMIUM || await packagedChromium.executablePath(), args:['--no-sandbox']});
 const server=createServer(async(req,res)=>{
  try {
   const path=new URL(req.url,'http://localhost').pathname;
   if(path==='/config.js'){res.writeHead(200,{'Content-Type':'text/javascript'});return res.end('export const config={url:location.origin,key:"test"}')}
   const rpc=path.match(/^\/rest\/v1\/rpc\/santa_(info|join|me|admin|close|draw|login|logout|reset|profile|consent)$/);
   if(rpc){
    let body=''; for await(const part of req) body+=part;
    await db.exec('set role anon');
    try{
     const r=await db.query('select public.santa_'+rpc[1]+'($1::jsonb) as v',[JSON.stringify(JSON.parse(body).p)]);
     return res.end(JSON.stringify(r.rows[0].v));
    } catch(e){res.statusCode=400;return res.end(JSON.stringify({message:e.message}))}
   }
   const name=path==='/'?'index.html':path.slice(1);
   const mime={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'};
   const content=await readFile(new URL('../docs/'+name,import.meta.url));
   res.writeHead(200,{'Content-Type':mime[name.split('.').at(-1)]||'application/octet-stream'});res.end(content);
  }catch{res.statusCode=404;res.end('Not found')}
 });
 try {
  await db.exec('create role anon; create role authenticated;');
  await db.exec(await readFile(new URL('../backend/schema.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../backend/organizer-password.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../backend/reset-round.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../backend/reset-round-scope.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../backend/participant-profile.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../backend/participant-telegram.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../backend/organizer-profiles.sql',import.meta.url),'utf8'));
  await db.query("insert into santa.login_config(password_hash,invite) values(extensions.crypt($1,extensions.gen_salt('bf',4)),$2)",[adminPassword,invite]);
  await db.query('insert into santa.event(invite_hash,admin_hash) values(santa.hash($1),santa.hash($2))',[invite,adminKey]);
  const existing=randomUUID();
  await db.query("insert into santa.person(key_hash,name,wishes) values(santa.hash($1),'Старая анкета','Чай')",[existing]);

  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const join=async(name,wishes,photo=false)=>{
   const p=await session.newPage({viewport:{width:375,height:812}});
   p.setDefaultTimeout(5000);await p.goto(origin+'/#join='+invite);
   await p.getByRole('link',{name:/Участвовать/}).click();
   assert.equal(await p.title(),'Тайный Дед Мороз ЭМИТ');
   await p.getByLabel('Имя и фамилия',{exact:true}).waitFor();
   await p.getByLabel('Имя и фамилия',{exact:true}).fill(name);
   await p.getByLabel('Увлечения',{exact:true}).fill(photo?'Фотография':'Шахматы');
   const username=p.getByLabel('Личный Telegram',{exact:true});
   await username.waitFor();
   assert.equal(await username.getAttribute('required'),'');
   assert.equal(await p.getByLabel(/Telegram-канал/).count(),0);
   await username.fill(photo?'@varya_test':'misha_test');
   if(photo){
     const png=Buffer.from(await p.evaluate(()=>{
       const c=document.createElement('canvas');c.width=c.height=64;
       const ctx=c.getContext('2d');ctx.fillStyle='#bd1427';ctx.fillRect(0,0,64,64);
       return c.toDataURL('image/png').split(',')[1];
     }),'base64');
     const file={name:'portrait.png',mimeType:'image/png',buffer:png};
     await p.locator('#profile-photo').setInputFiles(file);
     await p.getByRole('button',{name:'Удалить фото',exact:true}).waitFor();
     await p.getByRole('button',{name:'Удалить фото',exact:true}).click();
     assert.equal(await p.getByLabel('Увлечения',{exact:true}).inputValue(),'Фотография');
     await p.locator('#profile-photo').setInputFiles(file);
     await p.getByRole('button',{name:'Заменить фото',exact:true}).waitFor();
   }
   await p.getByLabel('Пожелания').fill(wishes);
   await p.getByLabel('Понимаю, кто увидит мою анкету').check();
   await p.getByRole('button',{name:/Отправить анкету/}).click();
   await p.getByText(/Анкета принята/).waitFor();
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),375);
   return p;
  };
  const publicPage=await session.newPage({viewport:{width:320,height:780}});
  await publicPage.goto(origin+'/');
  publicPage.setDefaultTimeout(5000);
  await publicPage.getByRole('heading',{name:/Тайный Дед Мороз ЭМИТ/}).waitFor();
  assert.equal(await publicPage.locator('.hero svg.art').count(),1);
  assert.equal(await publicPage.evaluate(()=>document.documentElement.scrollWidth),320);
  assert.equal(await publicPage.getByText('Демо-сценарии').count(),0);
  if(process.env.PREVIEW_FILE)await publicPage.screenshot({path:process.env.PREVIEW_FILE,fullPage:true});
  assert.match(await publicPage.locator('body').innerText(),/приглашени/iu);
  assert.equal(await publicPage.locator('.invite-help').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
  assert.match(await publicPage.locator('.steps').innerText(),/провер/iu);
  assert.equal(await publicPage.getByRole('link',{name:'Моя игра',exact:true}).count(),0);
  await publicPage.getByRole('button',{name:'Кабинет организатора',exact:true}).click();
  const gate=publicPage.getByRole('dialog',{name:'Кабинет организатора'});
  await gate.getByLabel('Пароль',{exact:true}).fill('not the password');
  await gate.getByRole('button',{name:'Показать'}).click();
  assert.equal(await gate.getByLabel('Пароль',{exact:true}).getAttribute('type'),'text');
  await gate.getByRole('button',{name:'Скрыть'}).click();
  await gate.getByRole('button',{name:'Войти',exact:true}).click();
  await gate.getByText(/Неверный пароль/).waitFor();
  await gate.getByLabel('Пароль',{exact:true}).fill(adminPassword);
  await gate.getByRole('button',{name:'Войти',exact:true}).click();
  await publicPage.locator('main').getByRole('heading',{name:'Кабинет организатора',exact:true}).waitFor();
  assert.equal(new URL(publicPage.url()).hash,'#organizer');
  assert.equal(await publicPage.locator('#org-open').isVisible(),false);
  await publicPage.reload();
  await publicPage.locator('main').getByRole('heading',{name:'Кабинет организатора',exact:true}).waitFor();
  await publicPage.getByRole('button',{name:'Выйти',exact:true}).click();
  await publicPage.getByRole('heading',{name:/Тайный Дед Мороз ЭМИТ/}).waitFor();
  const a=await join('Миша Зимин','Книга'), b=await join('Варя Снегова','Какао',true);
  assert.match(a.url(),/#me=[0-9a-f-]{36}$/u);
  await a.getByText('Идёт запись',{exact:true}).waitFor();
  assert.equal(await a.getByRole('button',{name:'Скопировать личную ссылку'}).count(),1);
  const aLink=a.url();
  await a.goto(origin+'/');
  await a.locator('#my-game-entry').click();
  await a.getByText('Идёт запись',{exact:true}).waitFor();
  assert.equal(a.url(),aLink);
  await a.goto(origin+'/#join='+invite);
  assert.equal(await a.getByRole('link',{name:/Участвовать/}).count(),0);
  await a.getByRole('link',{name:'Открыть мою игру →'}).click();
  await a.getByText('Идёт запись',{exact:true}).waitFor();
  const anyDevice=await session.newPage();
  anyDevice.setDefaultTimeout(5000);
  await anyDevice.goto(a.url());
  await anyDevice.getByText(/Анкета принята/).waitFor();
  const admin=await session.newPage();
  admin.setDefaultTimeout(5000);
  await admin.goto(origin+'/#admin='+adminKey);
  await admin.getByText('Миша Зимин',{exact:true}).waitFor();
  const old=admin.getByRole('listitem').filter({hasText:'Старая анкета'});
  await old.getByText('Нет согласия на просмотр',{exact:true}).waitFor();
  assert.equal(await old.getByRole('button',{name:/Открыть анкету/}).count(),0);
  const oldPage=await session.newPage();
  oldPage.setDefaultTimeout(5000);
  await oldPage.goto(origin+'/#me='+existing);
  await oldPage.getByRole('button',{name:'Разрешить просмотр',exact:true}).click();
  await oldPage.getByText(/Ты разрешил организатору просматривать анкету/).waitFor();
  await admin.getByRole('button',{name:'Обновить список',exact:true}).click();
  await old.getByRole('button',{name:/Открыть анкету/}).waitFor();
  await admin.getByRole('listitem').filter({hasText:'Варя Снегова'}).getByRole('button',{name:/Открыть анкету/}).click();
  const application=admin.getByRole('dialog',{name:'Анкета участника'});
  await application.getByText('Фотография',{exact:true}).waitFor();
  await application.getByText('Какао',{exact:true}).waitFor();
  assert.equal(await application.getByRole('link',{name:'@varya_test'}).count(),1);
  assert.equal(await application.getByRole('img',{name:'Фото участника'}).count(),1);
  assert.doesNotMatch(await application.innerText(),/личная ссылка|получатель/i);
  await application.getByRole('button',{name:'Закрыть',exact:true}).click();
  await db.exec('reset role');
  await db.query('delete from santa.person where key_hash=santa.hash($1)',[existing]);
  await admin.getByRole('button',{name:'Обновить список',exact:true}).click();
  await admin.getByText('Участники · 2',{exact:true}).waitFor();

  assert.equal(await admin.locator('#org-open').isVisible(),false);
  assert.doesNotMatch(await admin.locator('main').innerText(),/Фотография|varya_test|misha_test/u);
  await admin.getByLabel(/бюджет на подарок/i).fill('700');
  await admin.getByRole('button',{name:'Закрыть запись',exact:true}).click();
  await admin.getByRole('button',{name:'Да, закрыть запись',exact:true}).click();
  await a.reload();
  await a.getByText('Запись закрыта, ждём жеребьёвку',{exact:true}).waitFor();
  await admin.getByRole('button',{name:'Запустить жеребьёвку'}).click();
  const drawDialog=admin.getByRole('dialog',{name:'Провести жеребьёвку?'});
  const summary=await drawDialog.innerText();
  assert.match(summary,/Участники\s+2/u);
  assert.match(summary,/Бюджет на подарок\s+700\s*₽/u);
  assert.match(summary,/Изменить пары будет нельзя/u);
  await drawDialog.getByRole('button',{name:'Провести жеребьёвку'}).click();
  await admin.getByText(/Жеребьёвка прошла/).waitFor();
  await a.reload();
  await a.getByText('Твой получатель определён',{exact:true}).waitFor();
  await a.getByText('Варя Снегова',{exact:true}).waitFor();
  await a.getByText('Какао',{exact:true}).waitFor();
  await b.reload();
  await b.getByText('Книга',{exact:true}).waitFor();
  await a.getByText('Фотография',{exact:true}).waitFor();
  const portrait=a.getByRole('img',{name:'Фото получателя'});
  await portrait.waitFor();
  await a.waitForFunction(()=>document.querySelector('.recipient-photo')?.naturalWidth>0);
  assert.match(await portrait.getAttribute('src'),/^data:image\/jpeg;base64,/u);
  assert.equal(await a.getByRole('link',{name:'@varya_test'}).getAttribute('href'),'https://t.me/varya_test');
  assert.equal(await b.getByRole('img',{name:'Фото получателя'}).count(),0);
  assert.equal(await b.getByRole('link',{name:'@misha_test'}).getAttribute('href'),'https://t.me/misha_test');
  for (const page of [a,b,admin]) {
   assert.equal(await page.locator('.themes, [data-theme]').count(),0);
   assert.doesNotMatch(await page.locator('body').innerText(),/актив/iu);
   assert.equal(await page.locator('article.card').count(),1);
  }
  assert.match(await a.locator('#app').innerText(),/25 декабря/);
  const reset=admin.getByRole('dialog',{name:'Начать игру заново?'});
  const restart=admin.locator('#reset-open');
  await restart.click();
  const confirm=reset.locator('#reset-confirm');
  assert.equal(await confirm.isEnabled(),false);
  await reset.getByRole('button',{name:'Отмена'}).click();
  await admin.getByText(/Жеребьёвка прошла/).waitFor();
  await restart.click();
  await reset.locator('#reset-word').fill('СБРОСИТЬ');
  await confirm.click();
  await admin.getByText('Участники · 0',{exact:true}).waitFor();
  await admin.getByText('Запись открыта',{exact:true}).waitFor();
  await a.reload();
  await a.getByRole('heading',{name:'Неверная ссылка'}).waitFor();
  await a.goto(origin+'/');
  assert.equal(await a.locator('#my-game-entry').isVisible(),false);
  await anyDevice.goto(origin+'/');
  await anyDevice.getByRole('heading',{name:/Тайный Дед Мороз ЭМИТ/}).waitFor();
  assert.equal(await anyDevice.locator('#my-game-entry').isVisible(),false);
  await publicPage.goto(origin+'/#join='+invite);
  await publicPage.getByRole('link',{name:/Участвовать/}).waitFor();
 
 } finally {server.close();await session.close();await db.close()}
});
