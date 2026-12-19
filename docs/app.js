import {config} from './config.js?v=20261219-db1';

const panel=document.querySelector('#panel');
const themes=['post','forest','frost'];
function theme(name){
 document.documentElement.dataset.theme=name;
 for(const b of document.querySelectorAll('.themes button')) b.setAttribute('aria-pressed',String(b.dataset.theme===name));
 try{localStorage.setItem('emit-theme',name)}catch{}
}
try{const saved=localStorage.getItem('emit-theme');if(themes.includes(saved))theme(saved)}catch{}
for(const b of document.querySelectorAll('.themes button')) b.onclick=()=>theme(b.dataset.theme);

const messages={
 invalid_key:'Эта ссылка недействительна. Проверь, что она скопирована целиком.',
 invalid_form:'Проверь поля анкеты или сумму бюджета.',
 closed:'Запись уже закрыта.',
 need_two:'Нужны хотя бы два участника.',
 close_first:'Сначала закрой запись.',
 capacity:'Запись заполнена.',
 offline:'Не удалось связаться с сайтом. Попробуй ещё раз.'
};
async function rpc(name,p){
 let response;
 try{response=await fetch(config.url.replace(/\/$/,'')+'/rest/v1/rpc/santa_'+name,{
  method:'POST',headers:{'Content-Type':'application/json',apikey:config.key},
  body:JSON.stringify({p}),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)
 })}catch{throw new Error('offline')}
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data)throw new Error(data?.message||'offline');
 return data;
}
function view(k,title,html=''){
 panel.innerHTML='<p class="kicker">'+k+'</p><h2>'+title+'</h2>'+html+'<p class="status" hidden role="status"></p>';
 panel.setAttribute('aria-busy','false');
}
const el=(s)=>panel.querySelector(s);
function report(text,error=false){
 const e=el('.status');if(e){e.hidden=false;e.classList.toggle('error',error);e.textContent=text}
}
function connect(button,fn){
 button.addEventListener('click',async()=>{
  button.disabled=true;
  try{await fn()}catch(err){report(messages[err.message]||messages.offline,true)}
  finally{button.disabled=false}
 });
}
const keyPattern=/^[a-f0-9-]{36}$/;
function link(params){const url=new URL(location.href);url.search='';url.hash=new URLSearchParams(params).toString();return url.href}
function copy(button,value){
 connect(button,async()=>{
  try{await navigator.clipboard.writeText(value);report('Ссылка скопирована.')}
  catch{
   let input=el('.copy-value');
   if(!input){input=document.createElement('input');input.className='copy-value';input.readOnly=true;input.setAttribute('aria-label','Ссылка для копирования');el('.status').before(input)}
   input.value=value;input.select();report('Скопируй выделенную ссылку.');
  }
 });
}
function budget(value){if(value!=null && el('.budget'))el('.budget').textContent='Бюджет на подарок: '+new Intl.NumberFormat('ru-RU').format(value)+' ₽.'}

