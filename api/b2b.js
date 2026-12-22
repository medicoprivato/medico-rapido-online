import {createClient} from '@supabase/supabase-js';
import {danger,enabled} from '../lib/pharmacy-secretariat.mjs';
import {validateSubmission} from '../lib/b2b-rules.mjs';

const RPC={video_start:'b2b_video_start',video_link:'b2b_video_link',session:'b2b_identity',list:'b2b_requests',submit:'b2b_submit',claim:'b2b_claim',detail:'b2b_detail',complete:'b2b_complete',pdf:'b2b_pdf_key',enroll:'b2b_enroll',admin:'b2b_admin_manage',admin_list:'b2b_admin_snapshot'};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_ORIGIN='https://www.medicosubitoitalia.com';
function safeError(e){return String(e?.message||e).slice(0,100)}
async function mail(to,kind,priority,dueAt){
 if(!to||!process.env.GMAIL_USER||!process.env.GMAIL_APP_PASSWORD)return false;
 const nodemailer=(await import('nodemailer')).default;
 const transport=nodemailer.createTransport({service:'gmail',auth:{user:process.env.GMAIL_USER,pass:process.env.GMAIL_APP_PASSWORD}});
 const title=kind==='ready'?'Risposta disponibile in area riservata':kind==='doctor-reminder'?'Richiesta medica in scadenza':kind==='admin-late'?'Richiesta in ritardo':'Nuova richiesta in coda';
 const due=dueAt?new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',dateStyle:'short',timeStyle:'short'}).format(new Date(dueAt)):'';
 await transport.sendMail({from:process.env.GMAIL_USER,to,subject:'Medico Subito – '+title,text:kind==='ready'?'La risposta è disponibile nella tua area riservata. '+PUBLIC_ORIGIN+'/area-farmacia':title+'. Priorità '+(priority?'alta':'ordinaria')+'. Scadenza: '+due+'. Accedi a '+PUBLIC_ORIGIN+'/area-medico'});
 return true;
}
async function rpc(token,action,payload={}){
 const response=await fetch(process.env.SUPABASE_URL+'/rest/v1/rpc/'+RPC[action],{
  method:'POST',headers:{'Content-Type':'application/json',apikey:process.env.SUPABASE_SERVICE_ROLE_KEY,Authorization:'Bearer '+token},body:JSON.stringify(payload),cache:'no-store'});
 const raw=await response.text();let data;try{data=raw?JSON.parse(raw):null}catch{data=null}
 if(!response.ok){const err=new Error('Operazione non consentita o non valida');err.status=response.status;throw err}
 return data;
}
function createAdmin(){return createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}})}
async function makePdf(clinical,doctor,assessment,indications,id,submitted,prescription=''){
 const {PDFDocument,StandardFonts,rgb}=await import('pdf-lib');
 const doc=await PDFDocument.create();const font=await doc.embedFont(StandardFonts.Helvetica);
 const bold=await doc.embedFont(StandardFonts.HelveticaBold);const pages=[];let page,y;
 const next=()=>{page=doc.addPage([595,842]);pages.push(page);y=798};
 const clean=s=>String(s??'').normalize('NFC').replace(/[^\x20-\x7e\u00a0-\u00ff]/g,' ').replace(/\s+/g,' ').trim();
 function write(label,value,strong=false){
  const text=clean(label+(value===undefined?'':': '+value));const width=92;let remaining=text;
  while(remaining){if(y<65)next();let chunk=remaining.slice(0,width);if(chunk.length===width&&remaining.length>width){const cut=chunk.lastIndexOf(' ');if(cut>15)chunk=chunk.slice(0,cut)}page.drawText(chunk,{x:44,y,size:strong?12:10,font:strong?bold:font,color:rgb(.08,.16,.24)});y-=strong?21:16;remaining=remaining.slice(chunk.length).trim()}
  y-=7;
 }
 next();
 write('MEDICO SUBITO',undefined,true);
 write('Consulto medico scritto',undefined,true);
 write('Medico',doctor.name);
 write('Iscrizione ordine',doctor.medical_order);
 write('Numero iscrizione',doctor.registration);
 write('Codice verifica',id);
 write('Richiesta',new Date(submitted).toLocaleString('it-IT',{timeZone:'Europe/Rome'}));
 write('Risposta',new Date().toLocaleString('it-IT',{timeZone:'Europe/Rome'}));
 write('Paziente',String(clinical.firstName||'')+' '+String(clinical.lastName||''));
 write('Data di nascita',clinical.birthDate);
 write('Sesso',clinical.sex);
 write('Quesito',clinical.reason);
 write('Sintomi',clinical.symptoms);
 write('Valutazione medica',assessment);
 write('Indicazioni',indications);
 if(prescription)write('Prescrizione',prescription);
 write('AVVERTENZA','Consulto a distanza basato sulle informazioni fornite, senza esame obiettivo. In caso di peggioramento o sintomi nuovi rivolgersi al medico o al 112.');
 write('Conferma','Testo esaminato e confermato dal medico. Questo PDF non costituisce una firma digitale qualificata.');
 return Buffer.from(await doc.save());
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store, private');res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'none'");
 if(!enabled())return res.status(404).json({error:'Servizio non disponibile'});
 if(req.method!=='POST')return res.status(405).end();
 const action=String(req.query?.action||'');
 if(!['session','list','submit','claim','detail','complete','pdf','check-emergency','enroll','admin','admin_list','tick','video_start','video_link','config'].includes(action))return res.status(404).end();
 if(action==='config')return res.status(200).json({url:process.env.SUPABASE_URL||'',key:process.env.SUPABASE_PUBLISHABLE_KEY||''});
 if(action==='tick'){
  const secret=process.env.B2B_TICK_SECRET;
  if(!secret||secret.length<32||req.headers['x-b2b-tick-secret']!==secret)return res.status(403).end();
  try{
   const admin=createAdmin();
   const {error:fillError}=await admin.rpc('b2b_outbox_fill');if(fillError)throw fillError;
   const {data:rows,error:batchError}=await admin.rpc('b2b_outbox_batch');if(batchError)throw batchError;
   let sent=0;
   for(const row of rows||[]){
    const {data:userData,error:userError}=await admin.auth.admin.getUserById(row.recipient);
    if(userError||!userData?.user?.email)continue;
    try{if(await mail(userData.user.email,row.kind,row.priority,row.due_at)){
      const {error:sentError}=await admin.rpc('b2b_outbox_sent',{p_id:row.id});if(!sentError)sent++;
    }}catch{}
   }
   return res.status(200).json({processed:sent,pending:(rows||[]).length-sent});
  }catch{return res.status(503).json({error:'Notifiche non disponibili'})}
 }
 const token=/^Bearer (\S+)$/.exec(req.headers.authorization||'')?.[1];
 if(!token)return res.status(401).json({error:'Accesso richiesto'});
 const body=req.body&&typeof req.body==='object'&&!Array.isArray(req.body)?req.body:{};
 try{
  const admin=createAdmin();
  const {data:auth,error:authError}=await admin.auth.getUser(token);
  if(authError||!auth?.user)return res.status(401).json({error:'Sessione non valida'});
  const identity=await rpc(token,'session');
  if(action==='enroll'){
   if(!body.code||String(body.code).length>128)return res.status(422).json({error:'Codice aziendale non valido'});
   const result=await rpc(token,'enroll',{p_code:String(body.code)});
   return res.status(200).json({enrolled:result});
  }
  if(!identity?.active)return res.status(403).json({error:'Account non attivo'});
  if(action==='admin'||action==='admin_list'){
   if(identity.role!=='admin')return res.status(403).end();
   if(action==='admin_list')return res.status(200).json(await rpc(token,'admin_list'));
   const allowed=['create_pharmacy','create_company','assign_user','set_active'];
   if(!allowed.includes(body.operation))return res.status(422).end();
   return res.status(200).json(await rpc(token,'admin',{p_action:body.operation,p_data:body.data||{}}));
  }
  if(action==='session')return res.status(200).json({role:identity.role,name:identity.name||'',plan:identity.plan||''});
  if(action==='check-emergency'){
   const urgent=danger(Object.values(body).filter(v=>typeof v==='string').join(' '));
   return res.status(200).json({urgent,message:urgent?'Situazione potenzialmente urgente: chiamare subito il 112':null});
  }
  if(action==='submit'){
   if(!['farmacia','dipendente'].includes(identity.role))return res.status(403).end();
   if(JSON.stringify(body).length>18000)return res.status(413).json({error:'Contenuto troppo grande'});
   const invalid=validateSubmission(body);
   if(invalid)return res.status(422).json({error:invalid==='emergency'?'Situazione potenzialmente urgente: chiamare subito il 112':invalid});
   const id=await rpc(token,'submit',{payload:body});
   return res.status(201).json({id,status:'submitted'});
  }
  if(action==='list')return res.status(200).json(await rpc(token,'list'));
  if(!uuid.test(String(body.id||'')))return res.status(422).json({error:'Identificativo non valido'});
  const id=body.id;
  if(action==='claim'){if(identity.role!=='medico')return res.status(403).end();return res.status(200).json({claimed:await rpc(token,'claim',{p_id:id})})}
  if(action==='detail')return res.status(200).json(await rpc(token,'detail',{p_id:id}));
  if(action==='video_start'){if(identity.role!=='medico')return res.status(403).end();return res.status(200).json({url:await rpc(token,'video_start',{p_id:id})})}
  if(action==='video_link')return res.status(200).json({url:await rpc(token,'video_link',{p_id:id})});
  if(action==='pdf'){
   const key=await rpc(token,'pdf',{p_id:id});
   const {data,error}=await admin.storage.from('b2b-private').createSignedUrl(key,60);
   if(error||!data?.signedUrl)throw new Error('Documento non disponibile');
   return res.status(200).json({url:data.signedUrl,expiresIn:60});
  }
  if(action==='complete'){
   if(identity.role!=='medico')return res.status(403).end();
   const assessment=String(body.assessment||'').trim(),indications=String(body.indications||'').trim(),prescription=String(body.prescription||'').trim().slice(0,4000);
   if(body.confirmed!==true||assessment.length<8||indications.length<8||assessment.length>8000||indications.length>8000)return res.status(422).json({error:'Conferma e valutazione complete obbligatorie'});
   const detail=await rpc(token,'detail',{p_id:id});
   if(detail.status!=='assigned'||detail.assignedTo!==auth.user.id)return res.status(403).end();
   if(!identity.name||!identity.medical_order||!identity.registration)return res.status(422).json({error:'Anagrafica professionale incompleta'});
   const pdf=await makePdf(detail.clinical,identity,assessment,indications,id,detail.submittedAt,prescription);
   const key='responses/'+id+'.pdf';
   const uploaded=await admin.storage.from('b2b-private').upload(key,pdf,{contentType:'application/pdf',upsert:false});
   if(uploaded.error)throw new Error('Salvataggio PDF non riuscito');
   let done=false;
   try{done=await rpc(token,'complete',{p_id:id,p_pdf_key:key})}catch(e){throw e}
   if(!done){await admin.storage.from('b2b-private').remove([key]);return res.status(409).json({error:'Richiesta non assegnata'})}
   return res.status(200).json({completed:true});
  }
 }catch(e){return res.status(e.status===401?401:e.status===403?403:503).json({error:e.status===401?'Accesso non consentito':e.status===403?'Operazione non consentita':'Operazione non disponibile'})}
}
