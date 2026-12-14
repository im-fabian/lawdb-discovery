'use strict';

// Annual counts come from the complete corpus, independent of signal thresholds.
function renderYears(db,state,change){
  const host=document.getElementById('jahre');
  if(!db.annual){
    host.textContent='Die Jahreszahlen werden mit dem nächsten Datenlauf bereitgestellt.';
    return;
  }
  const annual=db.annual, courts=['EuGH','EuG'];
  const kinds=['Gesamt','Rechtsgebiet','Thema'];
  const kind=kinds.includes(state.ykind)?state.ykind:'Gesamt';
  const court=courts.includes(state.ycourt)?state.ycourt:'';
  const groups=court?[court]:courts;
  const end=Number(db.asof.slice(0,4));
  const years=Array.from({length:end-db.start+1},(_,i)=>i+db.start);
  const year=(value,fallback)=>years.includes(+value)?+value:fallback;
  const from=year(state.yfrom,db.start),to=Math.max(from,year(state.yto,end));
  const names=kind==='Gesamt'?[]:[...new Set(groups.flatMap(c=>Object.keys(annual[c][kind])))].sort((a,b)=>a.localeCompare(b,'de'));
  const name=names.includes(state.ylabel)?state.ylabel:names[0];
  const options=(values,value)=>values.map(v=>'<option'+(v===value?' selected':'')+'>'+esc(v)+'</option>').join('');
  const controls='<div class="yearFilters"><label>Gericht<select id="ycourt"><option value="">Beide Gerichte</option>'+options(courts,court)+'</select></label>'+
    '<label>Auswertung<select id="ykind">'+options(kinds,kind)+'</select></label>'+
    (names.length?'<label>'+kind+'<select id="ylabel">'+options(names,name)+'</select></label>':'')+
    '<label>Von<select id="yfrom">'+options(years,from)+'</select></label><label>Bis<select id="yto">'+options(years,to)+'</select></label></div>';
  const rows=years.filter(y=>y>=from&&y<=to).map(y=>{
    const counts=groups.map(c=>(kind==='Gesamt'?annual[c].Gesamt:annual[c][kind][name])?.[y-db.start]||0);
    return [y,...counts,counts.reduce((s,n)=>s+n,0)];
  });
  const partial=to===end&&!db.asof.endsWith('-12-31');
  const total=rows.reduce((n,r)=>n+r.at(-1),0);
  const title=name||'Alle Urteile';
  const headers=['Jahr',...groups,...(court?[]:['Gesamt'])];
  const values=rows.map(r=>court?r.slice(0,2):r);
  host.innerHTML=controls+'<div class="topline"><h2>'+esc(title)+'</h2><button id="yearCsv">CSV ↓</button></div>'+
    '<div class="row"><p><strong>'+num(total)+'</strong> Urteile · '+from+' – '+to+'</p><span class="mapKey">'+groups.map(c=>'<b style="color:var(--'+(c==='EuGH'?'teal':'rust')+')">● '+c+'</b>').join(' &nbsp; ')+'</span></div>'+
    '<div id="yearGraph" class="scroll"></div><p id="yearValue" aria-live="polite"></p>'+
    '<p class="note">'+(partial?'* '+end+' ist bis zum '+db.asof.split('-').reverse().join('.')+' erfasst. ':'')+
    (kind==='Gesamt'?'Jedes Urteil zählt einmal, auch ohne deutschen Text.':kind==='Thema'?'Themen beruhen auf auswertbaren deutschen Texten. Ein Urteil kann mehreren Themen zugeordnet sein.':'Ein Urteil zählt einmal je CURIA-Rechtsgebiet, auch ohne deutschen Text. Mehrfachzuordnungen sind möglich.')+'</p>'+
    '<details><summary>Jahreszahlen als Tabelle</summary>'+table(headers,values.slice().reverse())+'</details>';
  const get=id=>host.querySelector('#'+id);
  for(const key of ['ykind','ylabel','ycourt','yfrom','yto']){
    const select=get(key);
    if(select)select.onchange=()=>{
      const next={[key]:select.value};
      if(key==='ykind')next.ylabel='';
      if(key==='yfrom'&&+select.value>to)next.yto=select.value;
      if(key==='yto'&&+select.value<from)next.yfrom=select.value;
      change(next);
    };
  }
  const graph=get('yearGraph'),w=Math.max(graph.clientWidth,rows.length*10+66,320);
  const peak=Math.max(1,...rows.map(r=>r.at(-1)));
  const tick=Math.ceil(peak/4),step=(w-62)/rows.length,bar=Math.min(step*.8,80);
  const svg=['<svg role="group" aria-label="Urteile nach Entscheidungsjahr" width="'+w+'" height="320" style="max-width:none">'];
  for(let j=0;j<=4;j++){
    const y=278-63*j;
    svg.push('<path d="M48 '+y+'H'+(w-12)+'" stroke="#d4dad7"/><text x="42" y="'+(y+4)+'" text-anchor="end">'+num(tick*j)+'</text>');
  }
  const info=i=>headers.map((key,j)=>key+' '+(j?num(values[i][j]):values[i][j])).join(' · ');
  rows.forEach((r,i)=>{
    const x=48+step*(i+.5);
    let y=278;
    svg.push('<g tabindex="0" data-year="'+i+'" aria-label="'+esc(info(i))+'">');
    groups.forEach((c,j)=>{
      const h=63*r[j+1]/tick;
      y-=h;
      svg.push('<rect x="'+(x-bar/2)+'" y="'+y+'" width="'+bar+'" height="'+h+'" fill="'+(c==='EuGH'?'#006b60':'#a74320')+'"/>');
    });
    if(i===rows.length-1 || (i%Math.ceil(56/step)===0 && (rows.length-1-i)*step>48))
      svg.push('<text x="'+x+'" y="301" text-anchor="middle">'+r[0]+(partial&&r[0]===end?'*':'')+'</text>');
    svg.push('<rect x="'+(x-step/2)+'" y="10" width="'+step+'" height="270" fill="transparent"><title>'+esc(info(i))+'</title></rect></g>');
  });
  graph.innerHTML=svg.join('')+'</svg>';
  const show=i=>{get('yearValue').textContent=info(i)};
  show(rows.length-1);
  for(const g of graph.querySelectorAll('g[data-year]')){
    g.onpointerenter=g.onfocus=g.onclick=()=>show(Number(g.dataset.year));
  }
  get('yearCsv').onclick=()=>{
    const url=URL.createObjectURL(new Blob(['\uFEFF'+[headers,...values].map(row=>row.join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');
    a.href=url;a.download='lawdb-'+title.replace(/[^\p{L}\d]+/gu,'-').slice(0,65)+'-'+from+'-'+to+'.csv';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
}
