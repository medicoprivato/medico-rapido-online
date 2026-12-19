import {createClient} from '@supabase/supabase-js';
import {enabled,danger} from '../lib/pharmacy-secretariat.mjs';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store, private');
 res.setHeader('Referrer-Policy','no-referrer');
 if(!enabled())return res.status(404).end();
 if(req.method!=='POST')return res.status(405).end();
 const action=req.query?.action;
 if(!['session','check-emergency'].includes(action))return res.status(404).end();
 const token=/^Bearer (\S+)$/.exec(req.headers.authorization||'')?.[1];
 if(!token)return res.status(401).end();
 try{
 const client=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await client.auth.getUser(token);
 if(error||!data.user)return res.status(401).end();
 if(action==='session')return res.status(200).json({authenticated:true});
 const b=req.body||{};
 const urgent=danger([b.reason,b.symptoms,b.history,b.medications,b.allergies].map(v=>typeof v==='string'?v:'').join(' '));
 return res.status(200).json({urgent,message:urgent?'Situazione potenzialmente urgente: chiamare subito il 112':null});
 }catch{return res.status(503).json({error:'Servizio non disponibile'});}
}
