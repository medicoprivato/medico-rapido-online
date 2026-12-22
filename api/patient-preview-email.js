import { createHash, timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";
import { validateAnamnesis } from "../lib/validate-anamnesis.js";

const keyHash=Buffer.from("424809f4adc367c7402f22e5612702fc2b204f29fabda79dc3c3c362eff612ce","hex");
const recipient="abolzon05@gmail.com";
const recent=[];
let inFlight=false;
const clean=(value,limit=1000)=>String(value||"").trim().slice(0,limit);
const escapeHtml=value=>clean(value,8000).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
const answer=value=>value?.answer==="no"?"Nessuno/a":clean(value?.detail,1500);

const commercialRecent=[];
async function commercial(req,res,body){
  if(!["https://www.medicosubitoitalia.com","https://medicosubitoitalia.com"].includes(req.headers.origin))return res.status(403).json({error:"Origine non consentita."});
  if(body.website)return res.status(400).json({error:"Richiesta non valida."});
  const fields=["organization","location","contact","phone","email","plan"];
  if(!["farmacia","rete"].includes(body.kind)||body.privacy!==true||fields.some(k=>typeof body[k]!=="string"||!body[k].trim()||body[k].length>200)||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)||/[\r\n]/.test(body.email))return res.status(400).json({error:"Completa correttamente tutti i campi."});
  const now=Date.now();while(commercialRecent.length&&commercialRecent[0]<now-3600000)commercialRecent.shift();
  if(commercialRecent.length>=10)return res.status(429).json({error:"Limite temporaneo raggiunto. Riprova più tardi."});
  commercialRecent.push(now);
  try{
    const user=(process.env.GMAIL_USER||"").trim(),pass=(process.env.GMAIL_APP_PASSWORD||"").replace(/\s+/g,"");
    if(!user||!pass)throw new Error("SMTP unavailable");
    const mail=nodemailer.createTransport({service:"gmail",auth:{user,pass}});
    await mail.sendMail({from:user,to:"supportomedicosubito@gmail.com",replyTo:body.email,subject:"Richiesta commerciale Medico Subito - "+body.kind,text:["Organizzazione: "+body.organization,"Località / regioni: "+body.location,"Referente: "+body.contact,"Telefono: "+body.phone,"Email: "+body.email,"Piano / numero sedi: "+body.plan].join("\n")});
    return res.status(200).json({ok:true});
  }catch(e){return res.status(503).json({error:"Invio non riuscito. Riprova oppure scrivi a supportomedicosubito@gmail.com."});}
}

export default async function handler(req,res){
  if(req.query?.__visit_route==='1'){const {default:track}=await import('../lib/track-visit.js');return track(req,res);}

  res.setHeader("Cache-Control","no-store, private");
  if(req.method!=="POST")return res.status(405).json({error:"Metodo non consentito."});
  const body=req.body||{};
  if(body.action==='pharmacy-commercial')return commercial(req,res,body);
  const hash=createHash("sha256").update(clean(body.previewKey,200).toLowerCase()).digest();
  if(!timingSafeEqual(hash,keyHash))return res.status(401).json({error:"Accesso di prova non autorizzato."});
  const validation=validateAnamnesis(body);
  if(validation)return res.status(400).json({error:validation});
  if(body.consenso!==true||body.teleConsenso!==true||body.esecConsenso!==true)return res.status(400).json({error:"Completa i consensi."});
  const now=Date.now();
  while(recent.length&&recent[0]<now-3600000)recent.shift();
  if(inFlight||recent.length>=5)return res.status(429).json({error:"Limite temporaneo degli invii di prova raggiunto."});
  if(!(process.env.GMAIL_USER || "").trim()||!(process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, ""))return res.status(503).json({error:"Invio email non configurato."});
  recent.push(now);inFlight=true;
  try{
    const mail=nodemailer.createTransport({service:"gmail",auth:{user:(process.env.GMAIL_USER || "").trim(),pass:(process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "")}});
    const from="Medico Subito <"+(process.env.GMAIL_USER || "").trim()+">";
    const name=escapeHtml(body.patientName);
    await mail.sendMail({from,to:recipient,subject:"[TEST] Medico Subito - richiesta ricevuta",html:"<p>Gentile "+name+", la tua richiesta è stata ricevuta. Un medico la valuterà e risponderà entro 24 ore.</p><p>Per le emergenze chiama il 118.</p><hr><p><strong>Simulazione:</strong> nessuna prestazione sanitaria, nessun addebito.</p>"});
    let summarySent=false;
    try{
      const repro=(body.anamnesis.reproductiveStatus||[]).map(x=>({no:"No",pregnancy:"Gravidanza",breastfeeding:"Allattamento",not_applicable:"Non applicabile",unknown:"Non so / possibile gravidanza"})[x]).join(", ")||"Non indicato";
      const rows=[["Nome e cognome",body.patientName],["Data di nascita",body.dateOfBirth],["Codice fiscale",body.noItalianCF?"Non posseduto":body.codiceFiscale],["Paese di nascita",body.noItalianCF?body.birthCountry:"Non richiesto"],["Email di ricezione",recipient],["Telefono",body.phone],["Tipo di richiesta",body.tipo],["Motivo della richiesta",body.patientText],["Allergie",answer(body.anamnesis.allergies)],["Farmaci",answer(body.anamnesis.medications)],["Patologie",answer(body.anamnesis.conditions)],["Gravidanza/allattamento",repro],["Consensi e dichiarazione maggiore età","Confermati"],["Archivio digitale",body.archivioReferti===true?"Sì":"No"]];
      await mail.sendMail({from,to:recipient,subject:"[TEST] Medico Subito - riepilogo richiesta di prova",html:"<h2>Richiesta di prova, non clinica</h2><p>Nessun pagamento e nessun caso registrato. Solo dati fittizi inseriti durante la simulazione.</p>"+rows.map(([label,value])=>"<p><strong>"+escapeHtml(label)+":</strong> "+escapeHtml(value)+"</p>").join("")});
      summarySent=true;
    }catch(error){/* No clinical data or credentials in logs. */}
    return res.status(200).json({ok:true,summarySent});
  }catch(error){console.error("Preview SMTP failure",{code:error.code,responseCode:error.responseCode});return res.status(503).json({error:"Non è stato possibile inviare la conferma di prova. Nessun addebito."});}
  finally{inFlight=false;}
}

