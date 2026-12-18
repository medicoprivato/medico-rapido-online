import { ImageResponse } from '@vercel/og';
import {mkdir,writeFile} from 'node:fs/promises';
const variants={
 farmacie:['Il medico per la tua farmacia','Consulto medico scritto con risposta prioritaria entro 1 ora, dalle 9 alle 20, 7 giorni su 7','medicosubitoitalia.com/farmacie'],
 aziende:['Il medico per la tua azienda','Valutazione medica scritta per dipendenti adulti di imprese e studi','medicosubitoitalia.com'],
 ginecologo:['Ginecologa online','Parere scritto su referti, menopausa e dubbi non urgenti','medicosubitoitalia.com'],
 blog:['Il blog di Medico Subito','Informazioni mediche chiare e affidabili','medicosubitoitalia.com'],
 default:['Medico Subito','Il tuo medico online','medicosubitoitalia.com']
};
const div=(style,children)=>({type:'div',props:{style,children}});
await mkdir('og-generated',{recursive:true});
for(const [key,[title,subtitle,url]] of Object.entries(variants)){
 const tree=div({display:'flex',flexDirection:'column',width:'100%',height:'100%',backgroundColor:'#0f4c5c',color:'white',padding:'54px 72px',fontFamily:'sans-serif'},[
 div({display:'flex',fontSize:38,fontWeight:700},['Medico ',div({color:'#ff9b49'},'Subito')]),
 div({display:'flex',width:110,height:8,backgroundColor:'#ed741b',marginTop:24},''),
 div({display:'flex',fontSize:72,fontWeight:700,lineHeight:1.1,marginTop:38},title),
 div({display:'flex',fontSize:38,lineHeight:1.3,marginTop:28},subtitle),
 div({display:'flex',fontSize:28,marginTop:'auto',color:'#ffcb96'},url)
 ]);
 const response=new ImageResponse(tree,{width:1200,height:630});
 const png=Buffer.from(await response.arrayBuffer());
 if(png.readUInt32BE(16)!==1200||png.readUInt32BE(20)!==630)throw Error('Invalid PNG dimensions');
 await writeFile('og-generated/'+key+'.png',png);
}
