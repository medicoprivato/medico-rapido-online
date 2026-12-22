// Medico Subito B2B private areas. No clinical information is stored in localStorage.
const PROD_URL='https://dxfvdqtgsgnrjahlabga.supabase.co';
const PROD_KEY='sb_publishable_CezOEfSX_DBF6vhv3DV6Bw_IC5fYcyT';
let URL='',KEY='',cfg=null;
// The server says which Supabase project this deployment uses (test project on Preview, real one in Production).
function loadConfig(){
 if(!cfg)cfg=fetch('/api/b2b?action=config',{method:'POST',cache:'no-store'}).then(r=>r.json()).then(d=>{
  const u=String(d.url||'').replace(/\/$/,'');
  if(u&&d.key){URL=u;KEY=String(d.key)}
  else if(u===PROD_URL){URL=PROD_URL;KEY=PROD_KEY}
  else if(u!==PROD_URL)throw Error('Configurazione del servizio non disponibile');
 }).catch(e=>{cfg=null;URL='';KEY='';throw Error('Configurazione del servizio non disponibile')});
 return cfg;
}
const desired=document.body.dataset.role;
const $=s=>document.querySelector(s);
const msg=(s,urgent=false)=>{const el=$('#message');el.textContent=s;el.style.color=urgent?'#a31d1d':'#185c60'};
const safe=s=>String(s??'');
const form=$('#consult-form'),auth=$('#auth'),content=$('#content');
let token='',refresh='',identity={};
function fill(el,text){el.textContent=safe(text);return el}
function make(tag,parent,content){const el=document.createElement(tag);if(content!==undefined)fill(el,content);parent.append(el);return el}
async function authRequest(path,body){
 await loadConfig();
 const resp=await fetch(URL+'/auth/v1/'+path,{method:'POST',headers:{apikey:KEY,'content-type':'application/json'},body:JSON.stringify(body)});
 const data=await resp.json().catch(()=>({}));
 if(!resp.ok)throw Error(data.msg||data.error_description||data.message||'Accesso non riuscito');
 return data;
}
async function call(action,body={}){
 const resp=await fetch('/api/b2b?action='+encodeURIComponent(action),{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
 const data=await resp.json().catch(()=>({}));
 if(resp.status===401){sessionStorage.removeItem('b2b-session');throw Error('Sessione scaduta. Accedi nuovamente.')}
 if(!resp.ok)throw Error(data.error||'Operazione non disponibile');
 return data;
}
function store(data){
 token=data.access_token||token;refresh=data.refresh_token||refresh;
 sessionStorage.setItem('b2b-session',JSON.stringify({access_token:token,refresh_token:refresh,expires_at:Math.floor(Date.now()/1000)+(data.expires_in||3600)}));
}
async function ensure(){
 let s=JSON.parse(sessionStorage.getItem('b2b-session')||'null');
 const hash=new URLSearchParams(location.hash.slice(1));
 if(hash.get('access_token')&&hash.get('refresh_token')){
  store({access_token:hash.get('access_token'),refresh_token:hash.get('refresh_token'),expires_in:Number(hash.get('expires_in'))||3600});
  history.replaceState({},'',location.pathname);s=JSON.parse(sessionStorage.getItem('b2b-session'));
 }
 if(s&&s.expires_at<Date.now()/1000+90&&s.refresh_token){
  const updated=await authRequest('token?grant_type=refresh_token',{refresh_token:s.refresh_token});
  store(updated);s=JSON.parse(sessionStorage.getItem('b2b-session'));
 }
 if(s){token=s.access_token;refresh=s.refresh_token}
 return Boolean(token);
}
$('#login-form').addEventListener('submit',async e=>{
 e.preventDefault();const email=$('#email').value.trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){msg('Inserisci un indirizzo email valido.',true);return}
 try{await authRequest('otp',{email,create_user:desired==='dipendente',gotrue:false,options:{email_redirect_to:location.origin+location.pathname,should_create_user:desired==='dipendente'}});msg('Controlla la tua email e apri il collegamento di accesso da questo dispositivo.')}
 catch(err){msg(err.message,true)}
});
$('#logout').addEventListener('click',()=>{token='';refresh='';sessionStorage.removeItem('b2b-session');location.reload()});
function value(name){return form.elements.namedItem(name)?.value?.trim()||''}
function data(){
 const p={firstName:value('firstName'),lastName:value('lastName'),birthDate:value('birthDate'),sex:value('sex'),phone:value('phone'),
 reason:value('reason'),symptoms:value('symptoms'),duration:value('duration'),temperature:value('temperature'),pressure:value('pressure'),
 heartRate:value('heartRate'),saturation:value('saturation'),history:value('history'),medications:value('medications'),
 allergies:value('allergies'),pregnancy:value('pregnancy'),consent:form.elements.namedItem('consent').checked};
 return p;
}
function showItems(items){
 const list=$('#requests');list.replaceChildren();
 if(!items.length){make('p',list,'Nessuna richiesta disponibile.');return}
 items.forEach(i=>{
  const item=make('article',list);item.className='case';
  make('div',item,'Richiesta '+i.id.slice(0,8).toUpperCase()+' · '+({submitted:'Inviata',assigned:'Presa in carico',completed:'Risposta pronta'}[i.status]||i.status));
  const due=new Date(i.due_at||i.dueAt);make('small',item,'Scadenza: '+due.toLocaleString('it-IT',{timeZone:'Europe/Rome'}));
  if(desired==='medico'){
   if(i.status==='submitted')actionButton(item,'La prendo io',async()=>{const x=await call('claim',{id:i.id});msg(x.claimed?'Richiesta presa in carico.':'Già assegnata.');await refreshList()});
   if(i.status==='assigned')actionButton(item,'Apri scheda',()=>openDetail(i.id));
  } else if(i.has_pdf){actionButton(item,'Scarica PDF',()=>openPdf(i.id))}
  else if(i.status==='assigned'&&desired!=='azienda'){actionButton(item,'Entra nella videovisita',async()=>{const r=await call('video_link',{id:i.id});if(r.url)window.open(r.url,'_blank','noopener');else msg('Il medico non ha ancora avviato la videovisita. Riprova tra qualche istante.')})}
 });
}
function actionButton(parent,title,callback){const b=make('button',parent,title);b.type='button';b.className='small-btn';b.addEventListener('click',async()=>{b.disabled=true;try{await callback()}catch(e){msg(e.message,true)}finally{b.disabled=false}})}
async function refreshList(){
 const result=await call('list');
 if(desired==='azienda'){
  const x=result.counts||{};fill($('#counts'),'Iscritti: '+(x.registered==='<5'?'meno di 5':(x.registered||0))+' · Consultazioni del mese: '+(x.used==='<5'?'meno di 5':(x.used||0))+' · Quota: '+(x.quota||0));
 }
 showItems(result.requests||[]);
}
async function openPdf(id){const r=await call('pdf',{id});if(r.url){const a=document.createElement('a');a.href=r.url;a.target='_blank';a.rel='noopener noreferrer';a.click()}}
async function openDetail(id){
 const result=await call('detail',{id});
 const d=$('#doctor-detail');d.hidden=false;
 fill($('#clinical-view'),Object.entries(result.clinical||{}).filter(([k])=>k!=='consent').map(([k,v])=>k+': '+String(v)).join('\n'));
 d.dataset.id=id;
 let v=$('#video-box');if(!v){v=document.createElement('div');v.id='video-box';$('#clinical-view').after(v)}
 v.replaceChildren();actionButton(v,'Avvia videovisita',async()=>{const r=await call('video_start',{id});if(r.url){window.open(r.url,'_blank','noopener');msg('Videovisita avviata: il paziente può entrare dalla sua area riservata.')}});
 d.scrollIntoView({behavior:'smooth'});
}
$('#doctor-form')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const f=e.currentTarget;const id=$('#doctor-detail').dataset.id;
 if(!f.elements.namedItem('confirmed').checked){msg('Conferma medica obbligatoria.',true);return}
 try{const x=await call('complete',{id,assessment:f.elements.namedItem('assessment').value,indications:f.elements.namedItem('indications').value,prescription:f.elements.namedItem('prescription')?.value||'',confirmed:true});
 if(x.completed){msg('Risposta disponibile nell’area riservata.');$('#doctor-detail').hidden=true;f.reset();await refreshList()}}
 catch(err){msg(err.message,true)}
});
form?.addEventListener('submit',async e=>{
 e.preventDefault();const p=data();
 if(!p.consent){msg('Devi acquisire il consenso prima dell’invio.',true);return}
 if(!p.firstName||!p.lastName||!p.birthDate||!p.sex||!p.reason||!p.symptoms){msg('Completa tutti i dati obbligatori.',true);return}
 try{
  const check=await call('check-emergency',p);
  if(check.urgent){msg(check.message,true);return}
  const x=await call('submit',p);form.reset();msg('Richiesta acquisita. Codice: '+x.id.slice(0,8).toUpperCase());await refreshList();
 }catch(err){msg(err.message,true)}
});
async function init(){
 try{
  if(!await ensure())return;
  identity=await call('session');
  if(identity.role!==desired){msg('Questo account non è abilitato a questa area.',true);return}
  auth.hidden=true;content.hidden=false;fill($('#welcome'),identity.name||'Area riservata');
  await refreshList();
 if(desired==='admin')await adminPanel();
 }catch(e){msg(e.message,true)}
}
init();

