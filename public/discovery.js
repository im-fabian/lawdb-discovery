'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = n => n.toLocaleString('de-DE');
const decimal = n => n.toLocaleString('de-DE', {maximumFractionDigits:1});
const pct = (n,d) => d ? decimal(n/d*100)+' %' : '–';
const delta = ({before:[a,b], after:[c,d]}) => (c/d-a/b)*100;
const diff = s => (delta(s)>0?'+':'') + decimal(delta(s)) + ' Pp.';
const sum = rows => rows.reduce(([n,a,h],[x,y,z=0])=>[n+x,a+y,h+z],[0,0,0]);
const searchText = value => String(value??'').trim().toLowerCase().replaceAll('ß','ss');
const participationKeys=Participation.keys;
const passageKeys=['pCourt','pSubject','pTopic','pSub','pKind','pBreadth','pIssue','pQuery','pDoc','pYear','pHit','pVersion'];
let showPassages=false;
function navigation(){
  $('nav').innerHTML=Object.entries(pages).filter(([k])=>k!=='passagen'||showPassages)
    .sort(([a,[al]],[b,[bl]])=>a==='bericht'?-1:b==='bericht'?1:a==='korpus'?1:b==='korpus'?-1:al.localeCompare(bl,'de'))
    .map(([k,[label]])=>'<a href="'+esc(path({page:k,topic:'',key:'',q:'',subject:''}))+'" '+(k===state.page?'aria-current="page"':'')+'>'+label+'</a>').join('');
}
async function checkPassages(){
  try{
    const result=await fetch('data/passages.json',{method:'HEAD',cache:'no-cache'});
    showPassages=result.ok&&!result.headers.get('content-type')?.includes('text/html');
  }catch{showPassages=false}
  if(state)navigation();
  return showPassages;
}
const pages = {
  personen:['Personen und Gerichte','Personen und Gerichte','Erkunde Vorlageherkunft, Spruchkörper, Berichterstatter und Generalanwälte sowie ihre amtlichen Rechtsgebiete.'],
  beteiligung:['Beteiligungen','Regierungen und Institutionen vor Gericht','Erkunde ausdrücklich belegte Erklärungen in Urteilen: nach Regierung, Rechtsgebiet und Herkunft der Vorlage.'],
  bericht:['Überblick','Was verändert sich in Europas Rechtsprechung?','Die aktuelle Auswertung zeigt frühe Signale und historische Strukturbrüche. Die neuesten Zeitpunkte stehen oben. Ein statistischer Befund allein belegt keinen juristischen Kurswechsel.'],
  themen:['Themen','Themen und Rechtsgebiete','Erkunde automatisch gefundene Themen und die von CURIA vergebenen Rechtsgebiete. Ein Urteil kann mehreren Rechtsgebieten zugeordnet sein.'],
  passagen:['Textstellen','Themen in einzelnen Textstellen','Erkunde die Argumentation innerhalb der Urteile. Hier erhält jede analysierte Textstelle eine eigene Zuordnung. Der Bereich „Themen“ zeigt die Einordnung ganzer Urteile.'],
  brueche:['Strukturbrüche','Wendepunkte im Zeitverlauf','Vergleiche Zeiträume vor und nach einem statistischen Bruch. Auch Änderungen des Fallmixes oder der Übersetzungspraxis können eine Verschiebung erklären.'],
  sprache:['Sprache','Wie formulieren die Gerichte?','Verfolge, in wie vielen Urteilen eine Wortfolge vorkommt. Mehrfache Nennungen im selben Urteil zählen einmal.'],
  jahre:['Jahresvergleich','Entwicklung nach Jahren','Vergleiche die Zahl der Urteile von EuGH und EuG insgesamt, nach Rechtsgebiet oder nach automatisch erkanntem Thema.'],
  korpus:['Korpus & Methodik','Welche Urteile fließen ein?','Die Auswertung umfasst deutschsprachige Urteile von EuGH und EuG. Die Abdeckung zeigt, für wie viele Urteile ein auswertbarer Text vorliegt.']
};
let db, state, rows=[], selected;
const path = options => {
  const p=new URLSearchParams();
  const params={...state,...options};
  if(params.page!=='personen')for(const key of Persons.keys)delete params[key];
  if(params.page!=='beteiligung')for(const key of participationKeys)delete params[key];
  if(params.page!=='passagen'){
    for(const key of passageKeys) delete params[key];
  }
  if(params.page!=='jahre'){
    for(const key of ['ykind','ylabel','ycourt','yfrom','yto','ylines','yscale']) delete params[key];
  }
  if(!['bericht','brueche'].includes(params.page)){
    for(const key of ['kind','direction','from']) delete params[key];
  }
  for(const [k,v] of Object.entries(params)) if(v) p.set(k,v);
  return '#'+p;
};
function change(options) {
  history.replaceState(null,'',path(options));
  render();
}
const signals = r => r.signals.filter(s=>{
  if(!['bericht','brueche'].includes(state.page)) return true;
  if(state.page==='brueche' && s.kind!=='break') return false;
  if(state.from && Number(db.quarters[s.index].slice(0,4))<Number(state.from)) return false;
  if(state.direction==='up') return delta(s)>0;
  if(state.direction==='down') return delta(s)<0;
  return true;
}).sort((a,b)=>b.index-a.index);
const last = r => signals(r)[0];
function table(headers,body) {
  return '<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+body.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function method() {
  const years={};
  const summary=[];
  for(const [court,data] of Object.entries(db.coverage)) {
    const [n,a]=sum(data);
    summary.push([court,num(n),num(a),pct(a,n)]);
    data.forEach(([x,y],i)=>{
      const year=db.quarters[i].slice(0,4);
      const row=years[year]??={};
      const t=row[court]??=[0,0];
      t[0]+=x;t[1]+=y;
    });
  }
  $('method').innerHTML=table(['Gericht','Urteile','Auswertbar','Abdeckung'],summary)+
    '<h3>Abdeckung nach Entscheidungsjahr</h3>'+table(['Jahr','EuGH','EuG'],Object.keys(years).reverse().map(y=>[y,...['EuGH','EuG'].map(c=>{
      const [n,a]=years[y][c]||[0,0];
      return n?num(a)+' / '+num(n)+' · '+pct(a,n):'–';
    })]))+
    (db.sections?'<h3>Textgrundlage</h3><p>Bei '+num(db.sections.reasons||0)+' Urteilen kennzeichnet eine Überschrift den Beginn der Gründe. Bei '+num(db.sections.partial||0)+' weiteren Texten beginnt der Auszug beispielsweise mit den Vorlagefragen. Bei '+num(db.sections.unsegmented||0)+' Urteilen war der Beginn nicht zuverlässig erkennbar. Diese Texte können auch Sachverhalt und Parteivorbringen enthalten. Bei '+num(db.sections.operative||0)+' Urteilen ist der Tenor vorhanden, die Gründe sind nicht eindeutig erkennbar. Auch diese Urteile fließen in die Textanalyse ein.</p><p>Für '+num(db.sections.missing||0)+' Urteile fehlt der deutsche Text. Bei '+num(db.sections.reference||0)+' weiteren Einträgen liegt nur ein Verweis ohne Urteilstext vor. Es gilt keine Mindestlänge für einen Urteilstext.</p><p>Suche und Auswertung behandeln „ß“, „ẞ“ und „ss“ gleich. Die Belege zeigen die Originalschreibweise.</p>':'')+
    '<h3>Wie lese ich die Zeitreihen?</h3><p>Bei Themen und Formulierungen teilen wir die Zahl der Urteile mit einem Treffer durch die Zahl der auswertbaren Texte in der Gruppe. Bei CURIA-Rechtsgebieten ist die Bezugsgröße die Zahl der Urteile mit mindestens einer Rechtsgebietsangabe. Das letzte Quartal kann unvollständig sein. Nur abgeschlossene Quartale gehen in die Signalprüfung ein. Zeiträume ohne auswertbare Texte bleiben leer. Die Reihen für beide Gerichte sind getrennt. Bei einem Rechtsgebietsfilter wird die Auswahl auf die dafür berechneten Reihen beschränkt.</p>'+
    '<h3>Wie entstehen die Hinweise?</h3><p>PELT sucht anhand der binomialen Log-Likelihood nach Veränderungen. Wir verlangen mindestens vier Quartale und 30 Beobachtungen je Seite. Bei weniger als 80 % Abdeckung unterbrechen wir die betrachtete Zeitreihe. Der exakte Fisher-Test wird für die Bruchpunktsuche nach Bonferroni und über die Reihen nach Benjamini und Hochberg korrigiert. Wir zeigen Strukturbrüche bis q = 0,05, deren Zeitpunkt in mindestens 80 von 100 parametrischen Bootstrap-Wiederholungen um höchstens zwei Quartale abweicht. Frühe Signale vergleichen die letzten vier mit den vorherigen zwölf abgeschlossenen Quartalen bei q ≤ 0,10, ohne Stabilitätstest. Pp. steht für Prozentpunkte.</p>'+
    (db.model?'<h3>Themenmodell</h3><p>'+esc(db.model)+'</p>':'')+
    '<h3>Grenzen der Interpretation</h3><p>Fehlende Texte, nachträgliche Ergänzungen und veränderte Fallzahlen beeinflussen die Zeitreihen. Die Ausschnitte dienen der Orientierung. Prüfe die Argumentation im vollständigen Urteil auf LawDB. Der Zeitpunkt eines Signals gibt den Zeitraum der Veränderung an.</p>';
}
function render() {
  const filters=new URLSearchParams(location.hash.slice(1));
  const keys=[...Persons.keys,...participationKeys,...passageKeys,'page','key','q','court','subject','topic','kind','direction','from','ykind','ylabel','ycourt','yfrom','yto','ylines','yscale'];
  state=Object.fromEntries(keys.filter(key=>filters.has(key)).map(key=>[key,filters.get(key)]));
  if(!Object.hasOwn(pages,state.page)) state.page='bericht';
  const [title,heading,description]=pages[state.page];
  document.title=title+' · LawDB Discovery';
  navigation();
  const persons=state.page==='personen';
  $('personen').hidden=!persons;
  const participation=state.page==='beteiligung';
  $('beteiligung').hidden=!participation;
  const passages=state.page==='passagen';
  $('passagen').hidden=!passages;
  if(!db&&!passages&&!participation&&!persons){
    $('content').hidden=true;
    $('status').hidden=false;
    return;
  }
  $('content').hidden=false;
  $('status').hidden=true;
  const stamp=(passages||participation||persons)?'':('<span class="tag">Datenstand '+esc(db.asof)+'</span>');
  $('intro').innerHTML=stamp+'<h1>'+heading+'</h1><p>'+description+'</p>';
  const corpus=state.page==='korpus', annual=state.page==='jahre';
  $('controls').hidden=$('grid').hidden=corpus||annual||passages||participation||persons;
  $('method').hidden=!corpus;
  $('jahre').hidden=!annual;
  $('atlas').hidden=persons||participation||passages||!db;
  if(persons)return renderPersons(state,change);
  if(participation)return renderParticipation(state,change);
  if(db)atlas();
  if(passages) return renderPassages(state);
  if(corpus) return method();
  if(annual) return renderYears(db,state,change);
  const changes=['bericht','brueche'].includes(state.page);
  $('signalControls').hidden=!changes;
  if(changes){
    const years=[...new Set(db.quarters.map(q=>q.slice(0,4)))].reverse();
    $('from').innerHTML='<option value="">Alle Jahre</option>'+years.map(y=>'<option>'+esc(y)+'</option>').join('');
    for(const id of ['kind','direction','from']) $(id).value=state[id]||'';
  }
  $('court').value=state.court||'';
  if($('search').value!==(state.q||'')) $('search').value=state.q||'';
  const pool=db.series.filter(r=>(!state.court||r.court===state.court) && (
    state.page==='themen'?r.type!=='Formulierung':state.page==='sprache'?r.type==='Formulierung':
    r.signals.some(s=>state.page==='bericht'||s.kind==='break')));
  const subjects=[...new Set(pool.map(r=>r.subject).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de'));
  $('subject').innerHTML='<option value="">Gesamtkorpus</option>'+subjects.map(s=>'<option>'+esc(s)+'</option>').join('');
  $('subject').value=state.subject||'';
  const query=searchText(state.q);
  rows=pool.filter(r=>(r.subject||'')===(state.subject||'') && searchText(r.label).includes(query)
    && (!changes||((!state.kind||r.type===state.kind)&&last(r))));
  rows.sort((a,b)=>changes?last(b).index-last(a).index||Math.abs(delta(last(b)))-Math.abs(delta(last(a))):b.stats[2]-a.stats[2]);
  selected=rows.find(r=>r.key===state.key)||rows[0];
  $('count').textContent=num(rows.length)+(rows.length===1?' Zeitreihe · ':' Zeitreihen · ')+(changes?'Nach Zeitpunkt':'Nach Trefferzahl');
  $('list').innerHTML=rows.map((r,i)=>{
    const s=last(r);
    return '<button class="item" data-i="'+i+'" aria-pressed="'+(r===selected)+'"><span class="tag">'+esc(r.court)+' · '+esc(r.type)+'</span><strong>'+esc(r.label)+'</strong><small>'+(s?esc(db.quarters[s.index])+' · '+(s.kind==='break'?'Bruch':'Frühes Signal')+' · <span class="delta">'+diff(s)+'</span>':num(r.stats[2])+' Urteile')+'</small></button>';
  }).join('');
  $('list').scrollTop=0;
  const active=$('list').querySelector('[aria-pressed=true]');
  if(active) $('list').scrollTop=active.getBoundingClientRect().top-$('list').getBoundingClientRect().top-60;
  detail();
}
let quarterResize;
function chart(r) {
  const host=$('chart');

  const data=r.quarters, start=data.findIndex(([n])=>n>0);
  if(start<0) return;
  const end=data.length-1;
  let index=Math.max(start,Math.min(end,last(r)?.index??end));
  host.innerHTML='<div class="quarterBar">'+
    '<button type="button" id="prevQuarter" aria-label="Voriges Quartal">←</button>'+
    '<div id="quarterReading" aria-live="polite" aria-atomic="true"></div>'+
    '<button type="button" id="nextQuarter" aria-label="Nächstes Quartal">→</button></div>'+
    '<div id="quarterSlider" tabindex="0" role="slider" aria-label="Quartal auswählen" aria-valuemin="'+start+'" aria-valuemax="'+end+'"></div>'+
    '<small class="legend">Anteil je Quartal · Gestrichelt: Signal · Beige: unter 80 % Abdeckung</small>';
  const slider=$('quarterSlider');
  let w=0,step=0;
  const h=216, x=i=>52+step*(i-start+.5);
  const peak=Math.min(100,Math.max(1,Math.ceil(Math.max(...data.map(([,a,b])=>a?100*b/a:0)))));
  const y=v=>h-190*v/peak;
  function paint(){
    const width=Math.max(270,Math.round(host.clientWidth));
    if(width===w)return;
    w=width;
    step=(w-68)/(data.length-start);
    const svg=['<svg aria-hidden="true" class="chart" viewBox="0 0 '+w+' 248">'];
    for(let i=0;i<=4;i++){
      const v=peak*i/4;
      svg.push('<path d="M52 '+y(v)+'H'+(w-16)+'" stroke="#d4dad7"/><text x="46" text-anchor="end" y="'+(y(v)+4)+'">'+decimal(v)+' %</text>');
    }
    let line='',connected=false;
    const interval=Math.max(1,Math.ceil((data.length-start)/Math.max(3,Math.floor((w-68)/64))/4));
    data.forEach(([n,a,b],i)=>{
      if(i<start) return;
      if((i-start)%(interval*4)===0&&x(i)<w-18) svg.push('<text x="'+x(i)+'" y="237" text-anchor="middle">'+esc(db.quarters[i].slice(0,4))+'</text>');
      if(n&&a/n<.8) svg.push('<rect x="'+(x(i)-step/2)+'" y="26" width="'+step+'" height="190" fill="#f9e5cf"/>');
      if(a) {
        line+=(connected?'L':'M')+x(i)+' '+y(100*b/a);
        svg.push('<circle cx="'+x(i)+'" cy="'+y(100*b/a)+'" r="1.8" fill="#006b60"/>');
      }
      connected=!!a;
    });
    svg.push('<path d="'+line+'" fill="none" stroke="#006b60" stroke-width="1.7"/>');
    for(const s of signals(r)) svg.push('<path d="M'+x(s.index)+' 22V216" stroke="#a74320" stroke-width="2" stroke-dasharray="4 3"/>');
    slider.innerHTML=svg.join('')+
      '<g id="quarterGuide"><path d="M0 20V222" stroke="currentColor" stroke-width="2"/>'+
      '<circle id="quarterPoint" r="6" stroke="white" stroke-width="2.5" fill="currentColor"/></g></svg>';
    select(index);
  }
  function select(next){
    index=Math.min(end,Math.max(start,next));
    const [,a,b]=data[index];
    const period=db.quarters[index], fraction=pct(b,a);
    const counts=a?num(b)+' von '+num(a)+(a===1?' Urteil':' Urteilen'):'Keine auswertbaren Urteile';
    $('quarterGuide').setAttribute('transform','translate('+x(index)+' 0)');
    $('quarterPoint').setAttribute('cy',a?y(100*b/a):0);
    $('quarterPoint').setAttribute('visibility',a?'visible':'hidden');
    $('quarterReading').innerHTML='<strong>'+esc(period)+'</strong> <b>'+fraction+'</b><span>'+counts+'</span>';
    slider.setAttribute('aria-valuenow',index);
    slider.setAttribute('aria-valuetext',period+' · '+counts+(a?' · '+fraction:''));
    $('prevQuarter').disabled=index===start;
    $('nextQuarter').disabled=index===end;
  }
  function atPointer(event){
    const bounds=slider.getBoundingClientRect();
    if(!bounds.width) return;
    const position=(event.clientX-bounds.left)*w/bounds.width;
    const next=Math.max(start,Math.min(end,start+Math.floor((position-52)/step)));
    if(next!==index) select(next);
  }
  slider.onpointerdown=event=>{
    if(event.isPrimary===false) return;
    if(event.pointerType==='touch') slider.setPointerCapture(event.pointerId);
    atPointer(event);
  };
  slider.onpointermove=event=>{
    if(event.isPrimary!==false) atPointer(event);
  };
  slider.onkeydown=event=>{
    const moves={ArrowLeft:index-1,ArrowDown:index-1,ArrowRight:index+1,ArrowUp:index+1,
      PageUp:index+4,PageDown:index-4,Home:start,End:end};
    if(!Object.hasOwn(moves,event.key))return;
    event.preventDefault();
    select(moves[event.key]);
  };
  $('prevQuarter').onclick=()=>select(index-1);
  $('nextQuarter').onclick=()=>select(index+1);
  quarterResize=paint;
  paint();
}
function example(e) {
  const label=esc(e.case_number||e.ecli||e.date);
  const ref=/^https:\/\/(?:www\.)?lawdb\.eu\//i.test(e.url)?'<a href="'+esc(e.url)+'" target="_blank" rel="noopener">'+label+' ↗</a>':label;
  return '<blockquote>'+ref+' <small>'+esc(e.date)+' · '+esc(e.ecli)+'</small><p>'+esc(e.snippet)+'</p></blockquote>';
}
const headers=['Quartal','Gesamt','Bezugsgröße','Treffer','Anteil'];
function detail() {
  quarterResize=null;
  const r=selected;
  if(!r) {
    $('detail').innerHTML='<h2>Keine passenden Reihen</h2><p>Ändere die Filter oder wähle einen anderen Bereich. Bei kleinen Fallzahlen können statistische Hinweise fehlen.</p>';
    return;
  }
  const [n,a,b]=r.stats;
  const metadata=r.type==='Rechtsgebiet';
  $('detail').innerHTML='<div class="topline"><span class="tag">'+esc([r.court,r.type,r.subject].filter(Boolean).join(' · '))+'</span><div class="export-actions"><button id="exportSvg" title="Vektorgrafik, 180 mm breit">SVG ↓</button><button id="exportPng" title="180 mm breit, 300 dpi">PNG ↓</button><button id="csv">CSV ↓</button></div></div><p id="exportStatus" class="note" role="status" hidden></p><h2>'+esc(r.label)+'</h2>'+
    '<dl><div><dt>Treffer</dt><dd>'+num(b)+'</dd></div><div><dt>'+(metadata?'Urteile mit Rechtsgebiet':'Auswertbare Texte')+'</dt><dd>'+num(a)+'</dd></div><div><dt>Anteil</dt><dd>'+pct(b,a)+'</dd></div></dl>'+
    '<div id="chart"></div>'+
    signals(r).map(s=>{
      const [h1,n1]=s.before,[h2,n2]=s.after;
      return '<div class="signal"><b>'+(s.kind==='break'?'Strukturbruch':'Frühes Signal')+' · '+esc(db.quarters[s.index])+' · '+diff(s)+'</b><p>'+esc(db.quarters[s.start])+' – '+esc(db.quarters[s.index-1])+' im Vergleich zu '+esc(db.quarters[s.index])+' – '+esc(db.quarters[s.end-1])+'</p><p>'+pct(h1,n1)+' ('+h1+'/'+n1+') → '+pct(h2,n2)+' ('+h2+'/'+n2+')</p><small>q '+(s.q<.001?'&lt; 0,001':s.q.toFixed(3).replace('.',','))+(s.kind==='break'?' · Stabilität '+pct(s.stability,1):'')+'</small>'+
        (s.examples?.length?'<details><summary>Belege zum Signal</summary>'+s.examples.map(example).join('')+'</details>':'')+'</div>';
    }).join('')+
    '<details><summary>Quartalswerte anzeigen</summary>'+table(headers,r.quarters.map(([n,a,h],i)=>[db.quarters[i],num(n),num(a),num(h),pct(h,a)]).reverse())+'</details>'+
    (r.examples?.length?'<h3>Aus den Urteilen</h3>'+r.examples.map(example).join(''):'');
  chart(r);
  for(const format of ['svg','png']) {
    const button=$('export'+(format==='svg'?'Svg':'Png'));
    button.onclick=async()=>{
      const status=$('exportStatus');
      button.disabled=true; status.hidden=false; status.textContent='Grafik wird vorbereitet …';
      try { await LawDBChartExport.download(r,db,signals(r),format); status.textContent='Download vorbereitet · 180 mm'+(format==='png'?' · 300 dpi':' · Vektorgrafik'); }
      catch(error) { status.textContent='Export fehlgeschlagen: '+error.message; }
      finally { button.disabled=false; }
    };
  }
  $('csv').onclick=()=>{
    const csv=[headers.slice(0,4),...r.quarters.map((v,i)=>[db.quarters[i],...v])].map(row=>row.join(';')).join('\r\n');
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));
    link.download='lawdb-'+r.court+'-'+r.label.replace(/[^\p{L}\d]+/gu,'-').slice(0,65)+'.csv';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
}
$('list').onclick=e=>{
  const button=e.target.closest('[data-i]');
  if(!button) return;
  $('list').querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
  selected=rows[Number(button.dataset.i)];
  button.setAttribute('aria-pressed','true');
  state.key=selected.key;
  history.replaceState(null,'',path({}));
  detail();
  if(window.innerWidth<=800) $('detail').scrollIntoView({block:'start'});
};
$('court').onchange=e=>change({court:e.target.value,key:'',subject:''});
$('subject').onchange=e=>change({subject:e.target.value,key:'',kind:state.kind==='Rechtsgebiet'?'':state.kind});
for(const id of ['kind','direction','from']){
  $(id).onchange=e=>change({[id]:e.target.value,key:'',subject:id==='kind'&&e.target.value==='Rechtsgebiet'?'':state.subject});
}
$('search').oninput=e=>change({q:e.target.value,key:''});
$('clear').onclick=()=>change({topic:'',court:'',subject:'',q:'',key:'',kind:'',direction:'',from:''});
window.addEventListener('resize',()=>{if(!$('grid').hidden) quarterResize?.()});
async function getLatest(){
  if(typeof DecompressionStream!=='undefined'){
    try{
      const gz=await fetch('data/latest.json.gz',{cache:'no-cache'});
      if(gz.ok) {
        const blob=await gz.blob();
        const stream=new Uint8Array(await blob.slice(0,2).arrayBuffer())[0]===31 ?
          blob.stream().pipeThrough(new DecompressionStream('gzip')) : blob.stream();
        return await new Response(stream).json();
      }
    }catch{ /* Load the plain JSON if compression is unavailable. */ }
  }
  const response=await fetch('data/latest.json',{cache:'no-cache'});
  if(!response.ok) throw new Error(response.status);
  return response.json();
}
async function load(){
  $('content').hidden=true;
  $('status').hidden=false;
  $('status').textContent='Daten werden geladen …';
  render();
  try {
    const data=await getLatest();
    data.series.forEach(r=>{
      r.stats=sum(r.quarters);
      r.signals??=[];
    });
    db=data;
    if(['passagen','beteiligung','personen'].includes(state.page)) return;
    $('content').hidden=false;
    render();
    $('status').hidden=true;
  }catch(error){
    db=null;
    $('content').hidden=!['passagen','beteiligung','personen'].includes(state.page);
    $('status').hidden=['passagen','beteiligung','personen'].includes(state.page);
    $('status').innerHTML='Derzeit sind keine Daten abrufbar. <a href="">Erneut laden</a>';
    console.error(error);
  }
}
let passageAvailable=checkPassages();
window.addEventListener('hashchange',render);
load();

function atlas(){
  const visible=state.page==='themen' && db.map?.length;
  $('atlas').hidden=!visible;
  if(!visible) return;
  const query=searchText(state.q);
  const matches=db.map.filter(([,,court,,,,label,subjects])=>
    (!state.court||state.court===court) && (!state.subject||subjects.includes(state.subject)) &&
    (!query||[label,...subjects].some(t=>searchText(t).includes(query))));
  const options=[...new Set(matches.map(p=>p[6]))].sort((a,b)=>a.localeCompare(b,'de'));
  const select=$('mapTopic');
  select.innerHTML='<option value="">Alle Themen</option>'+options.map(t=>'<option>'+esc(t)+'</option>').join('');
  if(options.includes(state.topic)) select.value=state.topic;
  select.onchange=()=>change({topic:select.value});
  const points=matches.filter(p=>!select.value||p[6]===select.value);
  $('mapCount').textContent=num(points.length)+(points.length===1?' Urteil':' Urteile');
  const canvas=$('plot'), marker=$('marker'), tip=$('tip'), panel=$('mapLink');
  const w=canvas.clientWidth,h=canvas.clientHeight,dpi=Math.min(window.devicePixelRatio||1,2);
  canvas.width=w*dpi; canvas.height=h*dpi;
  const ctx=canvas.getContext('2d');
  ctx.scale(dpi,dpi);
  ctx.globalAlpha=points.length>2000 ? .5 : .8;
  const coords=points.map(([x,y,court])=>{
    x=10+x*(w-20);y=10+y*(h-20);
    ctx.fillStyle=court==='EuGH'?'#006b60':'#a74320';
    ctx.beginPath();
    ctx.arc(x,y,points.length>2000?1.7:3,0,2*Math.PI);
    ctx.fill();
    return [x,y];
  });
  let chosen=-1;
  marker.hidden=tip.hidden=true;
  panel.textContent=points.length?'Wähle einen Punkt für Details.':'Keine Urteile für diese Filter.';
  function show(i,pin){
    marker.hidden=tip.hidden=i<0;
    if(i<0) return;
    const [x,y]=coords[i];
    const [,,court,date,number,url,topic]=points[i];
    const name=[court,number,date].filter(Boolean).join(' · ');
    marker.style.left=x+'px';
    marker.style.top=y+'px';
    tip.textContent=name+' — '+topic;
    tip.style.left=Math.max(0,Math.min(x+12,w-tip.offsetWidth))+'px';
    tip.style.top=(y>h/2?Math.max(0,y-tip.offsetHeight-12):y+12)+'px';
    if(pin) {
      chosen=i;
      const link=/^https:\/\/(?:www\.)?lawdb\.eu\//i.test(url)?'<a target="_blank" rel="noopener" href="'+esc(url)+'">'+esc(name)+' ↗</a>':esc(name);
      panel.innerHTML=link+' · '+esc(topic);
    }
  }
  function nearest(e){
    let best=-1, distance=225;
    for(let i=0;i<coords.length;i++){
      const d=(coords[i][0]-e.offsetX)**2+(coords[i][1]-e.offsetY)**2;
      if(d<distance){best=i;distance=d}
    }
    return best;
  }
  canvas.onpointermove=e=>{
    const i=nearest(e);
    canvas.style.cursor=i<0?'default':'pointer';
    show(i,false);
  };
  canvas.onpointerleave=()=>{show(chosen,false);tip.hidden=true};
  canvas.onclick=e=>show(nearest(e),true);
  canvas.onkeydown=e=>{
    if(e.key==='Enter') panel.querySelector('a')?.click();
    if(!points.length||!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const direction=['ArrowRight','ArrowDown'].includes(e.key)?1:-1;
    show(chosen<0?0:(chosen+direction+points.length)%points.length,true);
  };
}
let resizeAtlas;
window.addEventListener('resize',()=>{
  clearTimeout(resizeAtlas);
  if(!$('atlas').hidden) resizeAtlas=setTimeout(()=>{if(db) atlas()},150);
});
