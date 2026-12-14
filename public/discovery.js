'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = n => n.toLocaleString('de-DE');
const decimal = n => n.toLocaleString('de-DE', {maximumFractionDigits:1});
const pct = (n,d) => d ? decimal(n/d*100)+' %' : '–';
const delta = ({before:[a,b], after:[c,d]}) => (c/d-a/b)*100;
const diff = s => (delta(s)>0?'+':'') + decimal(delta(s)) + ' Pp.';
const sum = rows => rows.reduce(([n,a,h],[x,y,z=0])=>[n+x,a+y,h+z],[0,0,0]);
const pages = {
  bericht:['Monatsbericht','Was verändert sich in Europas Rechtsprechung?','Die aktuelle Auswertung zeigt frühe Signale und historische Strukturbrüche. Die neuesten Zeitpunkte stehen oben. Ein statistischer Befund allein belegt keinen juristischen Kurswechsel.'],
  themen:['Themen','Themen und Rechtsgebiete','Erkunde automatisch gefundene Themen und die von CURIA vergebenen Rechtsgebiete. Ein Urteil kann mehreren Rechtsgebieten zugeordnet sein.'],
  brueche:['Strukturbrüche','Wendepunkte im Zeitverlauf','Vergleiche Zeiträume vor und nach einem statistischen Bruch. Auch Änderungen des Fallmixes oder der Übersetzungspraxis können eine Verschiebung erklären.'],
  sprache:['Sprache','Wie formulieren die Gerichte?','Verfolge, in wie vielen Urteilen eine Wortfolge vorkommt. Mehrfache Nennungen im selben Urteil zählen einmal.'],
  korpus:['Korpus & Methodik','Welche Urteile fließen ein?','Die Auswertung umfasst deutschsprachige Urteile von EuGH und EuG. Die Abdeckung zeigt, für wie viele Urteile ein auswertbarer Text vorliegt.']
};
let db, state, revision=0, rows=[], selected;
const path = options => {
  const p=new URLSearchParams();
  for(const [k,v] of Object.entries({...state,...options})) if(v && !(k==='month'&&v==='latest')) p.set(k,v);
  return '#'+p;
};
function change(options) {
  history.replaceState(null,'',path(options));
  render();
}
const signals = r => r.signals.filter(s=>state.page!=='brueche'||s.kind==='break').sort((a,b)=>b.index-a.index);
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
    (db.sections?'<h3>Textgrundlage</h3><p>Für '+num(db.sections.reasons||0)+' Urteile wurden die Gründe anhand einer Überschrift erkannt. Bei '+num(db.sections.partial||0)+' weiteren Texten beginnt der Auszug beispielsweise bei den Vorlagefragen. Bei '+num(db.sections.unsegmented||0)+' Texten konnte der Beginn nicht zuverlässig erkannt werden. Diese können auch Sachverhalt und Parteivorbringen enthalten. '+num(db.sections.missing||0)+' Texte fehlen, '+num(db.sections.short||0)+' sind zu kurz.</p>':'')+
    '<h3>Wie lese ich die Zeitreihen?</h3><p>Bei Themen und Formulierungen teilen wir die Zahl der Urteile mit einem Treffer durch die Zahl der auswertbaren Texte in der Gruppe. Bei CURIA-Rechtsgebieten ist die Bezugsgröße die Zahl der Urteile mit mindestens einer Rechtsgebietsangabe. Das letzte Quartal kann unvollständig sein. Nur abgeschlossene Quartale gehen in die Signalprüfung ein. Zeiträume ohne auswertbare Texte bleiben leer. Die Reihen für beide Gerichte sind getrennt. Bei einem Rechtsgebietsfilter wird die Auswahl auf die dafür berechneten Reihen beschränkt.</p>'+
    '<h3>Wie entstehen die Hinweise?</h3><p>PELT sucht anhand der binomialen Log-Likelihood nach Veränderungen. Wir verlangen mindestens vier Quartale und 30 Beobachtungen je Seite. Bei weniger als 80 % Abdeckung unterbrechen wir die betrachtete Zeitreihe. Der exakte Fisher-Test wird für die Bruchpunktsuche nach Bonferroni und über die Reihen nach Benjamini und Hochberg korrigiert. Wir zeigen Strukturbrüche bis q = 0,05, deren Zeitpunkt in mindestens 80 von 100 parametrischen Bootstrap-Wiederholungen um höchstens zwei Quartale abweicht. Frühe Signale vergleichen die letzten vier mit den vorherigen zwölf abgeschlossenen Quartalen bei q ≤ 0,10, ohne Stabilitätstest. Pp. steht für Prozentpunkte.</p>'+
    (db.model?'<h3>Themenmodell</h3><p>'+esc(db.model)+'</p>':'')+
    '<h3>Grenzen der Interpretation</h3><p>Fehlende Texte, nachträgliche Ergänzungen und veränderte Fallzahlen beeinflussen die Zeitreihen. Die Ausschnitte dienen der Orientierung. Prüfe die Argumentation im vollständigen Urteil auf LawDB. Der Monatsbericht ist eine Momentaufnahme. Der Zeitpunkt eines Signals gibt den Zeitraum der Veränderung an.</p>';
}
function render() {
  state=Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  if(!Object.hasOwn(pages,state.page)) state.page='bericht';
  const [title,heading,description]=pages[state.page];
  document.title=title+' · LawDB Discovery';
  $('nav').innerHTML=Object.entries(pages).map(([k,[label]])=>'<a href="'+esc(path({page:k,topic:'',key:'',q:'',subject:''}))+'" '+(k===state.page?'aria-current="page"':'')+'>'+label+'</a>').join('');
  if(!db) return;
  $('intro').innerHTML='<span class="tag">Datenstand '+esc(db.asof)+'</span><h1>'+heading+'</h1><p>'+description+'</p>';
  const corpus=state.page==='korpus';
  $('controls').hidden=$('grid').hidden=corpus;
  $('method').hidden=!corpus;
  atlas();
  if(corpus) return method();
  $('court').value=state.court||'';
  $('search').value=state.q||'';
  const pool=db.series.filter(r=>(!state.court||r.court===state.court) && (
    state.page==='themen'?r.type!=='Formulierung':state.page==='sprache'?r.type==='Formulierung':last(r)));
  const subjects=[...new Set(pool.map(r=>r.subject).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de'));
  $('subject').innerHTML='<option value="">Gesamtkorpus</option>'+subjects.map(s=>'<option>'+esc(s)+'</option>').join('');
  $('subject').value=state.subject||'';
  rows=pool.filter(r=>(r.subject||'')===(state.subject||'')&&r.label.toLowerCase().includes((state.q||'').toLowerCase().trim()));
  const changes=['bericht','brueche'].includes(state.page);
  rows.sort((a,b)=>changes?last(b).index-last(a).index||Math.abs(delta(last(b)))-Math.abs(delta(last(a))):b.stats[2]-a.stats[2]);
  selected=rows.find(r=>r.key===state.key)||rows[0];
  $('count').textContent=num(rows.length)+' Zeitreihen · '+(changes?'Nach Zeitpunkt':'Nach Trefferzahl');
  $('list').innerHTML=rows.map((r,i)=>{
    const s=last(r);
    return '<button class="item" data-i="'+i+'" aria-pressed="'+(r===selected)+'"><span class="tag">'+esc(r.court)+' · '+esc(r.type)+'</span><strong>'+esc(r.label)+'</strong><small>'+(s?esc(db.quarters[s.index])+' · '+(s.kind==='break'?'Bruch':'Frühes Signal')+' · <span class="delta">'+diff(s)+'</span>':num(r.stats[2])+' Urteile')+'</small></button>';
  }).join('');
  $('list').scrollTop=0;
  const active=$('list').querySelector('[aria-pressed=true]');
  if(active) $('list').scrollTop=active.getBoundingClientRect().top-$('list').getBoundingClientRect().top-60;
  detail();
}
function chart(r) {
  const data=r.quarters, start=data.findIndex(([n])=>n>0);
  if(start<0) return '';
  const w=window.innerWidth<600?350:680, h=216;
  const peak=Math.min(100,Math.max(1,Math.ceil(Math.max(...data.map(([,a,b])=>a?100*b/a:0)))));
  const step=(w-68)/(data.length-start), x=i=>52+step*(i-start+.5);
  const y=v=>h-190*v/peak;
  const svg=['<svg role="img" aria-label="Anteil der Urteile mit Treffer pro Quartal" class="chart" viewBox="0 0 '+w+' 248">'];
  for(let i=0;i<=4;i++){
    const v=peak*i/4;
    svg.push('<path d="M52 '+y(v)+'H'+(w-16)+'" stroke="#d4dad7"/><text x="46" text-anchor="end" y="'+(y(v)+4)+'">'+decimal(v)+' %</text>');
  }
  let line='',connected=false;
  const interval=Math.max(1,Math.ceil((data.length-start)/(w<400?4:8)/4));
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
  data.forEach(([,a,b],i)=>{
    if(i>=start)svg.push('<rect x="'+(x(i)-step/2)+'" y="20" width="'+step+'" height="200" fill="transparent"><title>'+esc(db.quarters[i])+' · '+b+' / '+a+' · '+pct(b,a)+'</title></rect>');
  });
  return svg.join('')+'</svg><small class="legend">Anteil je Quartal · Gestrichelt: Signal · Beige: unter 80 % Abdeckung</small>';
}
function example(e) {
  const label=esc(e.case_number||e.ecli||e.date);
  const ref=/^https:\/\/(?:www\.)?lawdb\.eu\//i.test(e.url)?'<a href="'+esc(e.url)+'" target="_blank" rel="noopener">'+label+' ↗</a>':label;
  return '<blockquote>'+ref+' <small>'+esc(e.date)+' · '+esc(e.ecli)+'</small><p>'+esc(e.snippet)+'</p></blockquote>';
}
const headers=['Quartal','Gesamt','Bezugsgröße','Treffer','Anteil'];
function detail() {
  const r=selected;
  if(!r) {
    $('detail').innerHTML='<h2>Keine passenden Reihen</h2><p>Ändere die Filter oder wähle einen anderen Bereich. Bei kleinen Fallzahlen können statistische Hinweise fehlen.</p>';
    return;
  }
  const [n,a,b]=r.stats;
  const metadata=r.type==='Rechtsgebiet';
  $('detail').innerHTML='<div class="topline"><span class="tag">'+esc([r.court,r.type,r.subject].filter(Boolean).join(' · '))+'</span><button id="csv">CSV ↓</button></div><h2>'+esc(r.label)+'</h2>'+
    (r.type==='Textformat'?'<p>Diese Gruppe enthält typische Kopfzeilen oder zusammengezogene Wörter älterer Dokumente. Änderungen der Textaufbereitung können hier einen Bruch auslösen.</p>':'')+
    '<dl><div><dt>Treffer</dt><dd>'+num(b)+'</dd></div><div><dt>'+(metadata?'Urteile mit Rechtsgebiet':'Auswertbare Texte')+'</dt><dd>'+num(a)+'</dd></div><div><dt>Anteil</dt><dd>'+pct(b,a)+'</dd></div></dl>'+
    '<div id="chart">'+chart(r)+'</div>'+
    signals(r).map(s=>{
      const [h1,n1]=s.before,[h2,n2]=s.after;
      return '<div class="signal"><b>'+(s.kind==='break'?'Strukturbruch':'Frühes Signal')+' · '+esc(db.quarters[s.index])+' · '+diff(s)+'</b><p>'+esc(db.quarters[s.start])+' – '+esc(db.quarters[s.index-1])+' im Vergleich zu '+esc(db.quarters[s.index])+' – '+esc(db.quarters[s.end-1])+'</p><p>'+pct(h1,n1)+' ('+h1+'/'+n1+') → '+pct(h2,n2)+' ('+h2+'/'+n2+')</p><small>q '+(s.q<.001?'&lt; 0,001':s.q.toFixed(3).replace('.',','))+(s.kind==='break'?' · Stabilität '+pct(s.stability,1):'')+'</small>'+
        (s.examples?.length?'<details><summary>Belege zum Signal</summary>'+s.examples.map(example).join('')+'</details>':'')+'</div>';
    }).join('')+
    '<details><summary>Quartalswerte anzeigen</summary>'+table(headers,r.quarters.map(([n,a,h],i)=>[db.quarters[i],num(n),num(a),num(h),pct(h,a)]).reverse())+'</details>'+
    (r.examples?.length?'<h3>Aus den Urteilen</h3>'+r.examples.map(example).join(''):'');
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
$('subject').onchange=e=>change({subject:e.target.value,key:''});
$('search').oninput=e=>change({q:e.target.value,key:''});
$('clear').onclick=()=>change({topic:'',court:'',subject:'',q:'',key:''});
$('month').onchange=e=>{location.hash=path({month:e.target.value,key:'',subject:''})};
window.addEventListener('resize',()=>{if(selected&&$('chart')) $('chart').innerHTML=chart(selected)});
async function get(file){
  if(file!=='archive' && typeof DecompressionStream!=='undefined'){
    try{
      const gz=await fetch('data/'+file+'.json.gz',{cache:'no-cache'});
      if(gz.ok) {
        const blob=await gz.blob();
        const stream=new Uint8Array(await blob.slice(0,2).arrayBuffer())[0]===31 ?
          blob.stream().pipeThrough(new DecompressionStream('gzip')) : blob.stream();
        return await new Response(stream).json();
      }
    }catch{ /* Load the plain JSON if compression is unavailable. */ }
  }
  const response=await fetch('data/'+file+'.json',{cache:'no-cache'});
  if(!response.ok) throw new Error(response.status);
  return response.json();
}
const validMonth=s=>/^\d{4}-(0[1-9]|1[0-2])$/.test(s);
async function load(){
  const id=++revision;
  const month=new URLSearchParams(location.hash.slice(1)).get('month');
  const file=validMonth(month)?month:'latest';
  if(db?.file===file) return render();
  db=null;selected=null;
  $('content').hidden=true;
  $('status').hidden=false;
  $('status').textContent='Daten werden geladen …';
  render();
  try {
    const data=await get(file);
    if(id!==revision)return;
    data.file=file;
    const isFormat=t=>/\b(juridique|avis|rechtssachec|nungnr|derkanzlera|sindnichterstattungsfähig)\b/i.test(t);
    data.series.forEach(r=>{
      r.stats=sum(r.quarters);
      r.signals??=[];
      if(r.type==='Thema' && isFormat(r.label))r.type='Textformat';
    });
    for(const point of data.map||[]) if(isFormat(point[6]))point[6]='Textformat · '+point[6];
    db=data;
    $('month').value=file;
    $('content').hidden=false;
    render();
    $('status').hidden=true;
  }catch(error){
    if(id!==revision)return;
    db=null;
    $('content').hidden=true;
    $('status').innerHTML='Für diese Ausgabe sind derzeit keine Daten abrufbar. <a href="./">Aktuelle Ausgabe laden</a>';
    console.error(error);
  }
}
get('archive').then(months=>{
  months.filter(validMonth).sort().reverse().forEach(m=>$('month').add(new Option(m,m)));
  $('month').value=db?.file||'latest';
}).catch(()=>{$('month').disabled=true});
window.addEventListener('hashchange',load);
load();

function atlas(){
  const visible=state.page==='themen' && db.map?.length;
  $('atlas').hidden=!visible;
  if(!visible) return;
  const query=(state.q||'').trim().toLowerCase();
  const matches=db.map.filter(([,,court,,,,label,subjects])=>
    (!state.court||state.court===court) && (!state.subject||subjects.includes(state.subject)) &&
    (!query||[label,...subjects].some(t=>t.toLowerCase().includes(query))));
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
