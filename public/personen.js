'use strict';
const Persons=(()=>{
 const keys=['nCourt','nSubject','nFrom','nTo','nGroup','nActor','nReverseSubject','nReverseGroup'];
 const unique=a=>[...new Set(a||[])];
 const dimensions=['referring_countries','chambers','rapporteurs','advocates_general'];
 const peopleKeys=['rapporteurs','advocates_general'];
 const temporal=rows=>rows.slice().sort((a,b)=>Math.min(...Object.keys(a.years))-Math.min(...Object.keys(b.years))||Math.max(...Object.keys(a.years))-Math.max(...Object.keys(b.years))||a.label.localeCompare(b.label,'de'));
 const activeYear=(rows,year)=>rows.filter(r=>r.years[year]>0).sort((a,b)=>b.years[year]-a.years[year]||a.label.localeCompare(b.label,'de'));
 const color=(key,id)=>{
  let hash=2166136261;
  for(const c of key+':'+id)hash=Math.imul(hash^c.codePointAt(0),16777619);
  return 'hsl('+((hash>>>0)%360)+' 58% 38%)';
 };
 const series=(key,rows)=>(peopleKeys.includes(key)?temporal(rows):rows).map(r=>({...r,color:color(key,r.id)}));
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
 function subjectPeople(data,state,subject,role){
  const selected=model(data,{...state,nSubject:subject});
  const total=selected.docs.length,covered=selected.docs.filter(d=>d[role]?.length).length;
  return {total,covered,missing:total-covered,rows:selected.groups(role)};
 }
 const csv=rows=>'\ufeff'+rows.map(r=>r.map(v=>'"'+String(v??'').replace(/^[\s]*[=+\-@]|^[\t\r\n]/,"'$&").replaceAll('"','""')+'"').join(';')).join('\r\n');
 return {keys,dimensions,model,csv,temporal,activeYear,color,series,subjectPeople};
})();
if(typeof module!=='undefined')module.exports=Persons;
let personsData,personsPromise,personsToken=0,personsObserver;
function buildPersonsMethodModalHtml(data,escape){
 /* DOKU-SYNC: Inhalte müssen bei Änderungen in discovery/personen.py
    oder discovery/export.py hier aktualisiert werden. */
 const infoIcon='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10" cy="10" r="8"/><path d="M10 9v5M10 6.2h.01" stroke-linecap="round"/></svg>';
 const btn='<div class="nInfoRow"><button type="button" class="nInfoBtn" id="nMethodOpen" aria-haspopup="dialog" aria-controls="nMethodModal">'+infoIcon+'<span>Wie werden diese Daten ermittelt?</span></button></div>';
 const asof=escape(data.asof||'–');
 const schema=escape(data.schema??1);
 const modal='<dialog id="nMethodModal" class="bModal" aria-labelledby="nMethodModalTitle">'+
  '<div class="bModalHead"><div><span class="tag">Methodik &amp; Datenquelle</span><h2 id="nMethodModalTitle">Wie werden diese Daten ermittelt?</h2></div><button type="button" class="bModalClose" id="nMethodClose" aria-label="Dialog schließen">Schließen ×</button></div>'+
  '<div class="bModalBody">'+
   '<p class="bModalLead">Diese Seite zeigt ausschließlich <strong>strukturiert aus InfoCuria / LawDB übernommene Verfahrensmetadaten</strong> — ohne Volltextanalyse oder Themenmodell. Datenstand: <strong>'+asof+'</strong> · Schema: <code>'+schema+'</code>. Jedes Urteil (einschließlich verbundener Rechtssachen mit gemeinsamem Urteil) zählt je Zuordnung genau einmal.</p>'+
   '<h3>1. Datenquelle &amp; Auswahlfilter (<code>discovery/personen.py</code>, <code>discovery/export.py</code>)</h3>'+
   '<p>Die Daten werden in einer konsistenten Read-Only-Snapshot-Transaktion (<code>REPEATABLE READ</code>) aus den Tabellen <code>courts</code>, <code>court_decisions</code>, <code>court_case_decision</code> und <code>court_cases</code> sowie optional dem Personenregister <code>curia_people</code> geladen:</p>'+
   '<ul>'+
    '<li><strong>Gericht:</strong> <code>courts.slug IN (\'eugh\', \'eug\')</code> → angezeigt als EuGH bzw. EuG.</li>'+
    '<li><strong>Entscheidungstyp-Filter:</strong> <code>decision_type IN (\'ARRET\', \'ARRET_DR\', \'ARRET_NP\', \'ARRET_EXT\', \'JUDG\', \'JUDGMENT\')</code>. Verweise (z.&nbsp;B. <code>ARRET_REF</code>) und Beschlüsse sind dadurch ausgeschlossen.</li>'+
    '<li><strong>Stichtag:</strong> <code>decision_date &lt;= Stichtag</code> (Parameter <code>--through</code>, Standard: Vortag in <code>Europe/Berlin</code>). Die Jahresachse zeigt stets das Entscheidungsjahr, nicht das Eingangsjahr der Vorlage.</li>'+
    '<li><strong>Plausibilitätsprüfung:</strong> Doppelte ECLI-Nummern oder Entscheidungen nach dem Stichtag brechen den Export ab (<code>ValueError</code>), sodass der bisherige Datenstand erhalten bleibt.</li>'+
   '</ul>'+
   '<h3>2. Verwendete Felder &amp; Aufbereitung (<code>compile_report()</code>)</h3>'+
   '<ul>'+
    '<li><strong>Rechtsgebiete (<code>subjects</code>):</strong> <code>subject_matter_codes</code> und <code>subject_matter_labels</code>, vereinheitlicht über <code>canonical_subjects()</code>. Sprach-Fallback: <code>de</code> → <code>en</code> → erste vorhandene Sprache → Code. Mehrfachzuordnungen je Urteil sind möglich.</li>'+
    '<li><strong>Vorlagestaat (<code>referring_countries</code>):</strong> <code>referring_country_code</code> (Großbuchstaben; <code>EL</code> → <code>GR</code>, <code>UK</code> → <code>GB</code>). Anzeige über die deutsche Länderliste (<code>COUNTRIES</code> in <code>discovery/observations.py</code>).</li>'+
    '<li><strong>Vorlegendes Gericht (<code>referring_courts</code>):</strong> <code>referring_court</code> (Mehrfachleerzeichen normalisiert). Gruppierungsschlüssel: <code>&lt;Staat&gt;:&lt;kleingeschriebener Gerichtsname&gt;</code>.</li>'+
    '<li><strong>Kammer / Spruchkörper (<code>chambers</code>):</strong> <code>formation_code</code> und <code>formation_labels</code>. Schlüssel: <code>&lt;slug&gt;:&lt;formation_code&gt;</code> (EuGH und EuG getrennt).</li>'+
    '<li><strong>Berichterstatter (<code>rapporteurs</code>):</strong> <code>reporting_judge_code</code> und <code>reporting_judge_labels</code>, angereichert über <code>curia_people</code> (kanonischer Name und <code>nationality_codes</code>).</li>'+
    '<li><strong>Generalanwalt (<code>advocates_general</code>):</strong> Primär aus <code>advocate_generals</code> (JSON-Liste). Fehlt diese Spalte oder ist sie leer, Rückfall auf <code>advocate_general_code</code> (getrennt an Leerzeichen; <code>advocate_general_labels</code> wird nur bei genau einem Code übernommen). Anreicherung ebenfalls über <code>curia_people</code>.</li>'+
    '<li><strong>Personenregister-Fallback:</strong> Ist <code>curia_people</code> nicht vorhanden oder nicht lesbar (MySQL-Fehler <code>1142</code> / <code>1146</code>), werden die Verfahrensnamen ohne Nationalität verwendet und ein Warnhinweis eingeblendet.</li>'+
   '</ul>'+
   '<h3>3. Zählweise, Quoten &amp; Darstellung (<code>public/personen.js</code>)</h3>'+
   '<ul>'+
    '<li><strong>Verbundene Rechtssachen:</strong> Alle Zuordnungen eines Urteils werden dedupliziert (<code>unique(...)</code>), sodass jedes Urteil je Person, Kammer, Staat, Gericht oder Rechtsgebiet nur einmal zählt.</li>'+
    '<li><strong>Jahresdiagramme:</strong> Stapelhöhen zählen die einzelnen Zuordnungen je Entscheidungsjahr; bei Mehrfachzuordnungen können sie die Zahl der Urteile übersteigen. Richter und Generalanwälte werden nach ihrem ersten erfassten Falljahr im gewählten Zeitraum sortiert (keine Amtszeiten).</li>'+
    '<li><strong>Abdeckung &amp; Anteile:</strong> Die Abdeckungszeile nennt Urteile mit mindestens einer Angabe zur jeweiligen Rolle gegenüber allen Urteilen der Auswahl. Rechtsgebiets- und Rollenanteile beziehen sich ausschließlich auf Urteile mit bekannter Angabe zur selben Rolle; durch Mehrfachzuordnungen können Summen über 100&nbsp;% liegen.</li>'+
    '<li><strong>Farbzuweisung:</strong> Deterministischer FNV-1a-Hash aus Dimension und ID, damit dieselbe Person oder Kammer über Filterwechsel hinweg ihre Farbe behält.</li>'+
   '</ul>'+
   '<h3>4. Grenzen der Auswertung</h3>'+
   '<ul>'+
    '<li>Die Angaben stammen aus den verknüpften <strong>Verfahren</strong> und belegen keine gesondert geprüfte Urteilsbesetzung.</li>'+
    '<li>Vorlagen zählen Urteile mit Vorlagemetadaten, nicht neu eingegangene Vorabentscheidungsersuchen.</li>'+
    '<li>Fehlende Angaben werden nicht ergänzt und belegen keine Nichtzuordnung.</li>'+
    '<li>Rechtsgebietsanteile sind beschreibend und zeigen keine kausale Spezialisierung; Amtszeiten, Gericht, Fallmix und fehlende Angaben können Unterschiede erklären.</li>'+
   '</ul>'+
   '<p class="bModalNote"><strong>Hinweis für Pflege &amp; Nachvollziehbarkeit:</strong> Die Exportlogik liegt in <code>discovery/personen.py</code> und <code>discovery/export.py</code>. Bei Änderungen an SQL-Filtern, Feldern oder Zuordnungsregeln muss diese Beschreibung im Modal synchron angepasst werden.</p>'+
  '</div></dialog>';
 return btn+modal;
}
// Perma.cc übernimmt skriptübergreifende async-Funktionen als const ins Replay.
const renderPersons = async (state,change) => {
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
 const reverseGroup=['chambers','rapporteurs','advocates_general'].includes(state.nReverseGroup)?state.nReverseGroup:'advocates_general';
 const reverseSubjects=(data.subjects||[]).slice().sort((a,b)=>a.label.localeCompare(b.label,'de'));
 const reverseSubject=reverseSubjects.find(s=>s.id===(state.nReverseSubject||state.nSubject))||reverseSubjects[0];
 const reverse=reverseSubject?Persons.subjectPeople(data,state,reverseSubject.id,reverseGroup):{total:0,covered:0,missing:0,rows:[]};
 const controls=field('Gericht','nCourt',opt('','Beide Gerichte',state.nCourt||'')+['EuGH','EuG'].map(c=>opt(c,c,state.nCourt)).join(''))+field('Rechtsgebiet','nSubject',opt('','Alle Rechtsgebiete',state.nSubject||'')+(data.subjects||[]).map(s=>opt(s.id,s.label,state.nSubject)).join(''))+['nFrom','nTo'].map((k,i)=>'<label>'+['Ab Jahr','Bis Jahr'][i]+'<input type="number" min="1950" max="2100" data-filter="'+k+'" value="'+esc(state[k]||'')+'"></label>').join('');
 host.innerHTML=buildPersonsMethodModalHtml(data,esc)+(data.warnings?.length?'<p role="status" class="note">'+data.warnings.map(w=>esc(typeof w==='string'?w:JSON.stringify(w))).join(' · ')+'</p>':'')+'<div class="yearFilters">'+controls+'<button id="nReset">Zurücksetzen</button></div><p class="note">Datenstand '+esc(data.asof)+'. '+num(m.docs.length)+' Urteile in der Auswahl. Die Angaben stammen aus den verknüpften Verfahren; sie belegen keine gesondert geprüfte Besetzung jedes Urteils. Ein gemeinsames Urteil zählt einmal je Zuordnung, auch bei verbundenen Verfahren. Die Jahresachse zeigt das Entscheidungsjahr, nicht das Eingangsjahr der Vorlage. Fehlende Angaben werden nicht ergänzt.</p>'+
 Persons.dimensions.map(k=>'<section class="personPanel" id="n-'+k+'"><div class="topline"><h2>'+labels[k]+'</h2><button data-csv="'+k+'">CSV ↓</button></div><p class="note" data-coverage></p><div class="personGraph"></div><div class="personLegend"></div><div class="yearStep"><button data-prev aria-label="Vorheriges Jahr">←</button><label>Jahr<select data-year aria-label="Jahr auswählen"></select></label><button data-next aria-label="Nächstes Jahr">→</button></div><div data-values aria-live="polite"></div><details><summary>Alle Jahreszahlen als Tabelle</summary><div data-table></div></details></section>').join('')+
 '<section class="personPanel"><div class="topline"><h2>Gerichte mit den meisten Vorlagen</h2><button data-csv="referring_courts">CSV ↓</button></div><p class="note">Urteile mit mindestens einer Vorlage des Gerichts; verbundene Verfahren zählen je Gericht einmal. Alle erfassten Gerichte, nach Zahl absteigend.</p><div id="nCourts"></div></section>'+
 '<section class="personPanel"><h2>Rechtsgebiete und Zuordnungen</h2><div class="yearFilters">'+field('Vergleich nach','nGroup',['advocates_general','rapporteurs','chambers'].map(k=>opt(k,labels[k],group)).join(''))+field('Person / Kammer','nActor',actors.map(a=>opt(a.id,a.label+(a.nationality?' ('+a.nationality+')':''),actor?.id)).join(''))+'</div><p class="note">Anteil eines Rechtsgebiets an allen Urteilen der gewählten Person oder Kammer gegenüber dem Anteil in der gefilterten Auswahl mit Angaben zur selben Rolle. Mehrfachzuordnungen sind möglich. Diese beschreibenden Anteile zeigen keine kausale Spezialisierung; Amtszeiten, Gericht, Fallmix und fehlende Angaben können Unterschiede erklären.</p><button data-csv="subjects">CSV ↓</button><div id="nSubjects"></div></section>'+
 '<section class="personPanel" id="nReverse"><div class="topline"><h2>Wer bearbeitet dieses Rechtsgebiet?</h2><button data-csv="subjectPeople">CSV ↓</button></div><div class="yearFilters">'+field('Rechtsgebiet für diese Tabelle','nReverseSubject',reverseSubjects.map(s=>opt(s.id,s.label,reverseSubject?.id)).join(''))+field('Rolle','nReverseGroup',['advocates_general','rapporteurs','chambers'].map(k=>opt(k,labels[k],reverseGroup)).join(''))+'</div><p class="note">Gericht und Jahresgrenzen oben gelten auch hier. Das Rechtsgebiet wird für diese Tabelle separat gewählt. Gezählt werden Urteile mit verknüpften Verfahrensmetadaten; die Angaben belegen keine gesondert geprüfte Urteilsbesetzung. Mehrere Zuordnungen je Urteil sind möglich, daher können die Anteile zusammen über 100 % liegen.</p><div id="nSubjectPeople" aria-live="polite"></div></section>';
 const methodModal=host.querySelector('#nMethodModal'),methodOpen=host.querySelector('#nMethodOpen'),methodClose=host.querySelector('#nMethodClose');
 if(methodModal&&methodOpen){
  methodOpen.onclick=()=>{if(typeof methodModal.showModal==='function')methodModal.showModal();else methodModal.setAttribute('open','');};
  if(methodClose)methodClose.onclick=()=>methodModal.close();
  methodModal.addEventListener('click',e=>{if(e.target===methodModal)methodModal.close();});
 }
 host.querySelectorAll('[data-filter]').forEach(el=>el.onchange=()=>{
  const key=el.dataset.filter,patch={[key]:el.value};
  const preserve=key==='nReverseSubject'||key==='nReverseGroup';
  const sectionTop=preserve?host.querySelector('#nReverse').getBoundingClientRect().top:0;
  if(key==='nGroup')patch.nActor='';
  if(key==='nFrom'&&state.nTo&&el.value>state.nTo)patch.nTo=el.value;
  if(key==='nTo'&&state.nFrom&&el.value<state.nFrom)patch.nFrom=el.value;
  change(patch);
  if(preserve)requestAnimationFrame(()=>{
   if(host.hidden)return;
   const section=host.querySelector('#nReverse'),control=section?.querySelector('[data-filter="'+key+'"]');
   if(!control)return;
   control.focus({preventScroll:true});
   window.scrollBy(0,section.getBoundingClientRect().top-sectionTop);
  });
 });
 host.querySelector('#nReset').onclick=()=>change(Object.fromEntries(Persons.keys.map(k=>[k,''])));
 const csvRows={};
 const plots=[];
 for(const key of Persons.dimensions){
  const panel=host.querySelector('#n-'+key),all=Persons.series(key,m.groups(key)),covered=m.docs.filter(d=>d[key]?.length).length;
  const years=m.years.length?Array.from({length:+m.years.at(-1)-(+m.years[0])+1},(_,i)=>String(+m.years[0]+i)):[];
  const series=all;
  panel.querySelector('[data-coverage]').textContent=num(covered)+' / '+num(m.docs.length)+' Urteile mit Angaben ('+pct(covered,m.docs.length)+'). '+num(m.docs.length-covered)+' ohne Angaben. Alle Zuordnungen erscheinen einzeln. Legende und Jahreswerte zeigen nur Zuordnungen mit Fällen im gewählten Jahr. Richter und Generalanwälte sind in Grafik und Tabelle nach ihrem ersten erfassten Falljahr im gewählten Zeitraum geordnet; dies beschreibt keine Amtszeiten. Stapelhöhen zählen Zuordnungen, Mehrfachzuordnungen können die Zahl der Urteile übersteigen.';
  csvRows[key]=[['Zuordnung','Nationalität',...years],...all.map(r=>[r.label,r.nationality,...years.map(y=>r.years[y]||0)])];
  panel.querySelector('[data-table]').innerHTML=table(csvRows[key][0],csvRows[key].slice(1));
  const yearSelect=panel.querySelector('[data-year]');
  yearSelect.innerHTML=years.map(y=>opt(y,y,years.at(-1))).join('');
  yearSelect.disabled=!years.length;
  const personal=['rapporteurs','advocates_general'].includes(key);
  panel.querySelector('.personLegend').hidden=personal;
  const graph=panel.querySelector('.personGraph');
  let selectedYear=years.length-1;
  const showYear=index=>{
   selectedYear=Math.max(0,Math.min(years.length-1,index));
   yearSelect.value=years[selectedYear]||'';
   const active=Persons.activeYear(series,years[selectedYear]);
   panel.querySelector('.personLegend').innerHTML=active.map(s=>'<span><i style="background:'+s.color+'"></i>'+esc(s.label+(s.nationality?' ('+s.nationality+')':''))+'</span>').join('');
   panel.querySelector('[data-prev]').disabled=selectedYear<=0;panel.querySelector('[data-next]').disabled=selectedYear>=years.length-1;
   panel.querySelector('[data-values]').innerHTML=(personal?'<p class="note">Nur Personen mit Urteilen im gewählten Jahr.</p>':'')+(active.length?active.map(s=>'<div class="yrItem"><i style="background:'+s.color+'"></i><span>'+esc(s.label+(s.nationality?' ('+s.nationality+')':''))+'</span><b>'+num(s.years[years[selectedYear]])+'</b></div>').join(''):'<p class="note">Keine Zuordnungen mit Fällen in diesem Jahr.</p>');
  };
  yearSelect.onchange=()=>showYear(years.indexOf(yearSelect.value));
  panel.querySelector('[data-prev]').onclick=()=>showYear(selectedYear-1);panel.querySelector('[data-next]').onclick=()=>showYear(selectedYear+1);
  graph.tabIndex=0;graph.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();showYear(selectedYear+(e.key==='ArrowLeft'?-1:1))}};
  const plot=()=>{
   if(!years.length){graph.innerHTML='<p>Keine Urteile in dieser Auswahl.</p>';showYear(0);return;}
   const w=Math.max(320,graph.clientWidth),left=52,h=245,step=(w-left-12)/years.length;
   const peak=Math.max(1,...years.map(y=>series.reduce((s,r)=>s+(r.years[y]||0),0))),tick=Math.ceil(peak/4),scale=220/(4*tick);
   let svg='<svg width="100%" viewBox="0 0 '+w+' 280" role="img" aria-label="'+esc(labels[key])+' nach Entscheidungsjahr">';
   for(let j=0;j<=4;j++)svg+='<path d="M'+left+' '+(h-j*tick*scale)+'H'+w+'" stroke="#d4dad7"/><text x="46" y="'+(h-j*tick*scale+4)+'" text-anchor="end">'+num(j*tick)+'</text>';
   years.forEach((y,i)=>{let top=h;for(const r of series){const n=r.years[y]||0;if(!n)continue;const height=n*scale;top-=height;svg+='<rect x="'+(left+i*step+step*.1)+'" y="'+top+'" width="'+step*.8+'" height="'+height+'" fill="'+r.color+'"><title>'+esc(y+' · '+r.label+': '+n)+'</title></rect>';}if(i%Math.max(1,Math.ceil(56/step))===0||i===years.length-1)svg+='<text x="'+(left+(i+.5)*step)+'" y="267" text-anchor="middle">'+y+'</text>';});
   graph.innerHTML=svg+'</svg>';
   graph.onpointerdown=e=>showYear(Math.floor(((e.clientX-graph.getBoundingClientRect().left)*w/graph.getBoundingClientRect().width-left)/step));
   showYear(selectedYear);
  };plots.push(plot);
 }
 const courts=m.groups('referring_courts');csvRows.referring_courts=[['Gericht','Staat','Urteile'],...courts.map(c=>[c.label,c.country,c.count])];host.querySelector('#nCourts').innerHTML=table(...[csvRows.referring_courts[0],csvRows.referring_courts.slice(1)]);
 const subjectRows=actor?m.subjectRows(group,actor.id):[];
 csvRows.subjects=[['Rechtsgebiet','Urteile der Auswahl','Alle Urteile der Person/Kammer','Rechtsgebiet im Gesamtkorpus','Korpus mit Rollenangabe'],...subjectRows.map(s=>[s.label,s.count,s.denominator,s.total,s.baseline])];
 host.querySelector('#nSubjects').innerHTML=actor?'<p>'+esc(actor.label)+' · '+num(m.docs.filter(d=>d[group]?.includes(actor.id)).length)+' Urteile</p>'+table(['Rechtsgebiet','Urteile','Anteil Person/Kammer','Anteil des Rechtsgebiets an allen Verfahren'],subjectRows.map(s=>[s.label,s.count+' / '+s.denominator,pct(s.count,s.denominator),pct(s.total,s.baseline)])):'<p>Keine Angaben für diese Auswahl.</p>';
 if(actor){
  const header=host.querySelector('#nSubjects th:last-child');
  const role={advocates_general:'ein Generalanwalt',rapporteurs:'ein Berichterstatter',chambers:'eine Kammer'}[group];
  const note='Berücksichtigt werden nur Urteile, bei denen '+role+' bekannt ist. Der Anteil bezieht sich auf alle diese Urteile in der aktuellen Auswahl.';
  const info=document.createElement('button'),tip=document.createElement('span');
  info.type='button';info.className='personRoleInfo';info.textContent='ⓘ';info.setAttribute('aria-label','Bezugsgröße erklären');info.setAttribute('aria-describedby','nRoleTooltip');
  tip.id='nRoleTooltip';tip.className='personRoleTooltip';tip.setAttribute('role','tooltip');tip.setAttribute('popover','auto');tip.textContent=note;
  header.append(' ',info);host.querySelector('#nSubjects').append(tip);
  info.setAttribute('aria-controls',tip.id);
  const show=()=>{
   tip.showPopover();
   const box=info.getBoundingClientRect();
   tip.style.left=Math.max(8,Math.min(box.right-tip.offsetWidth,window.innerWidth-tip.offsetWidth-8))+'px';
   tip.style.top=Math.max(8,Math.min(box.bottom+6,window.innerHeight-tip.offsetHeight-8))+'px';
  };
  info.onclick=info.onmouseenter=info.onfocus=show;
  info.onmouseleave=()=>{if(document.activeElement!==info)tip.hidePopover()};
  info.onblur=()=>tip.hidePopover();
 }
 const roleNames={advocates_general:'Generalanwalt',rapporteurs:'Berichterstatter',chambers:'Kammer'};
 csvRows.subjectPeople=[['Rechtsgebiet','Rolle','Person / Kammer','Nationalität','Urteile','Urteile des Rechtsgebiets mit bekannter Rolle','Alle Urteile des Rechtsgebiets','Anteil in %'],...reverse.rows.map(r=>[reverseSubject.label,roleNames[reverseGroup],r.label,r.nationality,r.count,reverse.covered,reverse.total,r.count*100/reverse.covered])];
 host.querySelector('#nSubjectPeople').innerHTML='<p>'+esc(reverseSubject?.label||'Kein Rechtsgebiet vorhanden')+' · '+num(reverse.total)+' Urteile, davon '+num(reverse.covered)+' mit Angabe zur Rolle „'+roleNames[reverseGroup]+'“. '+num(reverse.missing)+' ohne Rollenangabe.</p><p class="note">Der Anteil bezieht sich auf die '+num(reverse.covered)+' Urteile dieses Rechtsgebiets mit bekannter Rolle.</p>'+(reverse.rows.length?table([roleNames[reverseGroup],'Nationalität','Urteile','Anteil an Verfahren des Rechtsgebiets'],reverse.rows.map(r=>[r.label,r.nationality,num(r.count),pct(r.count,reverse.covered)])):'<p>Keine Zuordnungen für dieses Rechtsgebiet im gewählten Gericht und Zeitraum.</p>');
 host.querySelectorAll('[data-csv]').forEach(b=>b.onclick=()=>{const url=URL.createObjectURL(new Blob([Persons.csv(csvRows[b.dataset.csv])],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='lawdb-personen-'+b.dataset.csv+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
 plots.forEach(p=>p());personsObserver=new ResizeObserver(()=>plots.forEach(p=>p()));host.querySelectorAll('.personGraph').forEach(g=>personsObserver.observe(g));
};
