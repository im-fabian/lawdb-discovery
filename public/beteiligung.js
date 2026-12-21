'use strict';
/* Counts use judgments with analysable German source texts, never inferred nonparticipation. */
const Participation = (()=>{
 const keys=['bView','bCourt','bActor','bSubject','bFrom','bTo','bScope','bKind','bReferral','bQuery','bCountry','bDoc','bPage','bSort'];
 const formatRate=(a,b)=>!b?'–':a>0&&100*a/b<0.1?'<0,1 %':(100*a/b).toLocaleString('de-DE',{maximumFractionDigits:1})+' %';
 const unique=a=>[...new Set(a||[])];
 const member=(a,date)=>!!a.eu_from&&date>=a.eu_from&&(!a.eu_to||date<a.eu_to);
 const eligible=d=>d.status==='analysed';
 const inKind=(a,kind)=>kind==='governments'?a?.kind==='government':kind==='institutions'?!!a&&a.kind!=='government':!!a;
 function model(data,state={}){
  const registry=new Map(data.actors.map(a=>[a.id,a]));
  const scope=state.bScope!=='all';
  const kind=['governments','institutions'].includes(state.bKind)?state.bKind:'all';
  const referral=state.bReferral==='with_origin';
  const gov=(id,date)=>{const a=registry.get(id);return a?.kind==='government'&&(!scope||member(a,date));};
  const activeActor=(id,date)=>{const a=registry.get(id);return inKind(a,kind)&&(a.kind!=='government'||!scope||member(a,date));};
  const docs=data.documents.filter(d=>(!state.bCourt||d.court===state.bCourt)&&(!state.bFrom||d.date.slice(0,4)>=state.bFrom)&&(!state.bTo||d.date.slice(0,4)<=state.bTo)&&(!state.bSubject||(d.subjects||[]).includes(state.bSubject))&&(!referral||(d.referring_countries||[]).length>0));
  const usable=docs.filter(eligible), actor=registry.get(state.bActor);
  const base=actor?usable.filter(d=>actor.kind!=='government'||!scope||member(actor,d.date)):[];
  const has=(d,id)=>(d.actors||[]).includes(id);
  const participatedDocs=usable.filter(d=>unique(d.actors).some(id=>activeActor(id,d.date)));
  const rank=usable.map(d=>({...d,count:unique(d.actors).filter(id=>gov(id,d.date)).length})).filter(d=>d.count).sort((a,b)=>b.count-a.count||b.date.localeCompare(a.date)||String(a.id).localeCompare(String(b.id)));
  const actors=data.actors.map(a=>{
   const den=usable.filter(d=>a.kind!=='government'||!scope||member(a,d.date));
   return {...a,count:den.filter(d=>has(d,a.id)).length,denominator:den.length};
  }).filter(a=>inKind(a,kind)&&(a.kind==='eu_institution'||(a.kind==='government'?a.denominator>0:a.count>0))).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'de'));
  const grouped=(values)=>{
   const groups=new Map();
   for(const d of base)for(const key of unique(values(d))){const g=groups.get(key)||{key,count:0,denominator:0};g.denominator++;if(has(d,actor.id))g.count++;groups.set(key,g);}
   return [...groups.values()].sort((a,b)=>b.count-a.count||a.key.localeCompare(b.key));
  };
  const subject=grouped(d=>d.subjects?.length?d.subjects:['__unknown']);
  const origins=grouped(d=>d.referring_countries?.length?d.referring_countries:['__unknown']).filter(g=>state.bCountry!=='own'||g.key===actor?.country_code).filter(g=>state.bCountry!=='other'||(g.key!=='__unknown'&&g.key!==actor?.country_code));
  if(state.bSort==='rate')for(const list of [subject,origins])list.sort((a,b)=>(b.denominator?b.count/b.denominator:0)-(a.denominator?a.count/a.denominator:0)||b.count-a.count);
  const years=grouped(d=>[d.date.slice(0,4)]).sort((a,b)=>a.key.localeCompare(b.key));
  return {docs,usable,rank,actors,subject,origins,years,actor,registry,base,participatedDocs,participatedCount:participatedDocs.length,actorKind:kind};
 }
 const csvCell=value=>'"'+String(value??'').replace(/^[\s]*[=+\-@]|^[\t\r\n]/,"'$&").replaceAll('"','""')+'"';
 const csv=rows=>'\ufeff'+rows.map(r=>r.map(csvCell).join(';')).join('\r\n');
 return {keys,member,eligible,inKind,model,csv,formatRate};
})();
if(typeof module!=='undefined')module.exports=Participation;

