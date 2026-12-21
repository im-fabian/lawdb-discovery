/* Standalone publication figures; no stylesheet or network resource required. */
(function(root){
'use strict';
const xml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'');
const fmt=n=>Number(n).toLocaleString('de-DE',{maximumFractionDigits:1});
// Conservative glyph weights avoid clipping wide capitals without relying on browser fonts.
const glyphWidth=c=>/[MW@%]/u.test(c)?1.9:/[A-ZÄÖÜ]/u.test(c)?1.45:/[ilI.,'!:;|]/u.test(c)?.55:1.15;
const wrap=(value,max)=>{
 const lines=[];let line='',used=0;
 for(const word of String(value).split(/\s+/u).filter(Boolean)){
  const size=[...word].reduce((n,c)=>n+glyphWidth(c),0);
  if(line&&used+1+size>max){lines.push(line);line='';used=0;}
  if(line){line+=' ';used+=1;}
  for(const c of word){const width=glyphWidth(c);if(used+width>max&&line){lines.push(line);line='';used=0;}line+=c;used+=width;}
 }
 if(line)lines.push(line);return lines.length?lines:[''];
};
function figure(series,db,shownSignals=series.signals||[]){
 const data=series.quarters, start=data.findIndex(([n])=>n>0);
 if(start<0) throw new Error('Keine Quartalsdaten für den Export.');
 const title=wrap(series.label,52), meta=wrap([series.court,series.type,series.subject].filter(Boolean).join(' · '),94);
 const top=155+title.length*34+(meta.length-1)*18, bottom=top+300, height=bottom+151;
 const width=1000,left=82,right=964, step=(right-left)/(data.length-start), x=i=>left+step*(i-start+.5);
 const peak=Math.min(100,Math.max(1,Math.ceil(Math.max(...data.map(([,a,b])=>a?100*b/a:0))))),y=v=>bottom-300*v/peak;
 const total=data.reduce((a,v)=>a.map((n,i)=>n+(v[i]||0)),[0,0,0]), metadata=series.type==='Rechtsgebiet';
 const out=['<svg xmlns="http://www.w3.org/2000/svg" width="180mm" height="'+(height/width*180).toFixed(2)+'mm" viewBox="0 0 '+width+' '+height+'" role="img" aria-labelledby="figure-title figure-description">', '<title id="figure-title">'+xml(series.court+' · '+series.label)+'</title><desc id="figure-description">Anteil je Quartal. Gestrichelte Linien: statistische Signale. Beige: weniger als 80 Prozent Abdeckung. Datenstand '+xml(db.asof)+'.</desc>', '<rect width="100%" height="100%" fill="white"/>','<g font-family="Arial, Helvetica, sans-serif" fill="#162d36">'];
 const text=(x,y,value,size=16,extra='')=>out.push('<text x="'+x+'" y="'+y+'" font-size="'+size+'" '+extra+'>'+xml(value)+'</text>');
 meta.forEach((s,i)=>text(36,35+i*18,s,15,'font-weight="700" fill="#006b60"'));
 title.forEach((s,i)=>text(36,78+i*34+(meta.length-1)*18,s,30,'font-family="Georgia, Times New Roman, serif"'));
 const summaryY=100+title.length*34+(meta.length-1)*18;
 [[36,'Treffer',fmt(total[2])],[260,metadata?'Urteile mit Rechtsgebiet':'Auswertbare Texte',fmt(total[1])],[600,'Gesamtanteil',total[1]?fmt(100*total[2]/total[1])+' %':'–']].forEach(([x,label,value])=>{text(x,summaryY-13,label,14,'fill="#506367"');text(x,summaryY+15,value,25)});
 data.forEach(([n,a],i)=>{if(i>=start&&n&&a/n<.8)out.push('<rect x="'+(x(i)-step/2)+'" y="'+top+'" width="'+step+'" height="300" fill="#f9e5cf"/>')});
 for(let i=0;i<=4;i++){const v=peak*i/4;out.push('<path d="M'+left+' '+y(v)+'H'+right+'" fill="none" stroke="#d4dad7"/>');text(left-10,y(v)+5,fmt(v)+' %',15,'text-anchor="end"')}
 const interval=Math.max(1,Math.ceil((data.length-start)/40));
 data.forEach((v,i)=>{if(i>=start&&(i-start)%(interval*4)===0)text(x(i),bottom+27,db.quarters[i].slice(0,4),15,'text-anchor="middle"')});
 let line='',connected=false;
 data.forEach(([,a,b],i)=>{if(i<start)return;if(a){line+=(connected?'L':'M')+x(i)+' '+y(100*b/a);out.push('<circle cx="'+x(i)+'" cy="'+y(100*b/a)+'" r="1.8" fill="#006b60"/>')}connected=!!a});
 out.push('<path d="'+line+'" fill="none" stroke="#006b60" stroke-width="1.8" stroke-linejoin="round"/>');
 shownSignals.filter(s=>s.index>=start&&s.index<data.length).forEach(s=>out.push('<path d="M'+x(s.index)+' '+top+'V'+bottom+'" fill="none" stroke="#a74320" stroke-width="2" stroke-dasharray="5 4"/>'));
 const ly=bottom+61;
 out.push('<path d="M36 '+(ly-5)+'h28" stroke="#006b60" stroke-width="2"/>');text(73,ly,'Anteil je Quartal',14);
 out.push('<path d="M285 '+(ly-5)+'h28" stroke="#a74320" stroke-width="2" stroke-dasharray="5 4"/>');text(322,ly,'Statistisches Signal',14);
 out.push('<rect x="565" y="'+(ly-16)+'" width="25" height="15" fill="#f9e5cf"/>');text(600,ly,'Unter 80 % Abdeckung',14);
 text(36,ly+28,'Bezugsgröße: '+(metadata?'Urteile mit mindestens einer Rechtsgebietsangabe.':'auswertbare deutschsprachige Urteilstexte. Ein Treffer je Urteil.'),13,'fill="#506367"');
 text(36,ly+48,'Quelle: LawDB Discovery · Datenstand '+db.asof+' · '+db.quarters[start]+' – '+db.quarters[data.length-1],13,'fill="#506367"');
 text(36,ly+68,'Das letzte Quartal kann unvollständig sein. Statistische Signale belegen keinen juristischen Kurswechsel.',13,'fill="#506367"');
 out.push('</g></svg>');
 return {svg:out.join(''),width,height};
}
function save(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
// PNG pHYs chunk records 300 dpi for layout software, in addition to pixel dimensions.
function density(bytes){
 const chunk=new Uint8Array(21),view=new DataView(chunk.buffer);view.setUint32(0,9);chunk.set([112,72,89,115],4);view.setUint32(8,11811);view.setUint32(12,11811);chunk[16]=1;
 let crc=0xffffffff;for(const b of chunk.slice(4,17)){crc^=b;for(let k=0;k<8;k++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1}view.setUint32(17,(crc^0xffffffff)>>>0);
 const result=new Uint8Array(bytes.length+21);result.set(bytes.slice(0,33));result.set(chunk,33);result.set(bytes.slice(33),54);return result;
}
async function download(series,db,signals,format){
 const {svg,width,height}=figure(series,db,signals),name='lawdb-'+series.court+'-'+series.label.replace(/[^\p{L}\d]+/gu,'-').slice(0,65);
 if(format==='svg'){save(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}),name+'.svg');return}
 const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
 try{const image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('Grafik konnte nicht gerendert werden.'));image.src=url});const canvas=document.createElement('canvas');canvas.width=Math.round(180/25.4*300);canvas.height=Math.round(canvas.width*height/width);const ctx=canvas.getContext('2d');if(!ctx)throw new Error('PNG-Export wird von diesem Browser nicht unterstützt.');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw new Error('PNG-Export fehlgeschlagen.');save(new Blob([density(new Uint8Array(await blob.arrayBuffer()))],{type:'image/png'}),name+'.png')}finally{URL.revokeObjectURL(url)}
}
const api={figure,download};root.LawDBChartExport=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
