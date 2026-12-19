// Загрузить с defer. Обработчик org-request вызывает dialog.setState по ответу сервера.
{
 const el=id=>document.getElementById('org-'+id)
 const dialog=el('login'), pass=el('pass'), show=el('show'), submit=el('submit')
 const reveal=visible=>{
   pass.type=visible?'text':'password'
   show.textContent=visible?'Скрыть':'Показать'
 }
 dialog.setState=(state='idle',retry='')=>{
   dialog.dataset.state=state
   const busy=state==='pending', limited=state==='limited'
   pass.readOnly=submit.disabled=busy||limited
   pass.setAttribute('aria-invalid',String(state==='invalid'))
   submit.textContent=busy?'Входим…':limited?'Вход приостановлен':'Войти'
   el('msg').textContent=({invalid:'Неверный пароль. Попробуй ещё раз.',limited:'Слишком много попыток. Попробуй '+(retry?'через '+retry:'позже')+'.',error:'Не удалось войти. Повтори попытку.'})[state]||''
 }
 el('open').onclick=()=>dialog.dispatchEvent(new CustomEvent('org-open-request'))
 el('close').onclick=()=>dialog.close()
 dialog.onclose=()=>{pass.value='';reveal(false)}
 show.onclick=()=>reveal(pass.type==='password')
 pass.oninput=()=>{if(!submit.disabled)dialog.setState()}
 dialog.querySelector('form').onsubmit=e=>{
   e.preventDefault()
   if(!submit.disabled)dialog.dispatchEvent(new CustomEvent('org-request'))
 }
}
