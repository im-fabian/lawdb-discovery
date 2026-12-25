'use strict';

const renderPassages=(()=>{
  const names={reasons:'Entscheidungsgründe',jurisdiction:'Zuständigkeit',admissibility:'Zulässigkeit',
    facts:'Sachverhalt',law:'Rechtlicher Rahmen',submissions:'Vorbringen',costs:'Kosten',
    operative:'Tenor',unknown:'Unklar'};
  const fold=s=>searchText(s).normalize('NFC').replaceAll('ä','ae').replaceAll('ö','oe').replaceAll('ü','ue');
  const title=d=>[d.court,d.case_number||d.ecli,d.date].filter(Boolean).join(' · ');
  const rn=([,,,,a,b])=>a==null?'Ohne erkannte Randnummer':'Rn. '+a+(b!=null&&a!==b?'–'+b:'');
  const count=(n,one,many)=>num(n)+' '+(n===1?one:many);
  const courts=n=>count(n,'Urteil','Urteile');
  const places=n=>count(n,'Fundstelle','Fundstellen');
  const kind=k=>names[k]||k;
  const option=(value,label)=>'<option value="'+esc(value)+'">'+esc(label)+'</option>';
  const select=(id,label,options='')=>'<label>'+label+'<select id="'+id+'">'+options+'</select></label>';
  const indexed=(items,caption,format=x=>x)=>option('',caption)+items.map((x,i)=>option(i,format(x))).join('');
  const options=(items,caption)=>option('',caption)+items.map(x=>option(x,x)).join('');
  const packs=new Map();
  let active=0;
  async function json(file){
    const response=await fetch(file,{cache:'no-cache'});
    if(!response.ok)throw new Error(response.status);
    return response.json();
  }
  async function packet(version,id){
    const file='data/passages-'+version+'/'+Math.floor(id/100)+'.json';
    if(!packs.has(file)){
      if(packs.size>=3) packs.delete(packs.keys().next().value);
      const request=json(file).catch(error=>{
        if(packs.get(file)===request)packs.delete(file);
        throw error;
      });
      packs.set(file,request);
    }
    return packs.get(file);
  }
  function mount(data,params,generation){
    const {version,topics,subtopics,issues,kinds,documents}=data;
    const host=$('passagen');
    const outdated=params.pVersion&&params.pVersion!==version;
    const stale=outdated?'<p class="signal">Die Auswertung wurde aktualisiert. Wähle Themen und Fundstellen erneut, da ihre Zuordnung sich geändert haben kann.</p>':'';
    const topic=t=>topics[t]||(t<0?'Ohne Zuordnung':'Thema '+t);
    const sub=s=>subtopics[s]||s;
    const questions=mask=>issues.filter((q,i)=>mask & (1<<i));
    const sizes=new Map(),subSizes=new Map(),subjects=new Set(),related=new Map();
    const metadata=new Map();
    // One count per judgment and topic, regardless of the number of matching blocks.
    function increment(map,keys){
      for(const k of keys)map.set(k,(map.get(k)||0)+1);
    }
    documents.sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id);
    for(const d of documents){
      const ts=new Set(),ss=new Set();
      metadata.set(d,fold([d.case_number,d.ecli,d.date,d.court,...d.subjects].join(' ')));
      for(const v of d.subjects)subjects.add(v);
      for(const [t,s] of d.blocks){
        ts.add(t);
        if(s!=null){ss.add(s);related.set(s,t)}
      }
      increment(sizes,ts);
      increment(subSizes,ss);
    }
    const allSubjects=[...subjects].sort((a,b)=>a.localeCompare(b,'de'));
    host.innerHTML='<div id="pStamp" class="'+(data.sample?'pSample':'tag')+'">'+
      (data.sample?'<strong>Stichprobe · '+courts(documents.length)+'</strong> · Die Zahlen beschreiben nur diese Auswahl. ':'')+
      'Datenstand '+esc(data.asof)+'</div>'+stale+
      '<details class="note"><summary>Wie werden die Textstellen ausgewertet?</summary>'+
      '<p>Deutsche Urteilspassagen werden anhand von Überschriften und Randnummern gegliedert. Die erkannten Randnummern können fehlerhaft sein. Kosten und Tenor bleiben bei erfolgreicher Erkennung außen vor.</p>'+
      '<p>BERTopic lernt die Oberthemen anhand von bis zu 16.000 unterschiedlichen Textstellen mit E5-Vektoren. Für weitere Stellen müssen mindestens drei von fünf ähnlichen Beispielen dasselbe Thema haben und die Ähnlichkeit muss ausreichen. Unsichere Stellen bleiben ohne Thema.</p>'+
      '<p>Innerhalb größerer Themen gruppieren wir ähnliche Wortverwendungen aus mindestens drei Urteilen. Regeln markieren prozessuale Begriffe auch in Zitaten und im Parteivortrag. Die Themen und ihre Nummern können sich mit jeder Ausgabe ändern.</p></details>'+
      '<div id="pFilter">'+select('pCourt','Gericht',options(['EuGH','EuG'],'Beide Gerichte'))+
      select('pSubject','Rechtsgebiet',options(allSubjects,'Alle Rechtsgebiete'))+
      select('pBreadth','Themenbreite',option('','Alle Themenbreiten')+option(3,'Ab 3 Urteilen')+option(2,'Genau 2 Urteile')+option(1,'Einzelfall'))+
      select('pTopic','Thema')+select('pSub','Unterthema')+select('pKind','Teilbereich',indexed(kinds,'Alle Teilbereiche',kind))+
      select('pIssue','Prozessuale Frage',indexed(issues,'Alle Fundstellen')+option('any','Mit prozessualer Frage'))+
      '<label class="pWide">Suche in Metadaten und Bezeichnungen · Keine Volltextsuche<input type="search" id="pQuery" maxlength="120" placeholder="Aktenzeichen, ECLI, Rechtsgebiet, Thema oder Frage"></label></div>'+
      '<div id="pFilterActions"><span id="pTotals" role="status"></span><button id="pRandom">Zufällige Fundstelle</button><button id="pClear">Filter löschen</button></div>'+
      '<div id="pTrend"></div><div id="pColumns"><section><div id="pResultTitle" class="tag">Fundstellen</div>'+
      select('pDoc','Urteil')+'<div id="pResults"></div></section>'+
      '<article id="pDetail"><div id="pPager" class="row"><button id="pPrev" aria-label="Vorige Fundstelle">←</button><span id="pPosition" role="status"></span><button id="pNext" aria-label="Nächste Fundstelle">→</button></div><div id="pText"></div></article></div>';
    const fields=['pCourt','pSubject','pBreadth','pTopic','pSub','pKind','pIssue','pQuery'];
    const restore=id=>{
      if(params[id]&&(!outdated||['pCourt','pSubject','pQuery','pBreadth'].includes(id))){
        $(id).value=params[id];
        if($(id).selectedIndex===-1)$(id).value='';
      }
    };
    function wide(t){
      const n=$('pBreadth').value;
      return !n||(t>=0&&Math.min(3,sizes.get(t))===Number(n));
    }
    const choices=(sizes,allow,name)=>[...sizes].filter(([key])=>allow(key)).sort((a,b)=>b[1]-a[1])
        .map(([key,n])=>option(key,name(key)+' · '+courts(n))).join('');
    function topicList(){
      $('pTopic').innerHTML=option('','Alle Themen')+choices(sizes,wide,topic);
    }
    function subList(){
      const t=$('pTopic').value;
      const allowed=s=>wide(related.get(s))&&(!t||String(related.get(s))===t);
      $('pSub').innerHTML=option('','Alle Unterthemen')+choices(subSizes,allowed,sub);
      $('pSub').disabled=$('pSub').options.length===1;
    }
    for(const id of fields){
      if(id==='pTopic')topicList();
      if(id==='pSub')subList();
      restore(id);
    }
    let hits=[],byDoc=[],index=0,year='',revision=0,timer;
    const activeView=()=>active===generation&&!host.hidden;
    function remember(){
      const options={pVersion:version,pDoc:$('pDoc').value,pYear:year,pHit:hits[index]?.key||''};
      for(const id of fields)options[id]=$(id).value;
      history.replaceState(null,'',path(options));
    }
    function filter(init=false){
      const court=$('pCourt').value,subject=$('pSubject').value,t=$('pTopic').value,s=$('pSub').value;
      const k=$('pKind').value,issue=$('pIssue').value,q=fold($('pQuery').value);
      const matches=(items,label)=>new Set([...items].filter(x=>fold(label(x)).includes(q)));
      const ts=q&&matches(sizes.keys(),topic), ss=q&&matches(subSizes.keys(),sub);
      const ks=q&&matches(kinds.keys(),i=>kind(kinds[i]));
      const issueMask=q&&issues.reduce((mask,name,i)=>fold(name).includes(q)?mask|(1<<i):mask,0);
      const years=new Map();
      byDoc=[];
      let n=0,total=0;
      for(const d of documents){
        if(!d.blocks.length||(court&&d.court!==court)||(subject&&!d.subjects.includes(subject))) continue;
        const y=d.date.slice(0,4);
        if(!years.has(y))years.set(y,{all:0,docs:0,blocks:0});
        const row=years.get(y);
        row.all++;total++;
        const docMatch=!q||metadata.get(d).includes(q);
        const indexes=[];
        for(let i=0;i<d.blocks.length;i++){
          const [a,b,c,m]=d.blocks[i];
          if(!wide(a)||(t&&String(a)!==t)||(s&&b!==s)||(k&&Number(k)!==c))continue;
          if(issue&&(issue==='any'?!m:!(m&(1<<Number(issue))))) continue;
          if(!docMatch&&!ts.has(a)&&!ss.has(b)&&!ks.has(c)&&!(m&issueMask)) continue;
          indexes.push(i);
        }
        if(!indexes.length)continue;
        row.docs++;row.blocks+=indexes.length;
        byDoc.push({d,y,indexes});n+=indexes.length;
      }
      $('pTotals').textContent=places(n)+' in '+courts(byDoc.length)+' · '+pct(byDoc.length,total)+' der untersuchten Urteile';
      year=init&&years.has(params.pYear)?params.pYear:'';
      trend(years);
      docList(init);
    }
    function trend(years){
      const rows=[...years].reverse();
      const label=([y,v])=>y+' · '+courts(v.docs)+' von '+num(v.all)+' · '+pct(v.docs,v.all)+' · '+places(v.blocks);
      const peak=Math.max(0,...rows.map(([,v])=>v.docs/v.all));
      $('pTrend').innerHTML='<div class="row"><h3>Urteile mit Fundstellen nach Jahr</h3><label>Fundstellen aus<select id="pYear">'+options([...years.keys()],'Allen Jahren')+'</select></label></div>'+
        '<p class="note">Anteil der Urteile mit mindestens einer passenden Textstelle an allen hier analysierten Urteilen pro Jahr für das gewählte Gericht und Rechtsgebiet. Die Themenbreite bezieht sich auf den gesamten Stand. Das letzte Jahr kann unvollständig sein.</p>'+
        (rows.length?'<div id="pBars">'+rows.map(([y,v],i)=>'<button data-i="'+i+'" aria-label="'+esc(label([y,v]))+'" aria-pressed="'+(year===y)+'"><span style="height:'+(peak?100*v.docs/v.all/peak:0)+'%"></span></button>').join('')+
          '</div><div class="row note"><span>'+esc(rows[0][0])+'</span><span>Höchstwert '+pct(peak,1)+'</span><span>'+esc(rows.at(-1)[0])+'</span></div>'+
          '<div id="pReadout" role="status"></div><details><summary>Jahreswerte anzeigen</summary>'+
          table(['Jahr','Trefferurteile','Basis','Anteil','Stellen'],[...rows].reverse().map(([y,v])=>[y,v.docs,v.all,pct(v.docs,v.all),v.blocks]))+'</details>':'');
      $('pYear').value=year;
      $('pYear').onchange=()=>{
        year=$('pYear').value;
        trend(years);
        docList();
      };
      if(!rows.length)return;
      const focus=entry=>{$('pReadout').textContent=label(entry)};
      focus(rows.find(([y])=>y===year)||rows.at(-1));
      for(const btn of $('pBars').children){
        const entry=rows[btn.dataset.i];
        btn.onpointerenter=btn.onfocus=()=>focus(entry);
        btn.onclick=()=>{
          const y=entry[0];
          year=year===y?'':y;
          $('pYear').value=year;
          for(const b of $('pBars').children)b.setAttribute('aria-pressed',String(rows[b.dataset.i][0]===year));
          focus(entry);
          docList();
        };
      }
    }
    function docList(init=false){
      const docs=byDoc.filter(entry=>!year||entry.y===year);
      const list=$('pDoc');
      list.innerHTML=option('', 'Alle Urteile ('+num(docs.length)+')');
      // Keep the initial DOM small for a full historical run.
      const fill=()=>{
        list.innerHTML=option('', 'Alle Urteile ('+num(docs.length)+')')+
          docs.map(({d,indexes})=>option(d.id,title(d)+' · '+places(indexes.length))).join('');
        list.onfocus=list.onpointerdown=null;
      };
      if(docs.length<500||(init&&params.pDoc)) fill();
      else list.onfocus=list.onpointerdown=fill;
      if(init)restore('pDoc');
      list.disabled=!docs.length;
      list.onchange=()=>choose(docs);
      choose(docs,init);
    }
    function choose(docs,init=false){
      const id=$('pDoc').value;
      hits=[];
      for(const {d,indexes} of docs){
        if(id&&String(d.id)!==id)continue;
        for(const i of indexes)hits.push({d,i,key:d.id+':'+i});
      }
      $('pResultTitle').textContent=places(hits.length)+(year?' · '+year:'');
      $('pRandom').disabled=!hits.length;
      const at=init&&!outdated&&params.pHit?hits.findIndex(hit=>hit.key===params.pHit):0;
      show(Math.max(0,at));
    }
    function listing(){
      const first=Math.max(0,Math.min(index-10,hits.length-30));
      const list=$('pResults');
      list.innerHTML=hits.slice(first,first+30).map(({d,i},j)=>{
        const b=d.blocks[i];
        return '<button class="item" data-i="'+(j+first)+'" aria-pressed="'+(j+first===index)+'">'+
          '<span class="tag">'+esc(d.court)+' · '+esc(rn(b))+'</span>'+
          '<strong>'+esc(d.case_number||d.ecli||d.id)+'</strong><small>'+esc(d.date)+' · '+esc(kind(kinds[b[2]]))+'</small>'+
          '<small>'+esc(b[1]==null?topic(b[0]):sub(b[1]))+'</small>'+
          (b[3]?'<span class="pIssues">'+esc(questions(b[3]).join(' · '))+'</span>':'')+'</button>';
      }).join('');
      const btn=list.querySelector('[aria-pressed=true]');
      if(btn)list.scrollTop+=btn.getBoundingClientRect().top-list.getBoundingClientRect().top-12;
    }
    async function show(at){
      const request=++revision;
      index=at;
      remember();
      listing();
      $('pPager').hidden=!hits.length;
      $('pPrev').disabled=index<=0;
      $('pNext').disabled=index>=hits.length-1;
      const panel=$('pText');
      if(!hits.length){
        panel.innerHTML='<h3>Keine passenden Textstellen</h3><p>Prüfe die Filter, das gewählte Jahr oder den Suchbegriff.</p>';
        return;
      }
      $('pPosition').textContent=num(index+1)+' von '+num(hits.length);
      const {d,i}=hits[index];
      const b=d.blocks[i], [t,s,k,m]=b;
      const link=/^https:\/\/(www\.)?lawdb\.eu\//i.test(d.url)?
        '<a href="'+esc(d.url)+'" target="_blank" rel="noopener noreferrer">Zum Urteil auf LawDB ↗</a>':'';
      panel.innerHTML='<div class="tag">'+esc(d.court)+' · '+esc(d.date)+' · '+esc(rn(b))+'</div><h2>'+
        esc(d.case_number||d.ecli||d.id)+'</h2><p class="note">'+esc(d.ecli)+'</p>'+link+
        '<p class="note">'+esc(d.subjects.join(' · '))+'</p>'+
        '<h3>'+esc(topic(t))+'</h3><p class="note">'+courts(sizes.get(t))+' · '+esc(kind(kinds[k]))+'</p>'+
        (s!=null?'<b>Unterthema · '+esc(sub(s))+'</b> <small>('+courts(subSizes.get(s))+')</small>':'')+
        '<div id="pLoader" role="status">Textstelle wird geladen …</div>';
      const slot=$('pLoader');
      try{
        const pack=await packet(version,d.id);
        if(!activeView()||revision!==request)return;
        const item=pack[d.id]?.[i];
        if(!item||typeof item.text!=='string'||pack[d.id].length!==d.blocks.length)throw new Error('Unvollständige Textdaten');
        const evidence=questions(m).map(q=>'<b>'+esc(q)+'</b>'+
          (item.issue_evidence?.[q]?'<p>'+esc(item.issue_evidence[q])+'</p>':'')).join('');
        slot.innerHTML=(evidence?'<section class="pProof"><span class="tag">Prozessuale Fragen</span>'+evidence+
          '<small>Die Belege zeigen eine Erwähnung. Die Entscheidung der Frage ergibt sich aus dem Kontext.</small></section>':'')+
          (item.heading?'<p><b>'+esc(item.heading)+'</b></p>':'')+'<blockquote><p>'+esc(item.text)+'</p></blockquote>';
      }catch{
        if(!activeView()||revision!==request)return;
        packs.clear();
        slot.innerHTML='<p>Die Textstelle ist derzeit nicht verfügbar. Der Datenstand könnte sich geändert haben.</p><button>Aktuellen Stand laden</button>';
        slot.querySelector('button').onclick=()=>renderPassages(Object.fromEntries(new URLSearchParams(location.hash.slice(1))));
      }
    }
    $('pResults').onclick=e=>{
      const button=e.target.closest('[data-i]');
      if(!button)return;
      show(Number(button.dataset.i));
      if(window.innerWidth<=800)$('pDetail').scrollIntoView({block:'start'});
    };
    $('pRandom').onclick=()=>{if(hits.length)show(Math.floor(Math.random()*hits.length))};
    $('pPrev').onclick=()=>{if(index>0)show(index-1)};
    $('pNext').onclick=()=>{if(index<hits.length-1)show(index+1)};
    $('pClear').onclick=()=>{
      clearTimeout(timer);
      for(const id of fields)$(id).value='';
      topicList();subList();filter();
    };
    for(const id of fields){
      if(id==='pQuery')continue;
      $(id).onchange=()=>{
        clearTimeout(timer);
        if(id==='pBreadth')topicList();
        if(id==='pBreadth'||id==='pTopic')subList();
        filter();
      };
    }
    $('pQuery').oninput=()=>{
      clearTimeout(timer);
      timer=setTimeout(()=>{if(activeView())filter()},240);
    };
    filter(true);
  }
  return async params=>{
    const generation=++active;
    const host=$('passagen');
    host.innerHTML='<p role="status">Textstellen werden geladen …</p>';
    try{
      const file=await passageIndex;
      if(!file)throw new Error('pending');
      if(generation!==active||host.hidden)return;
      const data=JSON.parse(await file.text());
      if(data.sample&&!['localhost','127.0.0.1','[::1]'].includes(location.hostname))throw new Error('pending');
      if(generation!==active||host.hidden)return;
      if(!/^[a-zA-Z0-9_.-]+$/.test(data.version)||!data.documents?.length) throw new Error('Keine Daten');
      mount(data,params,generation);
    }catch(error){
      if(generation!==active||host.hidden)return;
      host.innerHTML='<p role="status">Die Vollanalyse der Textstellen wird noch vorbereitet. Die anderen Bereiche bleiben verfügbar.</p><button>Erneut versuchen</button>';
      host.querySelector('button').onclick=()=>{passageIndex=loadPassageIndex();renderPassages(params)};
      if(error.message!=='pending') console.error(error);
    }
  };
})();
