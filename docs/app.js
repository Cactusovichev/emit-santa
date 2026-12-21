import {config} from './config.js?v=20261219-db1';

const app = document.querySelector('#app');
const dialog = document.querySelector('#box');
const applicationDialog = document.querySelector('#application-dialog');
const art = document.querySelector('#art').innerHTML;
const gate = document.querySelector('#org-login');
const organizerEntry = document.querySelector('#org-open');
const myGameEntry = document.querySelector('#my-game-entry');
const resetDialog = document.querySelector('#reset-dialog');
const sessionKey = 'emit.organizer.session.v1';
let organizerSession = null;
let manualView = false;
try { organizerSession = JSON.parse(sessionStorage.getItem(sessionKey)); } catch {}
function saveSession(value){
  organizerSession=value;
  if(!value)manualView=false;
  try { if(value) sessionStorage.setItem(sessionKey,JSON.stringify(value)); else sessionStorage.removeItem(sessionKey); } catch {}
}
const messages = {
  invalid_key: 'Проверь, что ссылка скопирована целиком. Если она всё равно не открывается, попроси организатора повторить приглашение.',
  budget_required: 'Сначала зафиксируй бюджет подарка.',
  budget_locked: 'Бюджет нельзя изменить до сброса игры.',
  invalid_budget: 'Введи целую сумму от 1 до 100 000 ₽.',
  profile_unavailable: 'Анкета недоступна. Обнови список участников.',
  invalid_assignment: 'Проверь назначения: каждый получатель может быть выбран только один раз, и нельзя выбрать себя.',
  draft_conflict: 'Черновик изменился на другом устройстве. Нажми «Обновить», чтобы увидеть последнюю версию.',
  manual_impossible: 'Один участник остался бы без получателя. Измени одно ручное назначение.',
  already_drawn: 'Жеребьёвка уже проведена. Закрой окно и обнови список.',
  invalid_form: 'Проверь имя и фамилию и заполни обязательные поля.',
  invalid_telegram: 'Укажи личный @username из настроек Telegram. Не номер телефона и не ссылку на канал.',
  invalid_portrait: 'Не удалось сохранить фото. Попробуй другое или удали его.',
  closed: 'Запись уже закрыта.',
  need_two: 'Для жеребьёвки нужны хотя бы два человека.',
  close_first: 'Сначала закрой запись.',
  capacity: 'Запись заполнена.',
  round_changed: 'Список или статус игры изменился. Закрой окно, обнови список и проверь ещё раз.',
  invalid_confirmation: 'Для подтверждения введи СБРОСИТЬ.',
  offline: 'Не удалось связаться с сайтом. Попробуй ещё раз.'
};
const message = error => messages[error?.message] ?? messages.offline;
const escape = text => String(text ?? '').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
const keyShape = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
let requestNumber = 0;
const personalStorageKey = 'emit-santa.personal-link.v1';
let rememberedKey = null;
try {
  const saved = localStorage.getItem(personalStorageKey);
  if(keyShape.test(saved||'')) rememberedKey=saved;
} catch {}
function rememberPersonal(key){
  rememberedKey=key;
  try {
    if(key) localStorage.setItem(personalStorageKey,key);
    else localStorage.removeItem(personalStorageKey);
  } catch {}
}
async function recoverPersonal(){
  const key=rememberedKey;
  if(!key)return null;
  try {
    await rpc('me',{key,summary:true});
    return rememberedKey===key?key:null;
  } catch(error) {
    if(error.message==='invalid_key'&&rememberedKey===key)rememberPersonal(null);
    return null;
  }
}
function offerMyGame(key){
  myGameEntry.hidden=!key;
  if(key) myGameEntry.href=url({me:key});
  else myGameEntry.removeAttribute('href');
}

