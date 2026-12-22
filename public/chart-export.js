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
 const title=wrap(series.label,52), meta=wrap([series.court,series.type,series.scope==='reasons'?'Erkannte Gründe':series.scope==='all'?(db.phraseCatalog?.fullText===false?'Alle Auszüge':'Volltext'):'',series.subject].filter(Boolean).join(' · '),94);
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
 const {svg,width,height}=figure(series,db,signals),name='lawdb-'+series.court+'-'+(series.scope?series.scope+'-':'')+series.label.replace(/[^\p{L}\d]+/gu,'-').slice(0,65);
 await exportSvg(svg,width,height,name,format);
}
async function exportSvg(svg,width,height,name,format,mmWidth=180){
 if(format==='svg'){save(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}),name+'.svg');return}
 const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
 try{const image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('Grafik konnte nicht gerendert werden.'));image.src=url});const canvas=document.createElement('canvas');canvas.width=Math.round(mmWidth/25.4*300);canvas.height=Math.round(canvas.width*height/width);const ctx=canvas.getContext('2d');if(!ctx)throw new Error('PNG-Export wird von diesem Browser nicht unterstützt.');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw new Error('PNG-Export fehlgeschlagen.');save(new Blob([density(new Uint8Array(await blob.arrayBuffer()))],{type:'image/png'}),name+'.png')}finally{URL.revokeObjectURL(url)}
}
function barFigure(spec){
 const rows=spec.rows||[];
 if(!rows.length) throw new Error('Keine Daten für den Export.');
 // Landscape (Querformat) vertical bar chart: one column per member state / actor.
 const width=1200,left=72,right=width-36,plotW=right-left,plotH=300;
 const title=wrap(spec.title||'Beteiligungen',64),meta=wrap(spec.subtitle||'',112);
 const top=146+title.length*32+Math.max(0,meta.length-1)*18,bottom=top+plotH;
 const hasLegend=rows.some(r=>r.kind==='government')&&rows.some(r=>r.kind!=='government');
 const footLines=spec.footnotes||[];
 const horizontalLabels=!!spec.horizontalLabels;
 const labelZone=horizontalLabels?(spec.xAxisLabel?66:44):155;
 const height=bottom+labelZone+(hasLegend?28:0)+footLines.length*19+20;
 const max=Math.max(1,...rows.map(r=>r.count));
 const tickStep=Math.max(1,Math.ceil(max/4));
 const yMax=tickStep*4;
 const y=v=>bottom-plotH*v/yMax;
 const slot=plotW/rows.length,barW=Math.max(6,Math.min(44,slot*0.68));
 const showValues=rows.length<=40;
 const out=['<svg xmlns="http://www.w3.org/2000/svg" width="270mm" height="'+(height/width*270).toFixed(2)+'mm" viewBox="0 0 '+width+' '+height+'" role="img" aria-labelledby="bar-title bar-description">','<title id="bar-title">'+xml(spec.title||'Beteiligungen')+'</title><desc id="bar-description">'+xml(spec.description||spec.subtitle||'')+'</desc>','<rect width="100%" height="100%" fill="white"/>','<g font-family="Arial, Helvetica, sans-serif" fill="#162d36">'];
 const text=(x,yPos,value,size=14,extra='')=>out.push('<text x="'+x+'" y="'+yPos+'" font-size="'+size+'" '+extra+'>'+xml(value)+'</text>');
 meta.forEach((s,i)=>{if(s)text(36,34+i*18,s,14,'font-weight="700" fill="#006b60"')});
 title.forEach((s,i)=>text(36,74+i*32+Math.max(0,meta.length-1)*18,s,29,'font-family="Georgia, Times New Roman, serif"'));
 const summaryY=94+title.length*32+Math.max(0,meta.length-1)*18;
 (spec.stats||[]).slice(0,3).forEach((s,i)=>{const sx=[36,340,650][i];text(sx,summaryY-12,s.label,13,'fill="#506367"');text(sx,summaryY+14,s.value,23)});
 for(let i=0;i<=4;i++){
  const v=i*tickStep,gy=y(v);
  out.push('<path d="M'+left+' '+gy.toFixed(1)+'H'+right+'" fill="none" stroke="'+(i===0?'#8fa3a0':'#d4dad7')+'"/>');
  text(left-10,gy+4,Number(v).toLocaleString('de-DE'),12,'text-anchor="end" fill="#506367"');
 }
 rows.forEach((r,i)=>{
  const cx=left+slot*(i+0.5),bx=cx-barW/2,fill=r.kind==='government'?'#006b60':'#a74320';
  const h=r.count?Math.max(2,plotH*r.count/yMax):0,by=bottom-h;
  if(h)out.push('<rect x="'+bx.toFixed(1)+'" y="'+by.toFixed(1)+'" width="'+barW.toFixed(1)+'" height="'+h.toFixed(1)+'" fill="'+fill+'" rx="2"/>');
  if(showValues&&r.count>0)text(cx.toFixed(1),(by-5).toFixed(1),Number(r.count).toLocaleString('de-DE'),rows.length>28?10:11,'text-anchor="middle" fill="#162d36"');
  const labelText=String(r.label||'');
  if(horizontalLabels){
   text(cx.toFixed(1),(bottom+20).toFixed(1),labelText,rows.length>30?10:12,'text-anchor="middle" fill="#162d36"');
  }else{
   const shortLabel=labelText.length>28?labelText.slice(0,27)+'…':labelText;
   const lx=(cx+2).toFixed(1),ly=(bottom+12).toFixed(1);
   out.push('<text x="'+lx+'" y="'+ly+'" font-size="'+(rows.length>30?10:11.5)+'" text-anchor="end" fill="#162d36" transform="rotate(-42 '+lx+' '+ly+')">'+xml(shortLabel)+'</text>');
  }
 });
 if(horizontalLabels&&spec.xAxisLabel)text(((left+right)/2).toFixed(1),(bottom+44).toFixed(1),spec.xAxisLabel,12.5,'text-anchor="middle" fill="#506367"');
 let fy=bottom+labelZone;
 if(hasLegend){
  out.push('<rect x="36" y="'+(fy-11)+'" width="18" height="12" fill="#006b60" rx="2"/>');text(60,fy,'Regierung / Mitgliedstaat',13);
  out.push('<rect x="275" y="'+(fy-11)+'" width="18" height="12" fill="#a74320" rx="2"/>');text(299,fy,'EU-Organ / -Einrichtung',13);
  fy+=26;
 }
 footLines.forEach((line,i)=>text(36,fy+i*19,line,12,'fill="#506367"'));
 out.push('</g></svg>');
 return {svg:out.join(''),width,height};
}
async function downloadBar(spec,format){
 const {svg,width,height}=barFigure(spec),name=(spec.filename||'lawdb-beteiligungen').replace(/[^\p{L}\d-]+/gu,'-').replace(/-+/g,'-').slice(0,75);
 await exportSvg(svg,width,height,name,format,270);
}
function yearFigure(spec){
 const years=spec.years||[],series=spec.series||[];
 if(!years.length||!series.length) throw new Error('Keine Jahresdaten für den Export.');
 const comparing=spec.mode==='lines',percent=!!spec.percent,partial=!!spec.partial,endYear=spec.endYear;
 const width=1000,left=percent?88:72,right=964,plotW=right-left,plotH=300;
 const title=wrap(spec.title||'Themen im Zeitverlauf',52),meta=wrap(spec.subtitle||'',94);
 const top=108+title.length*34+Math.max(0,meta.length-1)*18,bottom=top+plotH;
 const fmtVal=v=>percent?fmt(v)+' %':Number(v).toLocaleString('de-DE');
 const totals=years.map((_,i)=>series.reduce((a,s)=>a+(s.values[i]||0),0));
 const peak=Math.max(1,...(comparing?series.flatMap(s=>s.values.filter(v=>v!=null)):totals));
 const tick=percent?Math.max(0.1,Math.ceil(peak*2.5)/10):Math.max(1,Math.ceil(peak/4));
 const y=v=>bottom-plotH*v/(tick*4);
 const step=plotW/years.length,barW=Math.min(step*0.8,80),x=i=>left+step*(i+0.5);
 const cols=2,colW=(right-36)/cols;
 const legendRows=Math.ceil(series.length/cols);
 const footLines=(spec.footnotes||[]).flatMap(line=>wrap(line,105));
 const legendY=bottom+58;
 const footY=legendY+legendRows*22+16;
 const height=footY+footLines.length*19+18;
 const out=['<svg xmlns="http://www.w3.org/2000/svg" width="180mm" height="'+(height/width*180).toFixed(2)+'mm" viewBox="0 0 '+width+' '+height+'" role="img" aria-labelledby="year-title year-description">','<title id="year-title">'+xml(spec.title||'Themen im Zeitverlauf')+'</title><desc id="year-description">'+xml(spec.description||spec.subtitle||'')+'</desc>','<rect width="100%" height="100%" fill="white"/>','<g font-family="Arial, Helvetica, sans-serif" fill="#162d36">'];
 const text=(tx,ty,value,size=15,extra='')=>out.push('<text x="'+tx+'" y="'+ty+'" font-size="'+size+'" '+extra+'>'+xml(value)+'</text>');
 meta.forEach((s,i)=>{if(s)text(36,35+i*18,s,14,'font-weight="700" fill="#006b60"')});
 title.forEach((s,i)=>text(36,78+i*34+Math.max(0,meta.length-1)*18,s,30,'font-family="Georgia, Times New Roman, serif"'));
 for(let j=0;j<=4;j++){
  const v=tick*j,gy=y(v);
  out.push('<path d="M'+left+' '+gy.toFixed(1)+'H'+right+'" fill="none" stroke="'+(j===0?'#8fa3a0':'#d4dad7')+'"/>');
  text(left-10,gy+5,fmtVal(v),13,'text-anchor="end" fill="#506367"');
 }
 years.forEach((year,i)=>{
  if(!comparing){
   let curTop=bottom;
   for(const s of series){
    const h=bottom-y(s.values[i]||0);curTop-=h;
    if(h>0)out.push('<rect x="'+(x(i)-barW/2).toFixed(1)+'" y="'+curTop.toFixed(1)+'" width="'+barW.toFixed(1)+'" height="'+h.toFixed(1)+'" fill="'+s.color+'"/>');
   }
  }
  if(i===years.length-1||(i%Math.ceil(56/step)===0&&(years.length-1-i)*step>48))
   text(x(i).toFixed(1),bottom+26,year+(partial&&year===endYear?'*':''),13,'text-anchor="middle"');
 });
 if(comparing)series.forEach((s,j)=>{
  let line='';
  s.values.forEach((v,i)=>{
   if(v==null)return;
   line+=(i===0||s.values[i-1]==null?'M':'L')+x(i).toFixed(1)+' '+y(v).toFixed(1);
   if(years.length<25||((i===0||s.values[i-1]==null)&&s.values[i+1]==null))
    out.push('<circle cx="'+x(i).toFixed(1)+'" cy="'+y(v).toFixed(1)+'" r="2.8" fill="'+s.color+'"/>');
  });
  if(line)out.push('<path d="'+line+'" fill="none" stroke="'+s.color+'" stroke-width="2.3" stroke-linejoin="round"'+(j>=8?' stroke-dasharray="6 3"':'')+'/>');
 });
 series.forEach((s,j)=>{
  const lx=36+(j%cols)*colW,ly=legendY+Math.floor(j/cols)*22;
  if(comparing)out.push('<path d="M'+lx+' '+(ly-5)+'h24" fill="none" stroke="'+s.color+'" stroke-width="2.5"'+(j>=8?' stroke-dasharray="6 3"':'')+'/>');
  else out.push('<rect x="'+lx+'" y="'+(ly-12)+'" width="18" height="12" fill="'+s.color+'" rx="2"/>');
  const label=String(s.n||'')+(s.k?' ('+s.k+')':'');
  const shortLabel=label.length>56?label.slice(0,55)+'…':label;
  text(lx+(comparing?31:25),ly,shortLabel,13);
 });
 footLines.forEach((line,i)=>text(36,footY+i*19,line,13,'fill="#506367"'));
 out.push('</g></svg>');
 return {svg:out.join(''),width,height};
}
async function downloadYear(spec,format){
 const {svg,width,height}=yearFigure(spec),name=(spec.filename||'lawdb-themen-zeitverlauf').replace(/[^\p{L}\d-]+/gu,'-').replace(/-+/g,'-').slice(0,75);
 await exportSvg(svg,width,height,name,format,180);
}
const api={figure,download,barFigure,downloadBar,yearFigure,downloadYear};root.LawDBChartExport=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
