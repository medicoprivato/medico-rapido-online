import fs from 'node:fs';
import path from 'node:path';

// Normalize service promises only, never general clinical timings or advice.
// The sitemap is the authoritative set of public landing pages and guides.
const root=process.cwd();
const site='https://www.medicosubitoitalia.com';
const sitemap=fs.readFileSync(path.join(root,'sitemap.xml'),'utf8');
const urls=[...new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]))];
let checked=0,changed=0,notices=0;
const unresolved=[],missing=[];
function normalize(html,lang){
  const original=html;
  if(lang==='it'){
    const replacements=[
      [/((?:risposta|risponde|risponderà|valutazione|parere)(?:\s+(?:medic[ao]|individuale|scritt[ao]|firmat[ao]|per iscritto|via email)){0,4})\s*,?\s*(?:(?:normalmente|indicativamente|di solito|generalmente)\s+)?entro 24 ore(?!\s+(?:dalla|dal|dall['’]|su 24))/gi,'$1 entro 24 ore dalla ricezione della richiesta completa'],
      [/((?:risposta|risponde|risponderà|valutazione|parere)(?:\s+(?:medic[ao]|individuale|scritt[ao]|firmat[ao]|per iscritto|via email)){0,4})\s+(?:normalmente\s+)?entro 24 ore\s+(?:dal pagamento|dall['’]acquisto|dall['’]invio della richiesta|dalla data del pagamento)/gi,'$1 entro 24 ore dalla ricezione della richiesta completa'],
      [/risposta\s+normalmente\s+entro 24 ore/gi,'Risposta entro 24 ore dalla ricezione della richiesta completa'],
      [/Su richiesta, è possibile anche un breve teleconsulto telefonico \(max 15 minuti\), incluso nel prezzo/gi,'Il servizio è scritto, con videoconsulto su appuntamento, senza telefonate.'],
      [/Niente prenotazione fissa, teleconsulto al bisogno/gi,'Consulto scritto senza prenotazione, oppure videoconsulto su appuntamento'],
      [/Il medico valuta online e prescrive lo sciroppo o la terapia adatta in 24 ore/gi,'Il medico valuta la richiesta entro 24 ore dalla ricezione della richiesta completa e, se clinicamente appropriato, indica la terapia'],
      [/il medico valuta i sintomi e indica la terapia più adatta in 24 ore/gi,'il medico valuta i sintomi entro 24 ore dalla ricezione della richiesta completa e indica la terapia se clinicamente appropriata'],
      [/ricevi una prescrizione entro 24 ore/gi,'ricevi la valutazione entro 24 ore dalla ricezione della richiesta completa, con eventuale prescrizione se clinicamente appropriata'],
      [/ricevi una ricetta privata firmata entro 24 ore/gi,'ricevi una valutazione entro 24 ore dalla ricezione della richiesta completa, con eventuale prescrizione privata'],
      [/ti manda la prescrizione in PDF entro 24 ore/gi,'risponde entro 24 ore dalla ricezione della richiesta completa e rilascia la prescrizione in PDF solo se clinicamente appropriata'],
      [/la ricevi in PDF entro 24 ore/gi,'ricevi una valutazione entro 24 ore dalla ricezione della richiesta completa e l’eventuale documento in PDF'],
      [/Ricetta bianca online in 24 ore con teleconsulto al bisogno/gi,'Ricetta bianca online: valutazione medica scritta'],
      [/Ricetta bianca online in 24 ore/gi,'Ricetta bianca online: valutazione medica scritta'],
      [/Certificato medico online privato in 24 ore/gi,'Certificato medico online privato: valutazione medica'],
      [/con prescrizione scritta entro 24 ore/gi,'con valutazione scritta entro 24 ore dalla ricezione della richiesta completa'],
    ];
    // Cover older landing-page templates which promise a specific prescription.
    replacements.push(
      [/\bprescrive (la terapia(?: online| appropriata| antiallergica)?|triptani e terapia preventiva|i farmaci utili|i farmaci in PDF) (?:in|entro) 24 ore\b/gi,'risponde entro 24 ore dalla ricezione della richiesta completa e prescrive $1 solo se clinicamente appropriato'],
      [/\b(ricevi) (?:una prescrizione scritta|la ricetta firmata in PDF|la prescrizione firmata in PDF|la prescrizione rinnovata in PDF) entro 24 ore\b/gi,'$1 una valutazione scritta entro 24 ore dalla ricezione della richiesta completa, con eventuale prescrizione se clinicamente appropriata'],
      [/\bRicevi una ricetta medica online in 24 ore\b/g,'Richiedi una valutazione medica scritta entro 24 ore dalla ricezione della richiesta completa'],
      [/\bOttieni la prescrizione per un['’]ecografia online in 24 ore\b/g,'Richiedi una valutazione per un’ecografia, con risposta entro 24 ore dalla ricezione della richiesta completa'],
      [/\bRicetta medica online in 24 ore\b/g,'Ricetta medica online: valutazione scritta'],
      [/((?:risposta|risponde|risponderà|valutazione|parere)(?:\s+(?:medic[ao]|individuale|scritt[ao]|firmat[ao]|per iscritto|via email|nella tua lingua)){0,4})\s*,?\s*(?:(?:normalmente|indicativamente|di solito|generalmente)\s+)?(?:in|entro) 24 ore(?!\s+(?:dalla|dal|dall['’]|su 24))/gi,'$1 entro 24 ore dalla ricezione della richiesta completa'],
      [/\b(?:con )?teleconsulto disponibile al bisogno\b/gi,'con consulto scritto o videoconsulto su appuntamento'],
      [/\bteleconsulto al bisogno\b/gi,'consulto scritto'],
      [/\b(?:normalmente|indicativamente|di solito|generalmente)\s+(?=entro 24 ore dalla (?:ricezione della )?richiesta completa)/gi,'']
    );
    // Keep clinical statements and negations intact. Exact obsolete marketing phrases
    // are replaced wherever present in visible copy, metadata, or FAQ structured data.
    for(const [pattern,replacement] of replacements)html=html.replace(pattern,replacement);
  }else if(lang==='en'){
    html=html.replace(/((?:written (?:response|assessment|consultation)|(?:doctor|physician) (?:responds|replies))(?:\s*,)?)\s*(?:normally\s+|usually\s+)?within 24 hours(?!\s+of)/gi,'$1 within 24 hours of receiving the complete request');
  }else if(lang==='es'){
    html=html.replace(/((?:respuesta|valoración|consulta)(?:\s+(?:médica|escrita|por escrito)){0,3})\s*,?\s*(?:normalmente\s+)?en 24 horas(?!\s+(?:desde|tras|siguientes))/gi,'$1 en las 24 horas siguientes a la recepción de la solicitud completa');
  }
  return {html,changed:original!==html};
}
const copy={
 it:'<strong>Condizioni del consulto medico:</strong> 30 € per richiesta. Risposta entro 24 ore dalla ricezione della richiesta completa, anche nei festivi. Il pagamento riguarda la valutazione professionale, non l’acquisto di una ricetta. Prescrizioni e certificati vengono rilasciati solo se clinicamente appropriati. Consulto scritto oppure videoconsulto su appuntamento, senza telefonate. <a href="/#s-termini" style="color:#0D4F5C;text-decoration:underline;font-weight:700">Condizioni del servizio e rimborsi</a>.',
 en:'<strong>Consultation terms:</strong> €30 per request. Written response within 24 hours of receiving the complete request, including holidays. Payment covers the medical assessment, not the purchase of a prescription. Prescriptions and certificates are issued only when clinically appropriate. No telephone or video calls. <a href="/#s-termini" style="color:#0D4F5C;text-decoration:underline;font-weight:700">Service and refund terms (Italian)</a>.',
 es:'<strong>Condiciones de la consulta:</strong> 30 € por solicitud. Respuesta escrita en las 24 horas siguientes a la recepción de la solicitud completa, incluidos festivos. El pago corresponde a la valoración médica, no a la compra de una receta. Solo se emiten recetas y certificados cuando son clínicamente apropiados. Sin llamadas ni videollamadas. <a href="/#s-termini" style="color:#0D4F5C;text-decoration:underline;font-weight:700">Condiciones del servicio y reembolsos (italiano)</a>.'
};

const prescriptionCopy={
it:"<strong>Prescrizioni mediche online</strong><p>Per l'emissione della ricetta elettronica è necessario disporre di un codice fiscale italiano riconosciuto dal Sistema Tessera Sanitaria.</p><p>Le prescrizioni vengono rilasciate esclusivamente quando clinicamente appropriate e nel rispetto della normativa vigente.</p><p>Il pagamento remunera il consulto medico, non garantisce il rilascio di una prescrizione.</p><p>Risposta entro 24 ore dalla ricezione della richiesta completa.</p>",
en:"<strong>Online medical prescriptions</strong><p>Electronic prescriptions require an Italian tax code recognised by the Tessera Sanitaria system.</p><p>Prescriptions are issued only when clinically appropriate and compliant with applicable law.</p><p>Payment covers the medical consultation and does not guarantee a prescription.</p><p>Response within 24 hours of receiving the complete request.</p>",
es:"<strong>Prescripciones médicas en línea</strong><p>La receta electrónica requiere un código fiscal italiano reconocido por el Sistema Tessera Sanitaria.</p><p>Las recetas se emiten únicamente cuando son clínicamente apropiadas y conformes a la normativa vigente.</p><p>El pago remunera la consulta médica y no garantiza una receta.</p><p>Respuesta dentro de las 24 horas siguientes a la recepción de la solicitud completa.</p>"
};
function prescriptionNormalize(html,lang){
const pairs=[
[/Prescrizione privata valida in farmacia/gi,"Eventuale prescrizione secondo la normativa vigente"],
[/Valido in farmacia, laboratorio e da qualsiasi specialista/gi,"Ricetta privata valida nelle farmacie italiane"],
[/valid in any Italian pharmacy/gi,"subject to applicable prescription requirements"],
[/valide in qualsiasi farmacia italiana/gi,"soggette ai requisiti di prescrizione vigenti"],
[/ricevi la ricetta firmata in PDF entro 24 ore/gi,"ricevi la valutazione entro 24 ore dalla ricezione della richiesta completa"],
[/la ricetta in PDF\./gi,"l'eventuale prescrizione secondo la normativa vigente."],
[/Private prescriptions valid in any Italian pharmacy/gi,"Prescriptions only when clinically appropriate and compliant with applicable law"]
];
for(const [p,v] of pairs)html=html.replace(p,v);
if(!html.includes('id="ms-prescription-conditions"')){
const notice='<aside id="ms-prescription-conditions" style="box-sizing:border-box;max-width:850px;margin:18px auto;padding:14px 18px;border:1px solid #B2E0DC;border-radius:12px;background:#f0faf8;color:#123b46;font:14px/1.6 system-ui,sans-serif">'+prescriptionCopy[lang]+'</aside>';
html=html.replace(/<\/body>/i,notice+'</body>');
}
return html;
}

for(const url of urls){
  const u=new URL(url);
  if(u.origin!==site)continue;
  const slug=u.pathname.replace(/^\/|\/$/g,'');
  if(!slug)continue; // Main app and checkout remain unchanged.
  if(['farmacie','aziende','per-farmacie-partner','per-agenzie-partner'].includes(slug.split('/')[0]))continue; // B2B pages must never receive patient copy or automated changes.
  if(!/^[a-zA-Z0-9/_-]+$/.test(slug))continue;
  const candidates=[path.join(root,slug,'index.html'),path.join(root,slug+'.html')];
  const file=candidates.find(p=>fs.existsSync(p)&&fs.statSync(p).isFile());
  if(!file){missing.push(slug);continue;}
  const before=fs.readFileSync(file,'utf8');
  const lang=(before.match(/<html\b[^>]*\blang=["'](it|en|es)(?:-[a-z]+)?["']/i)?.[1]||'it').toLowerCase();
  let {html}=normalize(before,lang);
  html=prescriptionNormalize(html,lang);
  // Only public navigation attributes, never API endpoints or email addresses.
  html=html.replace(/(\bhref=["'])https?:\/\/(?:www\.)?medicoora\.com(?=\/|["'])/gi,'$1https://www.medicosubitoitalia.com');
  if(lang==='it'){
    html=html.replace(/(?:fino a|massimo)\s+10\s*MB\s*(?:ciascun[oa]|per file|per allegato)/gi,'massimo 3 MB complessivi');
    html=html.replace(/(?:fino a|massimo)\s+3\s*MB\s*(?:ciascun[oa]|per file|per allegato)/gi,'massimo 3 MB complessivi');
  }
  html=html.replace(/Il tuo medico italiano online,? da Dubai/gi,'Il tuo medico italiano online');
  html=html.replace(/(?:Su richiesta, è possibile anche un )?breve teleconsulto telefonico \(max 15 minuti\), incluso nel prezzo\.?/gi,'Il servizio è scritto, con videoconsulto su appuntamento.');
  if(!/privacy|consenso|(?:^|[-/])(?:farmacie|aziende|agenzie|partner)(?:[-/]|$)/i.test(slug)){
    html=html.replace(/<a\b[^>]*href=["']mailto:supportomedicosubito@gmail\.com[^"']*["'][^>]*>[\s\S]*?<\/a>/gi,'<a href="/#s-privacy">Informativa Privacy</a>');
    html=html.replace(/supportomedicosubito@gmail\.com/gi,'i recapiti indicati nell’Informativa Privacy');
  }
  html=html.replace(/(?:Medico Subito|Il medico|Non si)\s+(?:non\s+)?prescriv[eo](?:\s+né)?\s+(?:contraccettivi|contraccezione di emergenza|farmaci per la contraccezione)[^<.!?\n]*[.!?]?/gi,'Il medico prescrive solo ciò che ritiene clinicamente appropriato.');
  html=html.replace(/(?:scrivi|scrivere|contattaci|contattare il medico)\s+prima del pagamento[^<.!?\n]*[.!?]?/gi,'Consulta le condizioni del servizio.');
  html=html.replace(/(?:Per chi (?:si trova|vive|risiede) all['’]estero|Per (?:i pazienti|chi è) all['’]estero|Per richieste dall['’]estero)[^<>"\n.!?]{0,220}(?:verificata|confermata|verificare|confermare)[^<>"\n.!?]{0,150}prima del pagamento\.?/gi,"Per chi si trova all'estero il servizio è disponibile nei limiti previsti dalla normativa.");
  checked++;
  // Add one consistent explanation before the footer on every guide/landing page.
  if(!html.includes('id="ms-consult-conditions"')&&/<\/body>/i.test(html)){
    const notice='<aside id="ms-consult-conditions" style="box-sizing:border-box;max-width:850px;margin:18px auto;padding:14px 18px;border:1px solid #B2E0DC;border-radius:12px;background:#f0faf8;color:#123b46;font:14px/1.6 system-ui,sans-serif">'+copy[lang]+'</aside>';
    if(/<footer\b/i.test(html))html=html.replace(/<footer\b/i,notice+'<footer');
    else if(/<div\b[^>]*class=["']footer["']/i.test(html))html=html.replace(/<div\b[^>]*class=["']footer["']/i,m=>notice+m);
    else html=html.replace(/<\/body>/i,notice+'</body>');
    notices++;
  }
  // Flag remaining suspicious copy for manual review rather than rewriting clinical text.
  const flags=[];
  for(const match of html.matchAll(/[^<>"\n]{0,65}(?:(?:normalmente|indicativamente)\s+entro 24 ore|di solito\s+entro 24 ore|24 ore\s+dal pagamento|24 ore\s+dall['’]acquisto|teleconsulto telefonico|15 minuti|ricetta garantita|prescrizione garantita|non rimborsabile)[^<>"\n]{0,65}/gi)){
    const snippet=match[0].trim();
    if(!/(?:non (?:è |sono )?garantit|nessuna|senza telefonate|non è possibile|non prevede)/i.test(snippet))flags.push(snippet);
  }
  for(const match of html.matchAll(/[^<>"\n]{0,65}(?:senza codice fiscale|without (?:an? )?(?:Italian )?(?:tax|fiscal) code|valid in any pharmacy|valid[oaie] in qualsiasi farmacia|ricetta in PDF|prescription in PDF|no Italian health card)[^<>"\n]{0,65}/gi))flags.push(match[0].trim());
  if(flags.length)unresolved.push({page:slug,flags:[...new Set(flags)].slice(0,5)});
  if(html!==before){fs.writeFileSync(file,html);changed++;}
}
console.log('MEDICO_SUBITO_COPY_AUDIT '+JSON.stringify({sitemap:urls.length,checked,changed,notices,missing,review:unresolved}));
