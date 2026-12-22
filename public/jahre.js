'use strict';

// Bookmarked series keep their colour and identity across changes to the catalogue.
function yearKey(kind,name){
  let hash=2166136261;
  for(const c of kind+':'+name) hash=Math.imul(hash^c.codePointAt(0),16777619);
  return (hash>>>0).toString(36);
}
let yearObserver;

function renderYears(db,state,change){
  yearObserver?.disconnect();
  const host=document.getElementById('jahre'), get=id=>host.querySelector('#'+id);
  const annual=db.annual,courts=['EuGH','EuG'];
  const kinds=['Gesamt','Rechtsgebiet','Thema'];
  const kind=kinds.includes(state.ykind)?state.ykind:'Gesamt';
  const court=courts.includes(state.ycourt)?state.ycourt:'';
  const groups=court?[court]:courts;
  const end=Number(db.asof.slice(0,4));
  const years=Array.from({length:end-db.start+1},(_,i)=>i+db.start);
  const year=(value,fallback)=>years.includes(+value)?+value:fallback;
  const from=year(state.yfrom,db.start),to=Math.max(from,year(state.yto,end));
  const shown=years.filter(y=>y>=from&&y<=to);
  const partial=to===end&&!db.asof.endsWith('-12-31');
  const namesFor=k=>[...new Set(courts.flatMap(c=>Object.keys(annual[c][k])))].sort((a,b)=>a.localeCompare(b,'de'));
  const names=kind==='Gesamt'?[]:namesFor(kind);
  const name=names.includes(state.ylabel)?state.ylabel:names[0];
  const comparing=!!state.ylines, share=state.yscale==='share';
  const catalogue=kinds.slice(1).flatMap(k=>namesFor(k).map(n=>({k,n,id:yearKey(k,n)})));
  const lines=new Map(catalogue.map(item=>[item.id,item]));
  const initial=['Schutz personenbezogener Daten','Verbraucherschutz','Umwelt'].map(n=>yearKey('Rechtsgebiet',n));
  if(name) initial.unshift(yearKey(kind,name));
  const ids=[...new Set((state.ylines==='auto'?initial:(state.ylines||'').split(',')).filter(id=>lines.has(id)))];
  const options=(values,value)=>values.map(v=>'<option'+(v===value?' selected':'')+'>'+esc(v)+'</option>').join('');
  const toggle=(key,caption,on)=>'<button id="'+key+'" aria-pressed="'+on+'">'+caption+'</button>';
  const controls='<div class="yearSwitch">'+toggle('yBars','Jahreszahlen',!comparing)+toggle('yCompare','Linien vergleichen',comparing)+'</div>'+
    '<div class="yearFilters"><label>Gericht<select id="ycourt"><option value="">Beide Gerichte</option>'+options(courts,court)+'</select></label>'+
    (comparing?'<label>Messwert<select id="yscale"><option value="count">Anzahl</option><option value="share"'+(share?' selected':'')+'>Anteil in %</option></select></label>':
    '<label>Auswertung<select id="ykind">'+options(kinds,kind)+'</select></label>'+
    (names.length?'<label>'+kind+'<select id="ylabel">'+options(names,name)+'</select></label>':''))+
    '<label>Von<select id="yfrom">'+options(years,from)+'</select></label><label>Bis<select id="yto">'+options(years,to)+'</select></label></div>';
  const picker='<div class="yearPicker"><details><summary>Linien auswählen <span id="lineCount"></span></summary>'+
    '<div class="lineTools"><label>Rechtsgebiete und Themen suchen<input type="search" id="lineSearch" placeholder="z. B. Datenschutz"></label>'+
    '<button id="lineClear">Auswahl leeren</button></div><div id="lineList"></div></details></div>';
  host.innerHTML=controls+(comparing?picker:'')+'<div id="yearResult"></div>';
  get('yCompare').onclick=()=>{if(!comparing)change({ylines:'auto'})};
  get('yBars').onclick=()=>change({ylines:'',yscale:''});
  for(const key of ['ykind','ylabel','ycourt','yfrom','yto','yscale']){
    const select=get(key);
    if(select)select.onchange=()=>{
      const next={[key]:select.value};
      if(key==='ykind')next.ylabel='';
      if(key==='yfrom'&&+select.value>to)next.yto=select.value;
      if(key==='yto'&&+select.value<from)next.yfrom=select.value;
      change(next);
    };
  }
  function updateSelection(){
    state.ylines=ids.join(',')||'none';
    history.replaceState(null,'',path({}));
    for(const item of get('lineList').querySelectorAll('input'))item.checked=ids.includes(item.value);
    draw();
  }
  if(comparing){
    const list=get('lineList');
    list.innerHTML=catalogue.map(({id,k,n})=>'<label><input type="checkbox" value="'+id+'"'+(ids.includes(id)?' checked':'')+'><span>'+esc(n)+'<small>'+k+'</small></span></label>').join('');
    list.onchange=e=>{
      const id=e.target.value;
      if(e.target.checked)ids.push(id);else ids.splice(ids.indexOf(id),1);
      updateSelection();
    };
    get('lineSearch').oninput=e=>{
      const query=searchText(e.target.value);
      for(const label of list.children){
        const text=searchText(label.textContent);
        label.hidden=!text.includes(query)&&!(query==='datenschutz'&&text.includes('schutz personenbezogener daten'));
      }
    };
    get('lineClear').onclick=()=>{ids.length=0;updateSelection()};
  }
  const count=(c,k,n,y)=>(k==='Gesamt'?annual[c].Gesamt:annual[c][k][n])?.[y-db.start]||0;
  const add=fn=>groups.reduce((a,c)=>a+fn(c),0);
  const shade=i=>['#006b60','#b44b20','#5751ad','#aa3269','#386db0','#897000','#477525','#295156'][i]||'hsl('+Math.round(i*137.508%360)+' 63% 37%)';
  let index=shown.length-1;
  function draw(){
    yearObserver?.disconnect();
    if(comparing)get('lineCount').textContent='('+ids.length+')';
    const result=get('yearResult');
    if(comparing&&!ids.length){
      result.innerHTML='<p class="note">Wähle mindestens ein Rechtsgebiet oder Thema für den Vergleich.</p>';
      return;
    }
    const series=comparing?ids.map((id,i)=>{
      const {n,k}=lines.get(id);
      const counts=shown.map(y=>add(c=>count(c,k,n,y)));
      const values=counts.map((v,j)=>{
        if(!share)return v;
        const y=shown[j];
        const denom=add(c=>k==='Thema'?sum(db.coverage[c].slice((y-db.start)*4,(y-db.start)*4+4))[1]:count(c,'Gesamt',null,y));
        return denom?v*100/denom:null;
      });
      return {n,k,id,counts,values,color:shade(i)};
    }):groups.map(c=>({n:c,values:shown.map(y=>count(c,kind,name,y)),color:shade(courts.indexOf(c))}));
    const totals=shown.map((_,i)=>series.reduce((a,s)=>a+(s.values[i]||0),0));
    const percent=comparing&&share;
    const fmt=v=>v==null?'–':percent?decimal(v)+' %':num(v);
    const title=comparing?'Themen im Zeitverlauf':name||'Alle Urteile';
    const headers=['Jahr',...series.map(s=>s.n),...(!comparing&&!court?['Gesamt']:[])];
    const values=shown.map((y,i)=>[y,...series.map(s=>s.values[i]),...(!comparing&&!court?[totals[i]]:[])]);
    result.innerHTML='<div class="topline"><h2>'+esc(title)+'</h2><div class="export-actions"><button id="yearSvg" type="button" title="Vektorgrafik, 180 mm breit">SVG ↓</button><button id="yearPng" type="button" title="Rastergrafik, 180 mm breit, 300 dpi">PNG ↓</button><button id="yearCsv" type="button">CSV ↓</button></div></div>'+
      '<p id="yearExportStatus" class="note" role="status" hidden></p>'+
      '<div class="row"><strong>'+(comparing?(percent?'Anteil':'Anzahl der Urteile'):num(totals.reduce((a,b)=>a+b,0))+' Urteile')+' · '+from+' – '+to+'</strong><small>Tippen oder mit dem Finger entlangfahren</small></div>'+
      '<div id="yearGraph"></div><div class="yearStep"><button id="prevYear" aria-label="Vorheriges Jahr">←</button><strong id="currentYear"></strong><button id="nextYear" aria-label="Nächstes Jahr">→</button></div>'+
      '<div id="yearValue" aria-live="polite"></div>'+
      '<p class="note">'+(partial?'* '+end+' ist bis zum '+db.asof.split('-').reverse().join('.')+' erfasst. ':'')+
      (comparing?(percent?'Rechtsgebiete beziehen sich auf alle Urteile, automatische Themen auf die auswertbaren Texte. Fehlende Bezugsgrößen bleiben leer. ':'')+'Mehrfachzuordnungen sind möglich. Mit × entfernst du eine Linie.':
      kind==='Gesamt'?'Jedes Urteil zählt einmal, auch ohne deutschen Text.':kind==='Thema'?'Themen beruhen auf auswertbaren deutschen Texten. Ein Urteil kann mehreren Themen zugeordnet sein.':'Ein Urteil zählt einmal je CURIA-Rechtsgebiet, auch ohne deutschen Text. Mehrfachzuordnungen sind möglich.')+'</p>'+
      '<details><summary>Jahreszahlen als Tabelle</summary>'+table(headers,values.map(row=>[row[0],...row.slice(1).map(fmt)]).reverse())+'</details>';
    const graph=get('yearGraph'),valueBox=get('yearValue');
    const graphHeight=278;
    let x;
    valueBox.innerHTML=series.map((s,i)=>'<div class="yrItem"><i style="background:'+s.color+'"></i><span>'+esc(s.n)+(comparing?'<small>'+s.k+'</small>':'')+'</span><b></b>'+(comparing?'<button data-remove="'+i+'" aria-label="Entfernen: '+esc(s.n)+'">×</button>':'')+'</div>').join('');
    valueBox.onclick=e=>{
      const btn=e.target.closest('[data-remove]');
      if(btn){ids.splice(+btn.dataset.remove,1);updateSelection()}
    };
    function show(i){
      index=Math.min(shown.length-1,Math.max(0,i));
      get('currentYear').textContent=shown[index]+(partial&&index===shown.length-1?'*':'')+(!comparing&&!court?' · Gesamt '+num(totals[index]):'');
      get('prevYear').disabled=index===0;
      get('nextYear').disabled=index===shown.length-1;
      for(let j=0;j<series.length;j++){
        const s=series[j];
        valueBox.children[j].querySelector('b').textContent=fmt(s.values[index])+(percent&&s.values[index]!=null?' · '+num(s.counts[index])+(s.counts[index]===1?' Urteil':' Urteile'):'');
      }
      get('yearMarker').innerHTML='<path stroke="#162d36" stroke-dasharray="3 3" d="M'+x(index)+' 14V'+graphHeight+'"/>'+
        (comparing?series.map(s=>s.values[index]==null?'':'<circle cx="'+x(index)+'" cy="'+y(s.values[index])+'" r="4.5" fill="'+s.color+'" stroke="white" stroke-width="1.5"/>').join(''):'');
    }
    const peak=Math.max(1,...(comparing?series.map(s=>Math.max(...s.values)):totals));
    const tick=percent?Math.ceil(peak*2.5)/10:Math.ceil(peak/4);
    const y=v=>graphHeight-252*v/(tick*4);
    const left=percent?60:44;
    function plot(){
      const w=graph.clientWidth;
      if(!w)return;
      const step=(w-left-24)/shown.length,bar=Math.min(step*.8,80);
      x=i=>left+step*(i+.5);
      const svg=['<svg width="100%" height="314" aria-label="Urteile nach Entscheidungsjahr" role="img">'];
      for(let j=0;j<=4;j++){
        const t=y(tick*j);
        svg.push('<path d="M'+left+' '+t+'H'+(w-16)+'" stroke="#d4dad7"/><text x="'+(left-6)+'" y="'+(t+4)+'" text-anchor="end">'+fmt(tick*j)+'</text>');
      }
      shown.forEach((year,i)=>{
        if(!comparing){
          let top=graphHeight;
          for(const s of series){
            const h=graphHeight-y(s.values[i]);top-=h;
            svg.push('<rect x="'+(x(i)-bar/2)+'" y="'+top+'" width="'+bar+'" height="'+h+'" fill="'+s.color+'"/>');
          }
        }
        if(i===shown.length-1 || (i%Math.ceil(56/step)===0&&(shown.length-1-i)*step>48))
          svg.push('<text x="'+x(i)+'" y="301" text-anchor="middle">'+year+(partial&&year===end?'*':'')+'</text>');
      });
      if(comparing)series.forEach((s,j)=>{
        let line='';
        s.values.forEach((v,i)=>{
          if(v==null)return;
          line+=(i===0||s.values[i-1]==null?'M':'L')+x(i)+' '+y(v);
          if(shown.length<25||((i===0||s.values[i-1]==null)&&s.values[i+1]==null))
            svg.push('<circle cx="'+x(i)+'" cy="'+y(v)+'" r="2.8" fill="'+s.color+'"/>');
        });
        svg.push('<path d="'+line+'" fill="none" stroke="'+s.color+'" stroke-width="2.3" stroke-linejoin="round" '+(j>=8?'stroke-dasharray="6 3"':'')+'/>');
      });
      graph.innerHTML=svg.join('')+'<g id="yearMarker"></g></svg>';
      const point=e=>show(Math.floor((e.clientX-graph.getBoundingClientRect().left-left)/step));
      graph.onpointerdown=e=>{
        if(e.pointerType==='touch')graph.setPointerCapture(e.pointerId);
        point(e);
      };
      graph.onpointermove=point;
      show(index);
    }
    graph.tabIndex=0;
    graph.onkeydown=e=>{
      if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();show(index+(e.key==='ArrowLeft'?-1:1))}
    };
    get('prevYear').onclick=()=>show(index-1);
    get('nextYear').onclick=()=>show(index+1);
    plot();
    yearObserver=new ResizeObserver(plot);yearObserver.observe(graph);
    const exportSpec=()=>{
      const footnotes=[];
      if(partial)footnotes.push('* '+end+' ist bis zum '+db.asof.split('-').reverse().join('.')+' erfasst.');
      if(comparing){
        if(percent)footnotes.push('Rechtsgebiete beziehen sich auf alle Urteile, automatische Themen auf die auswertbaren Texte. Fehlende Bezugsgrößen bleiben leer.');
        footnotes.push('Mehrfachzuordnungen sind möglich.');
      }else{
        footnotes.push(kind==='Gesamt'?'Jedes Urteil zählt einmal, auch ohne deutschen Text.':kind==='Thema'?'Themen beruhen auf auswertbaren deutschen Texten. Ein Urteil kann mehreren Themen zugeordnet sein.':'Ein Urteil zählt einmal je CURIA-Rechtsgebiet, auch ohne deutschen Text. Mehrfachzuordnungen sind möglich.');
      }
      footnotes.push('Quelle: LawDB Discovery · Datenstand '+db.asof+' · '+from+' – '+to);
      return {
        title,
        subtitle:[court||'Beide Gerichte',comparing?(percent?'Anteil in %':'Anzahl der Urteile'):num(totals.reduce((a,b)=>a+b,0))+' Urteile',from+' – '+to].join(' · '),
        description:title+'. '+(court||'Beide Gerichte')+'. Datenstand '+db.asof+'.',
        mode:comparing?'lines':'bars',
        years:shown,
        series,
        percent,
        partial,
        endYear:end,
        filename:'lawdb-'+(comparing?'themen-':'jahre-')+(percent?'anteile-':'anzahl-')+from+'-'+to,
        footnotes
      };
    };
    for(const [id,fmtName] of [['yearSvg','svg'],['yearPng','png']]){
      const btn=get(id);
      btn.onclick=async()=>{
        const status=get('yearExportStatus');
        btn.disabled=true;status.hidden=false;status.textContent='Grafik wird vorbereitet …';
        try{await LawDBChartExport.downloadYear(exportSpec(),fmtName);status.textContent='Download vorbereitet · 180 mm'+(fmtName==='png'?' · 300 dpi':' · Vektorgrafik');}
        catch(err){status.textContent='Export fehlgeschlagen: '+err.message;}
        finally{btn.disabled=false;}
      };
    }
    get('yearCsv').onclick=()=>{
      const quoted=v=>'"'+String(v??'').replaceAll('"','""')+'"';
      const csv=[headers,...values.map(row=>row.map(v=>typeof v==='number'?String(+v.toFixed(4)).replace('.',','):v))].map(r=>r.map(quoted).join(';')).join('\r\n');
      const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));
      const a=document.createElement('a');
      a.href=url;a.download='lawdb-'+(percent?'anteile-':'anzahl-')+from+'-'+to+'.csv';a.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
  }
  draw();
}
