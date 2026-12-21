'use strict';
const Persons=(()=>{
 const keys=['nCourt','nSubject','nFrom','nTo','nGroup','nActor'];
 const unique=a=>[...new Set(a||[])];
 const dimensions=['referring_countries','chambers','rapporteurs','advocates_general'];
 function model(data,state={}){
  data={...data,...data.registries};
  const docs=data.documents.filter(d=>(!state.nCourt||d.court===state.nCourt)&&(!state.nSubject||(d.subjects||[]).includes(state.nSubject))&&(!state.nFrom||d.date.slice(0,4)>=state.nFrom)&&(!state.nTo||d.date.slice(0,4)<=state.nTo));
  const years=unique(docs.map(d=>d.date.slice(0,4))).sort();
  const groups=key=>{
   const registry=new Map((data[key]||[]).map(x=>[x.id,x]));
   const counts=new Map();
   for(const d of docs)for(const id of unique(d[key])){
    const r=counts.get(id)||{id,label:(registry.get(id)?.label||id)+(key==='chambers'&&registry.get(id)?.court?' · '+registry.get(id).court:''),country:registry.get(id)?.country||'',nationality:registry.get(id)?.nationality||'',count:0,years:{}};
    r.count++;r.years[d.date.slice(0,4)]=(r.years[d.date.slice(0,4)]||0)+1;counts.set(id,r);
   }
   return [...counts.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'de'));
  };
  const subjectRows=(key,id)=>{
   const base=docs.filter(d=>(d[key]||[]).includes(id));
   const comparable=docs.filter(d=>d[key]?.length);
   return (data.subjects||[]).map(s=>{
    const count=base.filter(d=>(d.subjects||[]).includes(s.id)).length;
    const total=comparable.filter(d=>(d.subjects||[]).includes(s.id)).length;
    return {...s,count,total,denominator:base.length,baseline:comparable.length};
   }).filter(s=>s.count).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'de'));
  };
  return {docs,years,groups,subjectRows};
 }
 const csv=rows=>'\ufeff'+rows.map(r=>r.map(v=>'"'+String(v??'').replace(/^[\s]*[=+\-@]|^[\t\r\n]/,"'$&").replaceAll('"','""')+'"').join(';')).join('\r\n');
 return {keys,dimensions,model,csv};
})();
if(typeof module!=='undefined')module.exports=Persons;
let personsData,personsPromise,personsToken=0,personsObserver;
async function renderPersons(state,change){
 const host=document.getElementById('personen'),token=++personsToken;
 personsObserver?.disconnect();
 if(!personsData){
  host.innerHTML='<p role="status">Personen und Gerichte werden geladen …</p>';
  try{personsPromise??=fetch('data/personen.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error(r.status);return r.json()});const data=await personsPromise;if(data.schema!==1)throw Error('Format');personsData={...data,...data.registries};}
  catch{personsPromise=null;host.innerHTML='<p role="alert">Daten zu Personen und Gerichten sind derzeit nicht verfügbar.</p>';return;}
  if(token!==personsToken)return;
 }
 const data=personsData;
 state={...state};
 if(!['EuGH','EuG'].includes(state.nCourt))state.nCourt='';
 if(!(data.subjects||[]).some(s=>s.id===state.nSubject))state.nSubject='';
 for(const k of ['nFrom','nTo'])if(!/^\d{4}$/.test(state[k]||''))state[k]='';
 if(state.nFrom&&state.nTo&&state.nFrom>state.nTo)[state.nFrom,state.nTo]=[state.nTo,state.nFrom];
 const m=Persons.model(data,state);
 const labels={referring_countries:'Vorlagen je Mitgliedstaat',chambers:'Verfahren je Kammer / Große Kammer',rapporteurs:'Verfahren je Berichterstatter',advocates_general:'Verfahren je Generalanwalt'};
 const opt=(id,label,value)=>'<option value="'+esc(id)+'"'+(id===value?' selected':'')+'>'+esc(label)+'</option>';
 const field=(label,key,options)=>'<label>'+label+'<select data-filter="'+key+'">'+options+'</select></label>';
 const group=['chambers','rapporteurs','advocates_general'].includes(state.nGroup)?state.nGroup:'advocates_general';
 const actors=m.groups(group),actor=actors.find(a=>a.id===state.nActor)||actors[0];
 const controls=field('Gericht','nCourt',opt('','Beide Gerichte',state.nCourt||'')+['EuGH','EuG'].map(c=>opt(c,c,state.nCourt)).join(''))+field('Rechtsgebiet','nSubject',opt('','Alle Rechtsgebiete',state.nSubject||'')+(data.subjects||[]).map(s=>opt(s.id,s.label,state.nSubject)).join(''))+['nFrom','nTo'].map((k,i)=>'<label>'+['Ab Jahr','Bis Jahr'][i]+'<input type="number" min="1950" max="2100" data-filter="'+k+'" value="'+esc(state[k]||'')+'"></label>').join('');
 host.innerHTML=(data.warnings?.length?'<p role="status" class="note">'+data.warnings.map(w=>esc(typeof w==='string'?w:JSON.stringify(w))).join(' · ')+'</p>':'')+'<div class="yearFilters">'+controls+'<button id="nReset">Zurücksetzen</button></div><p class="note">Datenstand '+esc(data.asof)+'. '+num(m.docs.length)+' Urteile in der Auswahl. Die Angaben stammen aus den verknüpften Verfahren; sie belegen keine gesondert geprüfte Besetzung jedes Urteils. Ein gemeinsames Urteil zählt einmal je Zuordnung, auch bei verbundenen Verfahren. Die Jahresachse zeigt das Entscheidungsjahr, nicht das Eingangsjahr der Vorlage. Fehlende Angaben werden nicht ergänzt.</p>'+
 Persons.dimensions.map(k=>'<section class="personPanel" id="n-'+k+'"><div class="topline"><h2>'+labels[k]+'</h2><button data-csv="'+k+'">CSV ↓</button></div><p class="note" data-coverage></p><div class="personGraph"></div><div class="personLegend"></div><div class="yearStep"><button data-prev aria-label="Vorheriges Jahr">←</button><strong data-current></strong><button data-next aria-label="Nächstes Jahr">→</button></div><div data-values aria-live="polite"></div><details><summary>Alle Jahreszahlen als Tabelle</summary><div data-table></div></details></section>').join('')+
 '<section class="personPanel"><div class="topline"><h2>Gerichte mit den meisten Vorlagen</h2><button data-csv="referring_courts">CSV ↓</button></div><p class="note">Urteile mit mindestens einer Vorlage des Gerichts; verbundene Verfahren zählen je Gericht einmal. Alle erfassten Gerichte, nach Zahl absteigend.</p><div id="nCourts"></div></section>'+
 '<section class="personPanel"><h2>Rechtsgebiete und Zuordnungen</h2><div class="yearFilters">'+field('Vergleich nach','nGroup',['advocates_general','rapporteurs','chambers'].map(k=>opt(k,labels[k],group)).join(''))+field('Person / Kammer','nActor',actors.map(a=>opt(a.id,a.label+(a.nationality?' ('+a.nationality+')':''),actor?.id)).join(''))+'</div><p class="note">Anteil eines Rechtsgebiets an allen Urteilen der gewählten Person oder Kammer gegenüber dem Anteil in der gefilterten Auswahl mit Angaben zur selben Rolle. Mehrfachzuordnungen sind möglich. Diese beschreibenden Anteile zeigen keine kausale Spezialisierung; Amtszeiten, Gericht, Fallmix und fehlende Angaben können Unterschiede erklären.</p><button data-csv="subjects">CSV ↓</button><div id="nSubjects"></div></section>';
 host.querySelectorAll('[data-filter]').forEach(el=>el.onchange=()=>{const patch={[el.dataset.filter]:el.value};if(el.dataset.filter==='nGroup')patch.nActor='';if(el.dataset.filter==='nFrom'&&state.nTo&&el.value>state.nTo)patch.nTo=el.value;if(el.dataset.filter==='nTo'&&state.nFrom&&el.value<state.nFrom)patch.nFrom=el.value;change(patch)});
 host.querySelector('#nReset').onclick=()=>change(Object.fromEntries(Persons.keys.map(k=>[k,''])));
 const csvRows={};
 const color=i=>['#006b60','#b44b20','#5751ad','#aa3269','#386db0','#897000','#477525','#295156','#888'][i];
 const plots=[];
 for(const key of Persons.dimensions){
  const panel=host.querySelector('#n-'+key),all=m.groups(key),covered=m.docs.filter(d=>d[key]?.length).length;
  const years=m.years.length?Array.from({length:+m.years.at(-1)-(+m.years[0])+1},(_,i)=>String(+m.years[0]+i)):[];
  const top=all.slice(0,8),rest=all.slice(8);
  const series=top.map((r,i)=>({...r,color:color(i)}));
  if(rest.length)series.push({label:'Weitere Zuordnungen ('+rest.length+')',color:color(8),years:Object.fromEntries(years.map(y=>[y,rest.reduce((s,r)=>s+(r.years[y]||0),0)]))});
  panel.querySelector('[data-coverage]').textContent=num(covered)+' / '+num(m.docs.length)+' Urteile mit Angaben ('+pct(covered,m.docs.length)+'). '+num(m.docs.length-covered)+' ohne Angaben. Die acht häufigsten Zuordnungen im gewählten Zeitraum erscheinen einzeln; weitere sind zusammengefasst. Stapelhöhen zählen Zuordnungen, Mehrfachzuordnungen können die Zahl der Urteile übersteigen.';
  csvRows[key]=[['Zuordnung','Nationalität',...years],...all.map(r=>[r.label,r.nationality,...years.map(y=>r.years[y]||0)])];
  panel.querySelector('[data-table]').innerHTML=table(csvRows[key][0],csvRows[key].slice(1));
  panel.querySelector('.personLegend').innerHTML=series.map(s=>'<span><i style="background:'+s.color+'"></i>'+esc(s.label+(s.nationality?' ('+s.nationality+')':''))+'</span>').join('');
  const graph=panel.querySelector('.personGraph');
  let selectedYear=years.length-1;
  const showYear=index=>{
   selectedYear=Math.max(0,Math.min(years.length-1,index));
   panel.querySelector('[data-current]').textContent=years[selectedYear]||'Keine Jahreswerte';
   panel.querySelector('[data-prev]').disabled=selectedYear<=0;panel.querySelector('[data-next]').disabled=selectedYear>=years.length-1;
   panel.querySelector('[data-values]').innerHTML=series.map(s=>'<div class="yrItem"><i style="background:'+s.color+'"></i><span>'+esc(s.label)+'</span><b>'+num(s.years[years[selectedYear]]||0)+'</b></div>').join('');
  };
  panel.querySelector('[data-prev]').onclick=()=>showYear(selectedYear-1);panel.querySelector('[data-next]').onclick=()=>showYear(selectedYear+1);
  graph.tabIndex=0;graph.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();showYear(selectedYear+(e.key==='ArrowLeft'?-1:1))}};
  const plot=()=>{
   if(!years.length){graph.innerHTML='<p>Keine Urteile in dieser Auswahl.</p>';return;}
   const w=Math.max(320,graph.clientWidth),left=52,h=245,step=(w-left-12)/years.length;
   const peak=Math.max(1,...years.map(y=>series.reduce((s,r)=>s+(r.years[y]||0),0))),tick=Math.ceil(peak/4),scale=220/(4*tick);
   let svg='<svg width="100%" viewBox="0 0 '+w+' 280" role="img" aria-label="'+esc(labels[key])+' nach Entscheidungsjahr">';
   for(let j=0;j<=4;j++)svg+='<path d="M'+left+' '+(h-j*tick*scale)+'H'+w+'" stroke="#d4dad7"/><text x="46" y="'+(h-j*tick*scale+4)+'" text-anchor="end">'+num(j*tick)+'</text>';
   years.forEach((y,i)=>{let top=h;for(const r of series){const n=r.years[y]||0,height=n*scale;top-=height;svg+='<rect x="'+(left+i*step+step*.1)+'" y="'+top+'" width="'+step*.8+'" height="'+height+'" fill="'+r.color+'"><title>'+esc(y+' · '+r.label+': '+n)+'</title></rect>';}if(i%Math.max(1,Math.ceil(56/step))===0||i===years.length-1)svg+='<text x="'+(left+(i+.5)*step)+'" y="267" text-anchor="middle">'+y+'</text>';});
   graph.innerHTML=svg+'</svg>';
   graph.onpointerdown=e=>showYear(Math.floor(((e.clientX-graph.getBoundingClientRect().left)*w/graph.getBoundingClientRect().width-left)/step));
   showYear(selectedYear);
  };plots.push(plot);
 }
 const courts=m.groups('referring_courts');csvRows.referring_courts=[['Gericht','Staat','Urteile'],...courts.map(c=>[c.label,c.country,c.count])];host.querySelector('#nCourts').innerHTML=table(...[csvRows.referring_courts[0],csvRows.referring_courts.slice(1)]);
 const subjectRows=actor?m.subjectRows(group,actor.id):[];
 csvRows.subjects=[['Rechtsgebiet','Urteile der Auswahl','Alle Urteile der Person/Kammer','Rechtsgebiet im Gesamtkorpus','Korpus mit Rollenangabe'],...subjectRows.map(s=>[s.label,s.count,s.denominator,s.total,s.baseline])];
 host.querySelector('#nSubjects').innerHTML=actor?'<p>'+esc(actor.label)+' · '+num(m.docs.filter(d=>d[group]?.includes(actor.id)).length)+' Urteile</p>'+table(['Rechtsgebiet','Urteile','Anteil Person/Kammer','Anteil Auswahl mit Rollenangabe'],subjectRows.map(s=>[s.label,s.count+' / '+s.denominator,pct(s.count,s.denominator),pct(s.total,s.baseline)])):'<p>Keine Angaben für diese Auswahl.</p>';
 host.querySelectorAll('[data-csv]').forEach(b=>b.onclick=()=>{const url=URL.createObjectURL(new Blob([Persons.csv(csvRows[b.dataset.csv])],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='lawdb-personen-'+b.dataset.csv+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
 plots.forEach(p=>p());personsObserver=new ResizeObserver(()=>plots.forEach(p=>p()));host.querySelectorAll('.personGraph').forEach(g=>personsObserver.observe(g));
}