function home(){
 view('ОБМЕН ПОДАРКАМИ','Как это работает?',`
 <ol class="steps"><li>Открой приглашение от организатора.</li><li>Заполни короткую анкету и сохрани личную ссылку.</li><li>После жеребьёвки загляни в свой личный конверт.</li></ol>
 <p class="small">${config.url&&config.key?'Если анкета уже заполнена, открой свою личную ссылку.':'Запись ещё не открыта. Дождись приглашения от организатора.'}</p>`);
}
async function join(invite){
 const info=await rpc('info',{invite});
 if(info.status!=='open'){view('ПОЧТА ЗАКРЫТА','Запись закончилась','<p>Если ты уже участвуешь, проверь свою личную ссылку.</p>');return}
 view('01 / АНКЕТА','Хочу участвовать',`
  <p>Подарок готовит каждый участник. Увидит твои пожелания только твой Санта.</p><p class="budget"></p>
  <form><label>Имя или псевдоним<input name="name" autocomplete="nickname" minlength="2" maxlength="80" required></label>
  <label>Что хотелось бы получить?<textarea name="wishes" maxlength="800" required placeholder="Например: что-нибудь для настолок или хороший чай"></textarea></label>
  <label>Что точно не дарить? <span class="small">Необязательно</span><textarea name="avoid" maxlength="400"></textarea></label>
  <p class="small">Используй псевдоним, который узнают ребята. Не пиши фамилию, контакты, адрес или другую личную информацию. Псевдоним увидят организатор и твой Санта.</p>
  <button class="action" type="submit">Отправить анкету</button></form>`);
 budget(info.budget);
 const form=el('form');let key=null;
 form.onsubmit=async ev=>{
  ev.preventDefault();const button=el('button');button.disabled=true;
  try{
   key??=crypto.randomUUID();
   const values=Object.fromEntries(new FormData(form));
   await rpc('join',{invite,key,...values});
   history.replaceState(null,'',link({me:key}));
   await me(key);
  }catch(err){report(messages[err.message]||messages.offline,true)}
  finally{button.disabled=false}
 };
}
async function me(key){
 const state=await rpc('me',{key});
 if(!state.recipient){
  view('02 / ОЖИДАНИЕ','Анкета принята',`
   <p>Когда пройдёт жеребьёвка, здесь появятся имя и пожелания человека, которому ты готовишь подарок.</p>
   <div class="ticket">Сохрани личную ссылку. Не пересылай её: тот, у кого она есть, сможет открыть твой конверт.</div>
   <div class="row"><button class="action" data-copy>Скопировать личную ссылку</button><button class="action secondary" data-refresh>Обновить статус</button></div>`);
 }else{
  view('03 / ТВОЙ КОНВЕРТ','Тебе выпал участник',`
   <div class="ticket"><strong data-name></strong><span data-wishes></span></div>
   <div class="ticket" data-avoid-box hidden><strong>Что не дарить</strong><span data-avoid></span></div>
   <p class="budget"></p><p>Подготовь подарок и принеси его 25 декабря на «Актив». Не раскрывай своего подопечного заранее.</p>
   <div class="row"><button class="action secondary" data-copy>Скопировать личную ссылку</button></div>`);
  el('[data-name]').textContent=state.recipient.name;
  el('[data-wishes]').textContent=state.recipient.wishes;
  if(state.recipient.avoid){el('[data-avoid-box]').hidden=false;el('[data-avoid]').textContent=state.recipient.avoid}
  budget(state.budget);
 }
 copy(el('[data-copy]'),link({me:key}));
 if(el('[data-refresh]'))connect(el('[data-refresh]'),()=>me(key));
}
async function admin(key,invite){
 const state=await rpc('admin',{key});
 view('КАБИНЕТ ОРГАНИЗАТОРА','Участники',`
 <p data-phase></p><p class="budget"></p><ol class="names"></ol>
 ${state.status==='open'?'<label>Бюджет на подарок, ₽ <span class="small">Необязательно. Без суммы участники увидят только дату.</span><input type="number" min="1" max="100000" step="1" name="budget"></label>':''}
 <div class="row">${state.status==='open'&&keyPattern.test(invite||'')?'<button class="action secondary" data-invite>Скопировать приглашение</button>':''}
 ${state.status==='open'?'<button class="action" data-close>Закрыть запись</button>':''}
 ${state.status==='closed'?'<button class="action" data-draw>Провести жеребьёвку</button><button class="action" data-confirm hidden>Подтвердить жеребьёвку</button>':''}
 <button class="action secondary" data-refresh>Обновить список</button></div>`);
 const phases={open:'Запись открыта',closed:'Запись закрыта',drawn:'Жеребьёвка завершена'};
 el('[data-phase]').textContent=phases[state.status]+' · '+state.names.length+' участн.';
 for(const name of state.names){const li=document.createElement('li');li.textContent=name;el('ol').append(li)}
 budget(state.budget);
 if(el('[data-invite]'))copy(el('[data-invite]'),link({join:invite}));
 if(el('[data-close]'))connect(el('[data-close]'),async()=>{
  const input=el('input');if(!input.reportValidity())return;
  await rpc('close',{key,budget:input.value||null});await admin(key,invite);
 });
 if(el('[data-draw]')){
  el('[data-draw]').onclick=()=>{el('[data-draw]').hidden=true;el('[data-confirm]').hidden=false;el('[data-confirm]').focus();report('Результаты сразу станут видны по личным ссылкам. Повторно разыграть пары нельзя.')};
  connect(el('[data-confirm]'),async()=>{await rpc('draw',{key});await admin(key,invite)});
 }
 connect(el('[data-refresh]'),()=>admin(key,invite));
}
async function route(){
 const p=new URLSearchParams(location.hash.slice(1));
 try{
  if(!config.url||!config.key){home();return}
  if(p.has('admin')){await admin(p.get('admin'),p.get('invite'));return}
  if(p.has('me')){await me(p.get('me'));return}
  if(p.has('join')){await join(p.get('join'));return}
  home();
 }catch(err){
  view('ТАЙНЫЙ ДЕД МОРОЗ','Не удалось открыть ссылку','<button class="action secondary" data-retry>Повторить</button>');
  report(messages[err.message]||messages.offline,true);
  connect(el('[data-retry]'),route);
 }
}
window.addEventListener('hashchange',route);
route();