async function rpc(name,p){
  let response;
  try {
    response = await fetch(config.url.replace(/\/$/,'')+'/rest/v1/rpc/santa_'+name,{
      method:'POST', headers:{'Content-Type':'application/json',apikey:config.key},
      body:JSON.stringify({p}), credentials:'omit', cache:'no-store',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)
    });
  } catch { throw new Error('offline'); }
  const data = await response.json().catch(()=>null);
  if(!response.ok || !data) throw new Error(data?.message || 'offline');
  return data;
}
function url(params){
  const u = new URL(location.href);
  u.search = '';
  u.hash = new URLSearchParams(params).toString();
  return u.href;
}
function button(selector,action,root=app){
  const b=root.querySelector(selector);
  if(!b) return;
  b.addEventListener('click',async ()=>{
    b.disabled=true;
    try{await action(b);}
    catch(error){status(message(error),true,root);}
    finally{b.disabled=false;}
  });
}
function status(text,error=false,root=app){
  const p=root.querySelector('.status');
  if(!p) return;
  p.textContent=text;
  p.classList.toggle('error',error);
  p.classList.toggle('note',Boolean(text));
}
function copy(selector,value){
  button(selector,async b=>{
    try{await navigator.clipboard.writeText(value); b.textContent='Скопировано ✓';}
    catch {
      const row=b.closest('.row')||b.parentElement;
      let field=row.querySelector('input[readonly]');
      if(!field){
        field=document.createElement('input');field.readOnly=true;
        field.setAttribute('aria-label','Ссылка для копирования');
        row.append(field);
      }
      field.value=value;field.focus();field.select();
      status('Скопируй выделенную ссылку.');
    }
  });
}
function confirm(title,description,label,action,{summary='',warning='',pendingText='',cancelLabel='Отмена'}={}){
  dialog.innerHTML='<h2 id="dialog-title">'+title+'</h2>'+summary+'<p>'+description+'</p>'+(warning?'<p><strong>'+warning+'</strong></p>':'')+'<div class="row"><button data-cancel class="light" autofocus>'+cancelLabel+'</button><button data-proceed>'+label+'</button></div><p class="status" role="status"></p>';
  const cancel=dialog.querySelector('[data-cancel]');
  let pending=false;
  dialog.oncancel=e=>{if(pending)e.preventDefault();};
  dialog.showModal();
  button('[data-cancel]',()=>dialog.close(),dialog);
  button('[data-proceed]',async b=>{
    pending=true;
    cancel.disabled=true;
    if(pendingText)b.textContent=pendingText;
    try{await action();if(dialog.open)dialog.close();}
    finally{pending=false;cancel.disabled=false;b.textContent=label;}
  },dialog);
}
const fmt=new Intl.NumberFormat('ru-RU');
const cash=max=>Number.isInteger(max)?'до '+fmt.format(max)+' ₽':'';
const detail=budget=>'<div class="note">Обмен 25 декабря'+(cash(budget)?' · Бюджет подарка: '+cash(budget):'')+'. Место уточнит организатор.</div>';
function card(html){
  app.innerHTML='<article class="card">'+html+'<p class="status" role="status"></p></article>';
  app.removeAttribute('aria-busy');
}
function invitation(invite,budget,personalKey){
  const steps=[
    ['Заполни анкету','Подскажи, что тебе подарить, и сохрани личную ссылку.'],
    ['Узнай, кому даришь','После жеребьёвки проверь результат по личной ссылке: там появятся получатель и его пожелания.'],
    ['Встретимся 25 декабря','Подготовь подарок. Место встречи уточнит организатор.']
  ];
  app.innerHTML='<div class="hero"><span class="tag">✳　Обмен 25 декабря'+(cash(budget)?' · Бюджет подарка: '+cash(budget):'')+'</span><h1>Тайный<br>Дед Мороз<br>ЭМИТ</h1><p>Закрытый обмен подарками для ребят ЭМИТа. Подари сюрприз кому-то из своих и получи свой!</p>'+
    (personalKey?'<a class="btn" href="'+escape(url({me:personalKey}))+'">Открыть мою игру →</a>':
      invite?'<a class="btn" href="'+escape(url({join:invite,form:'1'}))+'">Участвовать　→</a>':
      '<p class="invite-help"><strong><span aria-hidden="true">✉</span> Участие по приглашению</strong>Открой ссылку, которую тебе прислал организатор.</p>')+
    art+'</div><div class="steps">'+steps.map(([title,text],i)=>'<section><span class="num">'+(i+1)+'</span><div><h3>'+title+'</h3><p>'+text+'</p></div></section>').join('')+'</div>';
  app.removeAttribute('aria-busy');
}
const telegramName = /^[A-Za-z0-9_]{3,32}$/u;
const jpegPayload = /^[A-Za-z0-9+/]+={0,2}$/u;
async function preparePhoto(file){
  if(file.size>8*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('invalid_portrait');
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement('canvas');
  try {
    const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#fffdf6';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    for(const quality of [.84,.69,.52]){
      const payload=canvas.toDataURL('image/jpeg',quality).split(',')[1];
      if(payload&&payload.length<=196608&&jpegPayload.test(payload))return payload;
    }
    throw new Error('invalid_portrait');
  } finally {bitmap.close();}
}
function form(invite,info){
  card(`<h2>Расскажи о себе</h2><p>Помоги своему Тайному Деду Морозу выбрать подарок, который тебе понравится.</p>
    <form class="profile-form"><label>Имя и фамилия<input name="name" autocomplete="name" maxlength="80" placeholder="Например, Анна Смирнова" required></label>
    <label>Личный Telegram<input name="telegram_username" maxlength="33" placeholder="@username" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="tg-help" required></label>
    <p id="tg-help" class="link-help">Укажи своё имя пользователя из настроек Telegram, не канал и не номер телефона.</p>
    <label>Увлечения<textarea name="interests" maxlength="500" placeholder="Чем любишь заниматься в свободное время?" required></textarea></label>
    <label>Пожелания<textarea name="wishes" maxlength="800" placeholder="Что тебе хотелось бы получить?" required></textarea></label>
    <label>Что не дарить <small>· необязательно</small><textarea name="avoid" maxlength="400" placeholder="Что тебе точно не пригодится?"></textarea></label>
    <hr><h3>Ещё немного о тебе</h3>
    <span id="photo-label"><strong>Фото</strong> <small>· необязательно</small></span>
    <div class="photo-row">
      <span class="photo-placeholder" aria-hidden="true">◎</span>
      <img class="photo-preview" alt="Предпросмотр фото" hidden>
      <div class="photo-actions"><input id="profile-photo" type="file" accept="image/jpeg,image/png,image/webp" aria-labelledby="photo-label" hidden>
        <button type="button" class="light" data-photo-select>Добавить фото</button>
        <button type="button" class="light" data-photo-clear hidden>Удалить фото</button>
        <small>JPG, PNG или WebP до 8 МБ</small>
      </div>
    </div><p class="photo-message" role="status"></p>
    <p class="note profile-private"><span aria-hidden="true">🔒</span> Твою анкету увидят организатор игры и тот, кто будет дарить тебе подарок. Даритель получит доступ только после жеребьёвки.</p>
    <div class="profile-consent-check"><label><input type="checkbox" name="organizer_access" required>Понимаю, кто увидит мою анкету</label></div>
    <button class="profile-submit" type="submit">Отправить анкету →</button></form>`+detail(info.budget));
  const f=app.querySelector('form'), b=f.querySelector('[type=submit]');
  const file=f.querySelector('#profile-photo'), preview=f.querySelector('.photo-preview');
  const placeholder=f.querySelector('.photo-placeholder'), select=f.querySelector('[data-photo-select]');
  const clear=f.querySelector('[data-photo-clear]'), photoStatus=f.querySelector('.photo-message');
  const name=f.elements.name, interests=f.elements.interests, telegram=f.elements.telegram_username;
  let key, portrait='', photoJob=0, preparing=false, submitting=false;
  const syncForm=()=>{
    b.disabled=preparing||submitting;
    select.disabled=preparing||submitting;
    clear.disabled=preparing||submitting;
  };
  select.onclick=()=>file.click();
  clear.onclick=()=>{
    ++photoJob;portrait='';file.value='';preview.removeAttribute('src');preview.hidden=true;
    placeholder.hidden=false;clear.hidden=true;select.textContent='Добавить фото';photoStatus.textContent='';
    select.focus();
  };
  file.addEventListener('change',async()=>{
    const chosen=file.files[0];file.value='';
    if(!chosen)return;
    const job=++photoJob;
    preparing=true;syncForm();
    photoStatus.textContent='Подготавливаем фото…';
    try {
      const prepared=await preparePhoto(chosen);
      if(job!==photoJob)return;
      portrait=prepared;preview.src='data:image/jpeg;base64,'+portrait;preview.hidden=false;
      placeholder.hidden=true;clear.hidden=false;select.textContent='Заменить фото';
      photoStatus.textContent='';
    } catch {
      if(job===photoJob)photoStatus.textContent=portrait?'Не удалось заменить фото. Предыдущее фото сохранено.':'Не удалось добавить фото. Попробуй другое или продолжи без него.';
    } finally {if(job===photoJob){preparing=false;syncForm();}}
  });
  for(const field of [name,interests,telegram])field.addEventListener('input',()=>field.setCustomValidity(''));
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    if(b.disabled)return;
    const fullName=name.value.trim().replace(/\s+/gu,' ');
    const username=telegram.value.trim().replace(/^@/u,'');
    name.setCustomValidity(/\S+ \S+/u.test(fullName)?'':'Введи имя и фамилию.');
    interests.setCustomValidity(interests.value.trim()?'':'Напиши хотя бы одно увлечение.');
    telegram.setCustomValidity(telegramName.test(username)?'':messages.invalid_telegram);
    if(!f.reportValidity())return;
    const nav=requestNumber;submitting=true;syncForm();
    try {
      key ??= crypto.randomUUID();
      await rpc('join',{invite,key,profile:2,...Object.fromEntries(new FormData(f)),name:fullName,telegram_username:username,portrait,organizer_access:f.elements.organizer_access.checked});
      rememberPersonal(key);
      if(nav!==requestNumber) return;
      history.replaceState(null,'',url({me:key}));
      await route();
    } catch(error) {if(nav===requestNumber)status(message(error),true);}
    finally{submitting=false;syncForm();}
  });
}
function profileContents(r,organizer=false){
  const showPhoto=typeof r.portrait==='string'&&r.portrait.length<=196608&&jpegPayload.test(r.portrait);
  return '<div class="recipient-person">'+
    (showPhoto?'<img class="recipient-photo" alt="'+(organizer?'Фото участника':'Фото получателя')+'">':'')+'<div><h3>'+escape(r.name)+'</h3>'+
    (telegramName.test(r.telegram_username||'')?'<a class="recipient-channel" href="https://t.me/'+escape(r.telegram_username)+'" target="_blank" rel="noopener noreferrer">@'+escape(r.telegram_username)+'</a>':'')+
    '</div></div>'+(r.interests?'<strong>'+(organizer?'Увлечения':'Чем увлекается')+'</strong><p class="wish">'+escape(r.interests)+'</p>':'')+
    '<strong>'+(organizer?'Пожелания':'Что хочется получить')+'</strong><p class="wish">'+escape(r.wishes)+'</p>'+
    (r.avoid?'<div class="note avoid-gift"><strong>Что не дарить</strong><p class="wish">'+escape(r.avoid)+'</p></div>':'');
}
function showPortrait(root,profile){
  const image=root.querySelector('.recipient-photo');
  if(!image)return;
  image.addEventListener('error',()=>image.remove(),{once:true});
  image.src='data:image/jpeg;base64,'+profile.portrait;
}
function consentBlock(state){
  if(state.organizer_access===true)return '<p class="consent-confirmed">✓ Ты разрешил организатору просматривать анкету.</p>';
  if(state.organizer_access!==false)return '';
  return '<section class="note profile-consent"><strong>Разрешить просмотр анкеты?</strong><p>Организатор сможет видеть твою анкету, включая фото и Telegram, если ты их добавил. Это необязательно и не влияет на участие в игре.</p><button class="light" data-allow-profile>Разрешить просмотр</button></section>';
}
function consentButton(key){
  button('[data-allow-profile]',async()=>{const nav=requestNumber;await rpc('consent',{key,allow:true});if(nav===requestNumber)await route();});
}
function personal(key,state){
  const r=state.recipient;
  if(r){
    card('<p class="player-status">Твой получатель определён</p><h2>Ты даришь подарок</h2>'+profileContents(r)+detail(state.budget)+consentBlock(state));
    showPortrait(app,r);
    consentButton(key);
    return;
  }
  const closed=state.status==='closed';
  card('<h2>Ты в игре!</h2><p>Анкета принята. Сохрани личную ссылку, чтобы узнать, кому дарить подарок.</p><div class="save-link"><label>Твоя личная ссылка<input class="personal-link" aria-label="Личная ссылка" readonly></label><button data-copy>Скопировать личную ссылку</button></div><p class="link-help">Добавь ссылку в закладки или сохрани в Избранном. Никому её не пересылай.</p><div class="note player-progress"><strong>'+
    (closed?'Запись закрыта, ждём жеребьёвку':'Идёт запись')+'</strong><p>'+
    (closed?'Организатор готовится провести жеребьёвку.':'Ждём остальных участников.')+
    '</p><p>Уведомлений пока нет. Заглядывай сюда, чтобы проверить результат.</p><button data-refresh class="light">Обновить статус</button></div>'+detail(state.budget)+consentBlock(state));
  app.querySelector('.personal-link').value=url({me:key});
  copy('[data-copy]',url({me:key}));
  button('[data-refresh]',route);
  consentButton(key);
}
let applicationRequest=0;
applicationDialog.addEventListener('close',()=>{if(!applicationDialog.open){applicationRequest++;applicationDialog.textContent='';}});
async function openApplication(key,id){
  const request=++applicationRequest;
  applicationDialog.innerHTML='<header><h2 id="application-title">Анкета участника</h2><button class="light" data-application-close aria-label="Закрыть окно" autofocus>×</button></header><div class="application-content"><p role="status">Открываем анкету…</p></div><button class="light" data-application-close>Закрыть</button>';
  applicationDialog.querySelectorAll('[data-application-close]').forEach(x=>x.onclick=()=>applicationDialog.close());
  applicationDialog.showModal();
  const body=applicationDialog.querySelector('.application-content');
  try{
    const profile=await rpc('profile',{key,id});
    if(!applicationDialog.open||request!==applicationRequest)return;
    body.innerHTML=profileContents(profile,true);
    showPortrait(body,profile);
  }catch(error){
    if(applicationDialog.open&&request===applicationRequest)body.querySelector('[role=status]').textContent=message(error);
  }
}
function participantList(state){
  if(!Array.isArray(state.participants))return state.names.map(n=>'<li>'+escape(n)+'</li>').join('');
  return state.participants.map(p=>'<li><div class="application-row"><span>'+escape(p.name)+'</span>'+
    (p.can_view===true&&keyShape.test(p.id||'')?'<button class="light" data-application-id="'+escape(p.id)+'">Открыть анкету →</button>':'<small class="application-private">Нет согласия на просмотр</small>')+
    '</div></li>').join('');
}
function organizer(key,state,sessionLogin=false,manualMode=false){
  organizerEntry.hidden=true;
  const open=state.status==='open', closed=state.status==='closed';
  const amount=cash(state.budget), waiting=open&&!amount;
  const phase=waiting?'Приглашение ещё не готово':open?'Запись открыта':closed?'Запись закрыта':'Жеребьёвка прошла ✓';
  const invite=keyShape.test(state.invite||'')?state.invite:null;
  const budgetPanel=waiting?
    '<section class="note budget-panel"><h3>Установи бюджет подарка</h3><p>Укажи максимальную стоимость одного подарка. После подтверждения можно будет скопировать приглашение.</p><label>Максимальная стоимость подарка, ₽<input type="number" inputmode="numeric" min="1" max="100000" step="1" name="budget_max" placeholder="Например, 700" aria-describedby="ceiling-help" required></label><p class="link-help" id="ceiling-help">Можно потратить меньше. Минимальной суммы нет.</p><p class="link-help">Изменить бюджет можно только после сброса игры.</p><button data-fix-budget disabled>Зафиксировать бюджет →</button></section>':
    amount?'<section class="note budget-panel"><h3>Бюджет подарка</h3><p><strong class="budget-amount">'+amount+'</strong> <span class="budget-lock">🔒 Зафиксирован</span></p>'+
      (open&&invite?'<div class="row"><button data-invite>Скопировать приглашение</button></div>':'')+'<p class="link-help">Бюджет действует до сброса игры.</p></section>':'';
  card('<h2>Кабинет организатора</h2><strong>'+phase+'</strong>'+budgetPanel+
    '<div class="row"><button class="light" data-refresh>Обновить список</button>'+(sessionLogin?'<button class="light" data-signout>Выйти</button>':'')+'</div><hr>'+
    '<h3>Участники · '+state.names.length+'</h3>'+
    (state.names.length?'<ol class="names">'+participantList(state)+'</ol>':'<p>Здесь появятся первые анкеты. Для жеребьёвки нужны хотя бы два человека.</p>')+
    (waiting?'':open?'<button data-close>Закрыть запись</button>':closed?'<button data-draw>'+(manualMode?'Провести случайную жеребьёвку':'Запустить жеребьёвку')+'</button>':'<p>Получатели доступны по личным ссылкам.</p>')+
    (manualMode?'<div class="row"><button class="light" data-show-manual>Ручная жеребьёвка</button></div>'+
      (state.status==='drawn'?'':'<p class="link-help">Выбери отдельных получателей, остальных распределим случайно.</p>'):''));
  if(keyShape.test(state.round||'')){
    app.querySelector('article').insertAdjacentHTML('beforeend', '<div class="reset-zone"> <p class="link-help">Чтобы изменить бюджет, придётся начать игру заново. Анкеты и результаты будут удалены.</p><button type="button" class="reset-trigger" id="reset-open" aria-haspopup="dialog" aria-controls="reset-dialog"> Обнулить и перезапустить </button> </div>');
    button('#reset-open',()=>openReset(key,state));
  }
  app.querySelectorAll('[data-application-id]').forEach(b=>b.onclick=()=>openApplication(key,b.dataset.applicationId));
  copy('[data-invite]',url({join:invite||''}));
  button('[data-refresh]',route);
  button('[data-show-manual]',async()=>{manualView=true;await route();});
  button('[data-signout]',async()=>{await rpc('logout',{key});saveSession(null);history.replaceState(null,'',url({}));await route();});
  const maxInput=app.querySelector('[name=budget_max]'), budgetButton=app.querySelector('[data-fix-budget]');
  if(maxInput&&budgetButton){
    maxInput.addEventListener('input',()=>{budgetButton.disabled=!maxInput.validity.valid;});
    button('[data-fix-budget]',()=>{
      if(!maxInput.reportValidity())return;
      const budget_max=maxInput.valueAsNumber;
      confirm('Зафиксировать бюджет?','После подтверждения станет доступно приглашение. Изменить бюджет можно только после сброса игры.','Подтвердить бюджет',
        async()=>{await rpc('budget',{key,round:state.round,budget_max});await route();},{
          summary:'<div class="note budget-confirm"><strong class="budget-amount">'+cash(budget_max)+'</strong><br>на один подарок</div>',cancelLabel:'Вернуться',
          pendingText:'Фиксируем бюджет…'
        });
    });
  }
  button('[data-close]',()=>{
    if(state.names.length<2){status(messages.need_two,true);return;}
    confirm('Закрыть запись?','Новые анкеты больше не принимаются. Жеребьёвку запустишь отдельно.','Да, закрыть запись',
      async()=>{await rpc('close',{key});await route();});
  });
  button('[data-draw]',()=>confirm('Провести жеребьёвку?',
    'Каждый участник получит одного адресата. Результаты сразу появятся по личным ссылкам.',
    'Провести жеребьёвку',async()=>{await rpc('draw',{key});await route();},{
      summary:'<dl class="draw-summary"><div><dt>Участники</dt><dd>'+state.names.length+
        '</dd></div><div><dt>Бюджет на подарок</dt><dd>'+(cash(state.budget)||'Не задан')+
        '</dd></div><div><dt>Обмен</dt><dd>25 декабря</dd></div></dl>',
      warning:'Изменить пары будет нельзя.',
      pendingText:'Распределяем подарки…'
    }));
}
function openReset(key,state){
  const field=resetDialog.querySelector('#reset-word');
  const confirm=resetDialog.querySelector('#reset-confirm');
  const cancel=resetDialog.querySelector('.reset-cancel');
  let pending=false;
  field.value=''; field.disabled=false; confirm.disabled=true; cancel.disabled=false;
  status('',false,resetDialog);
  field.oninput=()=>{confirm.disabled=pending||field.value!=='СБРОСИТЬ';};
  cancel.onclick=()=>{if(!pending)resetDialog.close();};
  resetDialog.oncancel=e=>{if(pending)e.preventDefault();};
  confirm.onclick=async()=>{
    if(pending||field.value!=='СБРОСИТЬ')return;
    pending=true; field.disabled=confirm.disabled=cancel.disabled=true;
    status('Перезапускаем игру…',false,resetDialog);
    try{
      await rpc('reset',{key,confirm:field.value,round:state.round,status:state.status,count:state.names.length});
      resetDialog.close();
      await route();
      status('Игра перезапущена. Установи новый бюджет, чтобы открыть запись.');
    }catch(error){status(message(error),true,resetDialog);}
    finally{pending=false;field.disabled=cancel.disabled=false;confirm.disabled=field.value!=='СБРОСИТЬ';}
  };
  resetDialog.showModal();
}
function manualOrganizer(key,state){
  organizerEntry.hidden=true;
  const people=state.participants, names=new Map(people.map(person=>[person.id,person.name]));
  const drawn=state.status==='drawn', closed=state.status==='closed';
  const draftKey='emit.manual.draft.'+state.round;
  function validPicks(draft){
    const choices=new Map(), reserved=new Set();
    for(const person of people){
      const to=draft?.[person.id];
      if(names.has(to)&&to!==person.id&&!reserved.has(to)){choices.set(person.id,to);reserved.add(to);}
    }
    return choices;
  }
  let picked=validPicks(state.assignments), version=state.draft_version, saving=false, stale=false;
  let legacy=null;
  if(!drawn){try{legacy=sessionStorage.getItem(draftKey);}catch{}}
  card('<section class="manual-card"><div class="row"><button class="light" data-manual-back>← Вернуться в кабинет</button></div><h2>Ручная жеребьёвка</h2>'+
    (drawn?'<p>Жеребьёвка уже проведена. Изменить назначения нельзя.</p>':
    '<p>Выбери получателей для тех, кого хочешь распределить вручную. Остальных сайт распределит случайно.</p>'+
    '<div class="manual-progress" aria-live="polite"><strong data-manual-count></strong><br><span>Всего участников: '+people.length+'</span></div>')+
    (people.length?'<div class="manual-head" aria-hidden="true"><span>Даритель</span><span></span><span>Получатель</span></div>':'')+
    '<div data-manual-rows></div>'+
    (!drawn?'<p class="manual-note" data-manual-note></p><button data-manual-publish disabled>Опубликовать результаты</button>':'')+
    '<div class="row"><button class="light" data-manual-refresh>Обновить</button><button class="light" data-manual-exit>Выйти</button></div></section>');
  const rows=app.querySelector('[data-manual-rows]');
  const fields=new Map();
  for(const person of people){
    const row=document.createElement('div');row.className='manual-row';
    const name=document.createElement('span');name.textContent=person.name;
    const arrow=document.createElement('span');arrow.className='manual-arrow';arrow.textContent='→';arrow.setAttribute('aria-hidden','true');
    if(drawn){
      const receiver=document.createElement('strong');receiver.textContent=names.get(person.recipient)||'—';
      row.append(name,arrow,receiver);
    }else{
      const select=document.createElement('select');select.setAttribute('aria-label','Получатель: '+person.name+' ('+(fields.size+1)+')');
      select.add(new Option('Случайный получатель',''));
      for(const to of people)if(to.id!==person.id)select.add(new Option(to.name,to.id));
      select.value=picked.get(person.id)||'';
      fields.set(person.id,select);
      select.addEventListener('change',()=>{
        const next=new Map(picked);
        if(select.value)next.set(person.id,select.value);else next.delete(person.id);
        void persist(next);
      });
      row.append(name,arrow,select);
    }
    rows.append(row);
  }
  const view=app.querySelector('.manual-card');
  const publish=view.querySelector('[data-manual-publish]');
  const back=view.querySelector('[data-manual-back]');
  const refresh=view.querySelector('[data-manual-refresh]');
  const exit=view.querySelector('[data-manual-exit]');
  const notice=app.querySelector('.status');
  function feedback(label,error=false){
    notice.textContent=label;
    notice.classList.toggle('error',error);
    notice.classList.toggle('note',Boolean(label));
  }
  async function persist(next,migrate=false){
    if(saving||stale)return;
    saving=true;
    update();
    feedback('Сохраняем черновик…');
    try{
      const answer=await rpc('manual_save',{key,round:state.round,version,assignments:Object.fromEntries(next)});
      picked=next;
      version=answer.draft_version;
      if(migrate){try{sessionStorage.removeItem(draftKey);}catch{}}
      feedback('Черновик сохранён.');
    }catch(error){
      stale=['draft_conflict','round_changed','already_drawn','invalid_key'].includes(error.message);
      feedback(error.message==='offline'?'Не удалось подтвердить сохранение. Обнови черновик и проверь назначение.':
        error.message==='invalid_key'?'Сессия истекла. Войди снова.':message(error),true);
      if(error.message==='offline')stale=true;
    }finally{
      saving=false;
      update();
    }
  }
  function update(){
    if(drawn)return;
    const taken=new Set(picked.values()), count=picked.size, rest=people.length-count;
    for(const [giver,select] of fields){
      select.disabled=saving||stale;
      select.value=picked.get(giver)||'';
      for(const option of select.options)
        option.disabled=Boolean(option.value&&option.value!==select.value&&taken.has(option.value));
    }
    back.disabled=refresh.disabled=exit.disabled=saving;
    const impossible=rest===1&&people.some(p=>!picked.has(p.id)&&!taken.has(p.id));
    view.querySelector('[data-manual-count]').textContent='Вручную: '+count+' · Автоматически: '+rest;
    view.querySelector('[data-manual-note]').textContent=impossible?
      'Один участник остался бы без получателя. Измени одно ручное назначение.':
      !closed?'Черновик сохраняется для всех устройств. Публикация доступна после закрытия записи.':
      'Черновик сохранён в игре. До публикации участники не видят назначения.';
    publish.disabled=saving||stale||!closed||people.length<2||impossible;
  }
  update();
  button('[data-manual-back]',async()=>{manualView=false;await route();});
  button('[data-manual-refresh]',route);
  button('[data-manual-exit]',async()=>{try{await rpc('logout',{key});}finally{
    saveSession(null);await route();
  }});
  if(legacy&&version===0){
    try{
      const previous=validPicks(JSON.parse(legacy));
      if(previous.size)void persist(previous,true);
    }catch{}
  }
  publish?.addEventListener('click',()=>{
    const confirmedVersion=version;
    confirm('Опубликовать результаты?',
      'Выбранные тобой назначения сохранятся. Остальных сайт распределит случайно, без повторов и подарков себе.',
      'Опубликовать результаты',async()=>{
        await rpc('manual_publish',{key,round:state.round,version:confirmedVersion});
        try{sessionStorage.removeItem(draftKey);}catch{}
        await route();
      },{summary:'<dl class="draw-summary"><div><dt>Участники</dt><dd>'+people.length+
        '</dd></div><div><dt>Вручную</dt><dd>'+picked.size+'</dd></div><div><dt>Автоматически</dt><dd>'+
        (people.length-picked.size)+'</dd></div></dl>',
        warning:'После публикации изменить назначения нельзя.',pendingText:'Распределяем подарки…'});
  });
}
async function route(){
  const req=++requestNumber;
  const p=new URLSearchParams(location.hash.slice(1));
  organizerEntry.hidden=p.has('join')||p.has('me');
  offerMyGame(null);
  if(dialog.open)dialog.close();
  if(applicationDialog.open)applicationDialog.close();
  if(gate.open)gate.close();
  app.setAttribute('aria-busy','true');
  try {
    if(location.hash==='#organizer'){
      const token=organizerSession?.token;
      if(!keyShape.test(token||'')){ saveSession(null); card('<h2>Кабинет организатора</h2><p>Для доступа войди по паролю.</p><button data-login>Войти</button>');button('[data-login]',openLogin);return; }
      try{
        const manual=organizerSession?.mode==='manual';
        const showManual=manual&&manualView;
        const s=await rpc(showManual?'manual':'admin',{key:token});
        if(req===requestNumber){if(showManual)manualOrganizer(token,s);else organizer(token,s,true,manual);}
      }catch(error){
        if(error.message==='invalid_key'&&req===requestNumber){saveSession(null);await route();return;}
        throw error;
      }
      return;
    }
    if(p.has('admin')){
      const key=p.get('admin');if(!keyShape.test(key))throw new Error('invalid_key');
      const s=await rpc('admin',{key});
      if(req===requestNumber)organizer(key,s);
      return;
    }
    if(p.has('me')){
      const key=p.get('me');if(!keyShape.test(key))throw new Error('invalid_key');
      const s=await rpc('me',{key});
      if(req===requestNumber){
        if(!rememberedKey)rememberPersonal(key);
        personal(key,s);
      }
      return;
    }
    if(p.has('join')){
      const invite=p.get('join');if(!keyShape.test(invite))throw new Error('invalid_key');
      const [s,personalKey]=await Promise.all([rpc('info',{invite}),recoverPersonal()]);
      if(req!==requestNumber)return;
      offerMyGame(personalKey);
      if(s.status!=='open')card('<h2>Запись закрыта</h2><p>Если ты уже в игре, открой свою личную ссылку.</p>'+detail(s.budget));
      else if(p.get('form')==='1'&&!personalKey)form(invite,s);
      else invitation(invite,s.budget,personalKey);
      return;
    }
    if(location.hash)throw new Error('invalid_key');
    const personalKey=await recoverPersonal();
    if(req!==requestNumber)return;
    offerMyGame(personalKey);
    invitation(null,null,personalKey);
  } catch(error){
    if(req!==requestNumber)return;
    if(error.message==='invalid_key'){
      if(p.get('me')&&p.get('me')===rememberedKey)rememberPersonal(null);
      card('<h2>Неверная ссылка</h2><p>'+messages.invalid_key+'</p>');
    }
    else if(error.message==='budget_required'&&p.has('join')){
      card('<h2>Приглашение ещё не готово</h2><p>Организатор ещё не подтвердил бюджет. Загляни позже.</p><button data-retry>Проверить ещё раз</button>');
      button('[data-retry]',route);
    }else{
      card('<h2>Не удалось открыть страницу</h2><button data-retry>Повторить</button>');
      status(message(error),true);
      button('[data-retry]',route);
    }
  }
}
let loginAttempt=0;
function openLogin(){
  if(gate.open)return;
  loginAttempt++;
  gate.setState('idle');
  gate.showModal();
}
gate.addEventListener('close',()=>{loginAttempt++;});
gate.addEventListener('org-open-request',()=>{
  if(organizerSession?.token){ history.replaceState(null,'','#organizer'); route(); }
  else openLogin();
});
gate.addEventListener('org-request',async()=>{
  const attempt=++loginAttempt, field=gate.querySelector('#org-pass');
  gate.setState('pending');
  try{
    const reply=await rpc('login',{password:field.value});
    if(!gate.open||attempt!==loginAttempt){
      if(reply.token) await rpc('logout',{key:reply.token}).catch(()=>{});
      return;
    }
    field.value='';
    if(reply.error==='bad_password'){gate.setState('invalid');field.focus();return;}
    if(reply.error==='rate_limited'){
      gate.setState('limited','10 минут');
      window.setTimeout(()=>{if(gate.open&&attempt===loginAttempt)gate.setState('idle');},600000);
      return;
    }
    if(!keyShape.test(reply.token||'')){gate.setState('error');return;}
    saveSession({token:reply.token,mode:reply.mode==='manual'?'manual':'standard'});
    gate.close();
    history.replaceState(null,'','#organizer');
    await route();
  }catch{if(gate.open&&attempt===loginAttempt){field.value='';gate.setState('error');}}
});
window.addEventListener('hashchange',()=>{window.scrollTo(0,0);route();});
route();