async function adminPanel(){
 const section=make('section',content);make('h2',section,'Gestione organizzazioni e medici');
 const snapshot=await call('admin_list');
 make('p',section,'Consultazioni: '+snapshot.total+' · Ritardi: '+snapshot.late);
 const nc=make('form',section);make('h3',nc,'Nuova azienda (4 € al mese per dipendente)');
 make('label',nc,'Ragione sociale');const cn=make('input',nc);cn.required=true;cn.minLength=2;
 make('label',nc,'Numero di dipendenti nel contratto (minimo 10)');const ce=make('input',nc);ce.type='number';ce.min='10';ce.required=true;
 const cp=make('p',nc,'');ce.addEventListener('input',()=>{const n=Number(ce.value)||0;fill(cp,n>=10?'Canone: '+(n*4).toLocaleString('it-IT')+' € al mese · consulti compresi: '+Math.max(5,Math.ceil(n/4))+' al mese'+(n>100?' · risposta prioritaria entro 4 ore':''):'')});
 make('button',nc,'Crea azienda');
 nc.addEventListener('submit',async e=>{e.preventDefault();const n=Math.floor(Number(ce.value));if(!(n>=10))return msg('Minimo 10 dipendenti.',true);
  const a=new Uint8Array(12);crypto.getRandomValues(a);const code=Array.from(a,b=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b%32]).join('').replace(/(.{4})(?=.)/g,'$1-');
  const r=await call('admin',{operation:'create_company',data:{name:cn.value.trim(),plan:n>100?'Grande':n>20?'Media':'Piccola',employee_limit:n,quota:Math.max(5,Math.ceil(n/4)),code}});
  if(r&&r.ok){fill(cp,'Azienda creata (sospesa finché non la attivi). Codice per i dipendenti, da consegnare all\'azienda: '+code+' — annotalo ora, non sarà più visibile.');nc.reset()}});
 for(const [role,key] of [['farmacia','pharmacies'],['azienda','companies'],['medico','doctors']]){
 make('h3',section,role);
 for(const item of snapshot[key]||[]){
 const row=make('article',section);make('p',row,item.name+' · '+(item.active?'Attivo':'Sospeso'));
 actionButton(row,item.active?'Sospendi':'Attiva',async()=>{await call('admin',{operation:'set_active',data:{role,id:item.id,active:!item.active}});section.remove();await adminPanel()});
 }
 }
}