let participationData, participationPromise, participationRender=0;
const participationDetails=new Map();
async function renderParticipation(state,change){
 const host=document.getElementById('beteiligung'), token=++participationRender;
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
 const n=x=>Number(x).toLocaleString('de-DE');
 const rate=Participation.formatRate;
 if(!participationData){
  host.innerHTML='<p role="status">Beteiligungen werden geladen …</p>';
  try{participationPromise??=fetch('data/observations.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error(r.status);return r.json();});participationData=await participationPromise;if(participationData.schema!==1)throw Error('Unbekanntes Datenformat');}
  catch{participationPromise=null;host.innerHTML='<p role="alert">Beteiligungsdaten sind derzeit nicht verfügbar.</p>';return;}
  if(token!==participationRender)return;
 }
 const data=participationData,m=Participation.model(data,state),subjects=new Map(data.subjects.map(s=>[s.code,s.label]));
 const view=['ranking','actors','subjects','origins'].includes(state.bView)?state.bView:'ranking';
 const governments=data.actors.filter(a=>a.kind==='government').sort((a,b)=>a.label.localeCompare(b.label,'de'));
 const selected=state.bActor||governments.find(a=>a.country_code==='DE')?.id||governments[0]?.id||'';
 if(!state.bActor&&(view==='subjects'||view==='origins'))return renderParticipation({...state,bActor:selected},change);
 const opt=(v,l,current)=>'<option value="'+escape(v)+'"'+(v===current?' selected':'')+'>'+escape(l)+'</option>';
 const field=(label,key,options)=>'<label>'+label+'<select aria-label="'+label+'" data-filter="'+key+'">'+options+'</select></label>';
 const actorOptions=governments.map(a=>opt(a.id,a.label,selected)).join('');
 const tabs=[['ranking','Die meisten Regierungen'],['actors','Akteure'],['subjects','Rechtsgebiete'],['origins','Vorlagestaaten']];
 const controls=field('Gericht','bCourt',opt('','Beide Gerichte',state.bCourt||'')+['EuGH','EuG'].map(c=>opt(c,c,state.bCourt)).join(''))+
 field('Akteure','bKind',opt('all','Alle Akteure',m.actorKind)+opt('governments','Nur Regierungen (ohne Kommission u. a.)',m.actorKind)+opt('institutions','Nur EU-Organe & Einrichtungen',m.actorKind))+
 field('Regierungen','bScope',opt('members','Mitgliedstaaten zum Urteilsdatum',state.bScope||'members')+opt('all','Alle Staaten',state.bScope))+
 field('Vorlagebezug','bReferral',opt('','Alle Urteile',state.bReferral||'')+opt('with_origin','Mit bekanntem Vorlagestaat',state.bReferral))+
 field('Rechtsgebiet','bSubject',opt('','Alle Rechtsgebiete',state.bSubject||'')+data.subjects.map(s=>opt(s.code,s.label,state.bSubject)).join(''))+
 ['bFrom','bTo'].map((k,i)=>'<label>'+['Ab Jahr','Bis Jahr'][i]+'<input data-filter="'+k+'" type="number" min="1950" max="2100" value="'+escape(state[k]||'')+'"></label>').join('')+
 ((view==='subjects'||view==='origins')?field('Regierung','bActor',actorOptions):'')+
 (view==='origins'?field('Herkunft','bCountry',opt('','Alle einschließlich unbekannt',state.bCountry||'')+opt('own','Eigener Staat',state.bCountry)+opt('other','Andere bekannte Staaten',state.bCountry)):'')+
 ((view==='subjects'||view==='origins')?field('Sortierung','bSort',opt('count','Nach Anzahl',state.bSort||'count')+opt('rate','Nach Anteil',state.bSort)):'')+
 '<label>Suche<input aria-label="Suche" data-filter="bQuery" type="search" value="'+escape(state.bQuery||'')+'" placeholder="Akteur, Aktenzeichen oder Land"></label><button id="bReset">Zurücksetzen</button>';
 const issues=m.docs.filter(d=>d.status==='source_conflict').length,missing=m.docs.length-m.usable.length;
 const onlyGov=m.actorKind==='governments';
 const kindNote=onlyGov?'Ohne EU-Organe und -Einrichtungen (z. B. Kommission, EDSA/EDPS)':m.actorKind==='institutions'?'Nur EU-Organe und -Einrichtungen':'Alle Akteure (inkl. EU-Organe und -Einrichtungen)';
 const chartTitle=onlyGov?(state.bScope==='all'?'Beteiligungen je Staat':'Beteiligungen je Mitgliedstaat'):m.actorKind==='institutions'?'Beteiligungen je EU-Organ / -Einrichtung':'Beteiligungen je Akteur';
 const query=(state.bQuery||'').toLocaleLowerCase('de');
 const chartActors=m.actors.filter(a=>!query||a.label.toLocaleLowerCase('de').includes(query));
 const chartMax=Math.max(1,...chartActors.map(a=>a.count));
 const hasGov=chartActors.some(a=>a.kind==='government'),hasInst=chartActors.some(a=>a.kind!=='government');
 const chartRowsHtml=chartActors.length?'<div class="bColScroll"><div class="bColChart" role="list" aria-label="'+escape(chartTitle)+'">'+chartActors.map((a,i)=>{const hPct=a.count?Math.max(1.5,Math.min(100,100*a.count/chartMax)):0;return '<button type="button" class="bColItem" role="listitem" data-chart-actor="'+i+'" title="'+escape(a.label+': '+n(a.count)+' von '+n(a.denominator)+' Urteilen ('+rate(a.count,a.denominator)+')')+'"><span class="bColVal">'+(a.count?n(a.count):'0')+'</span><span class="bColTrack" aria-hidden="true"><span class="bColFill '+(a.kind==='government'?'is-gov':'is-inst')+'" style="height:'+hPct+'%"></span></span><span class="bColLabelWrap"><span class="bColLabel">'+escape(a.label)+'</span></span></button>';}).join('')+'</div></div>':'<p class="note">Keine Akteure für diese Auswahl.</p>';
 const chartPanel='<section class="bChartPanel" id="bChartPanel"><div class="topline"><h2>'+escape(chartTitle)+'</h2><div class="export-actions"><button type="button" class="bToggleBtn" id="bOnlyGovToggle" aria-pressed="'+onlyGov+'">'+(onlyGov?'Alle Akteure zeigen':'Kommission &amp; EU-Organe ausblenden')+'</button><button type="button" id="bExportSvg" title="Vektorgrafik im Querformat, 270 mm breit"'+(!chartActors.length?' disabled':'')+'>SVG ↓</button><button type="button" id="bExportPng" title="Querformat, 270 mm breit, 300 dpi"'+(!chartActors.length?' disabled':'')+'>PNG ↓</button></div></div><p id="bExportStatus" class="note" role="status" hidden></p><p class="note">'+escape(kindNote)+(state.bReferral==='with_origin'?' · Nur Urteile mit bekanntem Vorlagestaat':'')+'. Klick auf einen Balken öffnet die Urteile und Jahreszahlen.</p><dl class="bChartKpis"><div><dt>Verfahren mit Beteiligung</dt><dd>'+n(m.participatedCount)+'</dd></div><div><dt>Auswertbare Urteile</dt><dd>'+n(m.usable.length)+'</dd></div><div><dt>Anteil mit Beteiligung</dt><dd>'+escape(rate(m.participatedCount,m.usable.length))+'</dd></div></dl>'+(hasGov&&hasInst?'<div class="bChartLegend" aria-hidden="true"><span><i style="background:#006b60"></i>Regierung / Mitgliedstaat</span><span><i style="background:#a74320"></i>EU-Organ / -Einrichtung</span></div>':'')+chartRowsHtml+'</section>';
 host.innerHTML='<nav class="bTabs" aria-label="Beteiligungsauswertung">'+tabs.map(([v,l])=>'<button data-view="'+v+'" aria-pressed="'+(view===v)+'">'+l+'</button>').join('')+'</nav><div class="bFilters">'+controls+'</div><p class="note">Datenstand '+escape(data.asof)+' · '+n(m.docs.length)+' Urteile in der Auswahl · '+n(m.usable.length)+' auswertbare Texte · '+n(m.participatedCount)+' mit Beteiligung ('+escape(rate(m.participatedCount,m.usable.length))+') · '+n(missing)+' ausgeschlossen oder ohne auswertbaren Text, darunter '+n(issues)+' mit Quellkonflikt. Ein gemeinsames Urteil zählt einmal.</p>'+chartPanel+'<div id="bResults"></div><section id="bEvidence" aria-live="polite"></section><details class="bMethod"><summary>Bezugsgrößen und Grenzen</summary><p>Gezählt werden ausdrücklich belegte Erklärungen. Kein erkannter Nachweis bedeutet keine festgestellte Nichtbeteiligung. Prozessparteien oder Streithelfer werden durch ihre Rolle allein nicht gezählt. Die Mitgliedschaft wird am Urteilsdatum eingeordnet; dieses kann vom Zeitpunkt der Erklärung abweichen. Frühere Gemeinschaften sind eingeschlossen. Drittstaaten und EU-Einrichtungen bleiben getrennt erkennbar.</p><p>Quoten teilen die Urteile mit Nachweis durch alle auswertbaren Urteile der jeweiligen Auswahl. Bei Mitgliedstaaten umfasst die Bezugsgröße nur die Mitgliedschaftszeit der Regierung. Rechtsgebiete und Vorlagestaaten können mehrfach zugeordnet sein; Zeilen summieren sich deshalb nicht zwingend zum Gesamtergebnis. Unbekannte Vorlagestaaten sind eine eigene Gruppe und belegen kein bestimmtes Verfahren. Rechtsgebietsmuster sind explorativ und können auf Fallzusammensetzung oder Textabdeckung beruhen.</p><p>Texte mit erkanntem Quellkonflikt werden ausgeschlossen. Fehlende Texte, Verweise und nicht auswertbare Texte bleiben in der Abdeckungszahl sichtbar.</p></details>';
 const conflicts=m.docs.filter(d=>d.status==='source_conflict');
 if(conflicts.length)host.querySelector('.bMethod').insertAdjacentHTML('beforeend','<h3>Ausgeschlossene Quellkonflikte</h3>'+conflicts.slice(0,100).map(d=>'<button class="bDoc" data-conflict="'+escape(d.id)+'">'+escape(d.date+' · '+(d.ecli||d.case_number))+'</button>').join(''));
 host.querySelectorAll('[data-conflict]').forEach(b=>b.onclick=()=>change({bDoc:b.dataset.conflict}));
 let rows,headers;
 const actorNames=d=>(d.actors||[]).map(id=>m.registry.get(id)?.label||id).join(', ');
 const country=code=>{if(code==='__unknown')return 'Unbekannt';try{return new Intl.DisplayNames(['de'],{type:'region'}).of(code)||code;}catch{return code;}};
 if(view==='ranking'){headers=['Urteil','Datum','Gericht','Regierungen','Erkannte Akteure'];rows=m.rank.map(d=>({label:d.case_number||d.ecli||String(d.id),values:[d.case_number||d.ecli||d.id,d.date,d.court,d.count,actorNames(d)],doc:d}));}
 if(view==='actors'){headers=['Akteur','Art','Urteile mit Nachweis','Bezugsgröße','Anteil'];rows=m.actors.map(a=>({label:a.label,values:[a.label,({government:'Regierung',eu_institution:'Unionsorgan',eu_body:'EU-Einrichtung',other:'Sonstige'})[a.kind]||a.kind,a.count,a.denominator,rate(a.count,a.denominator)],actor:a}));}
 if(view==='subjects'||view==='origins'){headers=[view==='subjects'?'Rechtsgebiet':'Vorlagestaat','Urteile mit Nachweis','Bezugsgröße','Anteil'];rows=(view==='subjects'?m.subject:m.origins).map(g=>({label:view==='subjects'?(subjects.get(g.key)||(g.key==='__unknown'?'Ohne Rechtsgebietsangabe':g.key)):country(g.key),values:[view==='subjects'?(subjects.get(g.key)||(g.key==='__unknown'?'Ohne Rechtsgebietsangabe':g.key)):country(g.key),g.count,g.denominator,rate(g.count,g.denominator)],group:g}));}
 rows=rows.filter(r=>(r.label+' '+(r.doc?.ecli||'')+' '+(r.doc?actorNames(r.doc):'')).toLocaleLowerCase('de').includes(query));
 const pages=Math.max(1,Math.ceil(rows.length/30)),page=Math.max(1,Math.min(pages,parseInt(state.bPage,10)||1)),slice=rows.slice((page-1)*30,page*30);
 const results=host.querySelector('#bResults');
 const barMax=Math.max(1,...rows.map(r=>typeof r.values[view==='ranking'?3:view==='actors'?2:1]==='number'?r.values[view==='ranking'?3:view==='actors'?2:1]:0));
 results.innerHTML='<div class="bActions"><p>'+n(rows.length)+' Zeilen · Seite '+page+' von '+pages+'</p><button id="bCsv">CSV herunterladen</button></div><div class="scroll"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+escape(h)+'</th>').join('')+'<th scope="col">Details</th></tr></thead><tbody>'+slice.map((r,i)=>'<tr>'+r.values.map((v,j)=>'<td>'+escape(typeof v==='number'?n(v):v)+(typeof v==='number'&&j===(view==='ranking'?3:view==='actors'?2:1)?'<span class="bBar" aria-hidden="true" style="width:'+Math.max(1,Math.min(100,100*v/barMax))+'%"></span>':'')+'</td>').join('')+'<td><button data-row="'+i+'">'+(r.doc?'Belege':r.actor?'Urteile & Jahreszahlen':'Urteile')+'</button></td></tr>').join('')+'</tbody></table></div>'+(!rows.length?'<p>Keine Nachweise für diese Auswahl.</p>':'')+'<div class="bActions"><button id="bPrev"'+(page===1?' disabled':'')+'>Vorige Seite</button><button id="bNext"'+(page===pages?' disabled':'')+'>Nächste Seite</button></div>';
 const set=p=>change({...p,bPage:'',bDoc:''});
 host.querySelectorAll('[data-filter]').forEach(el=>el.onchange=()=>set({[el.dataset.filter]:el.value}));
 host.querySelectorAll('[data-view]').forEach(el=>el.onclick=()=>set({bView:el.dataset.view}));
 host.querySelector('#bOnlyGovToggle').onclick=()=>set({bKind:onlyGov?'all':'governments'});
 const exportSpec=()=>({
  title:chartTitle,
  subtitle:[state.bCourt||'Beide Gerichte',state.bReferral==='with_origin'?'Mit bekanntem Vorlagestaat':'Alle Urteile',state.bSubject?(subjects.get(state.bSubject)||state.bSubject):'Alle Rechtsgebiete',(state.bFrom||state.bTo)?(state.bFrom||'…')+'–'+(state.bTo||'…'):''].filter(Boolean).join(' · '),
  description:chartTitle+'. '+kindNote+'. Datenstand '+data.asof+'.',
  filename:'lawdb-beteiligungen-'+(onlyGov?'mitgliedstaaten':m.actorKind==='institutions'?'institutionen':'akteure'),
  stats:[{label:'Verfahren mit Beteiligung',value:n(m.participatedCount)},{label:'Auswertbare Urteile',value:n(m.usable.length)},{label:'Anteil mit Beteiligung',value:rate(m.participatedCount,m.usable.length)}],
  rows:chartActors.map(a=>({label:a.label,kind:a.kind,count:a.count,rate:rate(a.count,a.denominator)})),
  footnotes:['Filter: '+kindNote+(state.bScope==='all'?' · Alle Staaten':' · Mitgliedstaaten zum Urteilsdatum')+'.','Quelle: LawDB Discovery · Datenstand '+data.asof+' · Ein gemeinsames Urteil zählt einmal je Akteur.','Kein erkannter Nachweis bedeutet keine festgestellte Nichtbeteiligung.']
 });
 for(const [id,fmt] of [['#bExportSvg','svg'],['#bExportPng','png']]){
  const btn=host.querySelector(id);
  btn.onclick=async()=>{
   const status=host.querySelector('#bExportStatus');
   btn.disabled=true;status.hidden=false;status.textContent='Grafik wird vorbereitet …';
   try{await LawDBChartExport.downloadBar(exportSpec(),fmt);status.textContent='Download vorbereitet · 270 mm Querformat'+(fmt==='png'?' · 300 dpi':' · Vektorgrafik');}
   catch(err){status.textContent='Export fehlgeschlagen: '+err.message;}
   finally{btn.disabled=false;}
  };
 }
 host.querySelector('#bReset').onclick=()=>change(Object.fromEntries(Participation.keys.map(k=>[k,''])));
 host.querySelector('#bPrev').onclick=()=>change({bPage:String(page-1)});host.querySelector('#bNext').onclick=()=>change({bPage:String(page+1)});
 host.querySelector('#bCsv').onclick=()=>{const blob=new Blob([Participation.csv([headers,...rows.map(r=>r.values)])],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='lawdb-beteiligungen-'+view+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 async function evidence(doc){
  const panel=host.querySelector('#bEvidence');panel.innerHTML='<h2>'+escape(doc.case_number||doc.ecli)+'</h2><p>Belege werden geladen …</p>';
  try{
   if(!/^observations\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+\.json$/.test(doc.detail||''))throw Error('Ungültiger Detailpfad');
   if(!participationDetails.has(doc.detail)){const r=await fetch('data/'+doc.detail);if(!r.ok)throw Error(r.status);participationDetails.set(doc.detail,await r.json());}
   if(token!==participationRender)return;
   const detail=participationDetails.get(doc.detail),url=/^https:\/\/(?:www\.)?lawdb\.eu\//i.test(doc.url||'')?doc.url:'';
   panel.innerHTML='<h2>'+escape(doc.case_number||doc.ecli)+'</h2><p>'+escape(doc.ecli)+' · '+escape(doc.date)+(url?' · <a href="'+escape(url)+'" target="_blank" rel="noopener">Urteil auf LawDB ↗</a>':'')+'</p>'+((detail.actors||[]).map(a=>'<h3>'+escape(a.label)+'</h3>'+a.evidence.map(e=>'<blockquote>'+escape(e.text)+'</blockquote><small>'+escape(e.rule)+' · Zeichen '+e.start+'–'+e.end+' im bereinigten Quelltext</small>').join('')).join('')||'<p>Kein positiver Nachweis erkannt.</p>')+(detail.source_issues?.length?'<p class="bIssue">Quellkonflikt: '+escape(detail.source_issues.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('; '))+'</p>':'')+(detail.warnings?.length?'<p>'+escape(detail.warnings.join('; '))+'</p>':'');
  }catch{panel.innerHTML='<p role="alert">Die Belege sind derzeit nicht abrufbar.</p>';}
 }
 function drill(documents,title){const panel=host.querySelector('#bEvidence');panel.innerHTML='<h2>'+escape(title)+'</h2><p>'+n(documents.length)+' Urteile mit Nachweis</p>'+documents.slice(0,100).map((d,i)=>'<button class="bDoc" data-doc="'+i+'">'+escape(d.date+' · '+(d.case_number||d.ecli))+'</button>').join('')+(documents.length>100?'<p>Die ersten 100 Urteile werden angezeigt. Zeitraum oder Rechtsgebiet eingrenzen.</p>':'');panel.querySelectorAll('[data-doc]').forEach(b=>b.onclick=()=>change({bDoc:String(documents[+b.dataset.doc].id)}));}
 const showActorDrill=a=>{const docs=m.usable.filter(d=>d.actors.includes(a.id)&&(a.kind!=='government'||state.bScope==='all'||Participation.member(a,d.date)));drill(docs,a.label);const years=new Map();docs.forEach(d=>years.set(d.date.slice(0,4),(years.get(d.date.slice(0,4))||0)+1));host.querySelector('#bEvidence').insertAdjacentHTML('afterbegin','<p>Nach Urteilsjahr: '+[...years].sort().map(([y,c])=>escape(y)+': '+n(c)).join(' · ')+'</p>');};
 host.querySelectorAll('[data-chart-actor]').forEach(el=>el.onclick=()=>showActorDrill(chartActors[+el.dataset.chartActor]));
 host.querySelectorAll('[data-row]').forEach(el=>el.onclick=()=>{const r=slice[+el.dataset.row];if(r.doc)return change({bDoc:String(r.doc.id)});if(r.actor)return showActorDrill(r.actor);const key=r.group.key;drill(m.base.filter(d=>d.actors.includes(m.actor.id)&&(view==='subjects'?(key==='__unknown'?!d.subjects.length:d.subjects.includes(key)):(key==='__unknown'?!d.referring_countries.length:d.referring_countries.includes(key)))),r.label);});
 if(state.bDoc){const doc=m.docs.find(d=>String(d.id)===state.bDoc);if(doc)evidence(doc);}
}
