import nodemailer from "nodemailer";
const categories = new Set(["Problema con il pagamento","Richiesta di rimborso","Problema tecnico"]);
const recent = new Map();
export default async function handler(req,res){
  res.setHeader("Cache-Control","no-store, private");
  if(req.method!=="POST") return res.status(405).json({error:"Metodo non consentito."});
  const b=req.body||{};
  if(b.website) return res.status(400).json({error:"Richiesta non valida."});
  const {name,email,category,message,confirmed}=b;
  if(typeof name!=="string"||!name.trim()||name.length>150||typeof email!=="string"||email.length>254||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)||!categories.has(category)||typeof message!=="string"||!message.trim()||message.length>4000||confirmed!==true) return res.status(400).json({error:"Compila correttamente tutti i campi obbligatori."});
  const now=Date.now(); for(const [k,v] of recent) if(now-v.start>600000) recent.delete(k);
  const ip=String(req.headers["x-forwarded-for"]||"unknown").split(",")[0].trim();
  const v=recent.get(ip)||{start:now,count:0};
  if(v.count>=3||recent.size>=5000) return res.status(429).json({error:"Troppi invii. Riprova più tardi."});
  v.count++; recent.set(ip,v);
  if(!process.env.GMAIL_USER||!process.env.GMAIL_APP_PASSWORD) return res.status(503).json({error:"Invio temporaneamente non disponibile."});
  try{
    const mail=nodemailer.createTransport({service:"gmail",auth:{user:process.env.GMAIL_USER,pass:process.env.GMAIL_APP_PASSWORD}});
    await mail.sendMail({from:process.env.GMAIL_USER,to:"supportomedicosubito@gmail.com",replyTo:email,subject:"[Modulo sito] "+category,text:"Nome: "+name+"\nEmail: "+email+"\nCategoria: "+category+"\n\n"+message});
    return res.status(200).json({ok:true,message:"Messaggio inviato correttamente."});
  }catch(e){return res.status(503).json({error:"Invio non riuscito. Riprova più tardi."});}
}
