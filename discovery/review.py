"""Build a private, offline HTML review of the section-level pilot."""

import json
from pathlib import Path
from tempfile import NamedTemporaryFile


def write_review(report: dict, path: Path) -> None:
    """Publish a complete, owner-readable file without exposing partial output."""
    # A JSON script is still a raw-text element in HTML. Escape every tag opener,
    # including closing script tags in quotations, before embedding the data.
    payload = json.dumps(report, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    payload = payload.replace("<", r"\u003c")
    path.parent.mkdir(parents=True, exist_ok=True)
    before, after = _PAGE.split("{{REPORT}}")
    with NamedTemporaryFile(mode="w", dir=path.parent, delete=False, encoding="utf-8") as f:
        tmp = Path(f.name)
        try:
            f.write(before)
            f.write(payload)
            f.write(after)
            f.close()
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)


_PAGE = r"""<!doctype html>
<html lang="de">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>LawDB Discovery · Stichprobenprüfung</title>
<style>
*{box-sizing:border-box}
body{background:#faf9f5;color:#162d36;font:16px/1.5 system-ui,sans-serif;margin:0 auto;width:min(94%,1400px);padding:28px 0;font-variant-numeric:tabular-nums}
h1,h2,h3,p{margin:0}
h1,h2,h3{font:normal 32px/1.18 Georgia,serif}
h1{font-size:clamp(34px,5vw,58px);margin:12px 0}
h3{font-size:23px}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.tag{color:#006b60;font-weight:bold;font-size:12px;text-transform:uppercase;letter-spacing:.07em}
small,.hint{color:#506367;font-size:14px}
#stats{display:flex;gap:10px 32px;flex-wrap:wrap;margin:15px 0}
#stats strong{font:24px Georgia,serif;display:block}
input,select,textarea,button{display:block;min-width:0;min-height:42px;padding:9px 12px;font:14px system-ui,sans-serif;color:inherit;background:white;border:1px solid #bac8c6;border-radius:5px}
button,select{cursor:pointer}
input,select,textarea{width:100%}
label{display:grid;gap:4px;min-width:0;font-size:13px;font-weight:600}
button:hover,button[aria-pressed=true]{background:#deeee7}
button:disabled{opacity:.45;cursor:default}
:focus-visible{outline:3px solid #bf5834;outline-offset:2px}
#filters{display:grid;grid-template-columns:2fr 1fr 1.5fr;gap:12px;padding:18px 0;margin:18px 0;border-block:1px solid #d4dad7;align-items:end}
main{display:grid;grid-template-columns:minmax(240px,28%) 1fr;gap:24px}
article{min-width:0;overflow-wrap:anywhere;background:white;border-radius:6px;border:1px solid #d4dad7;padding:clamp(16px,3vw,36px)}
#list{max-height:76vh;overflow:auto;margin-top:8px}
#list button{text-align:left;width:100%;border:0;border-top:1px solid #d4dad7;border-radius:0;padding:14px;overflow-wrap:anywhere}
#list button span{display:block;margin:4px 0}
#list button[aria-pressed=true]{box-shadow:inset 3px 0 #006b60}
a{color:#006b60;text-underline-offset:3px}
#record{padding:14px 0;border-bottom:1px solid #d4dad7}
#record h2{margin:6px 0}
#block{padding:20px 0}
#block h3{margin:12px 0}
.context{background:#eef5f2;border-left:3px solid #006b60;padding:12px 16px;margin:14px 0}
.context p{font:17px/1.5 Georgia,serif;white-space:pre-wrap}
.context b{display:block;margin-top:8px}
blockquote{margin:16px 0;font:19px/1.65 Georgia,serif;white-space:pre-wrap}
mark{background:#ffe5a6}
#grading{border-top:1px solid #d4dad7;padding-top:18px}
#grading label{margin:12px 0}
[hidden]{display:none!important}
@media(max-width:780px){
#filters{grid-template-columns:1fr 1fr}
#filters label:has(#topic),#filters label:has(#doc),#filters label:has(#issue){grid-column:1/-1}
main{grid-template-columns:1fr;gap:12px}
#list{max-height:190px}
}
</style>
<header class="row"><b class="tag">LawDB Discovery · Private Stichprobe</b><small>Offline · Nur zur internen Prüfung</small></header>
<h1>Urteile im Detail</h1>
<p>Prüfe die Einteilung der Textstellen, die erkannten Themen und die Randnummern am Original.</p>
<div id="stats"></div>
<section id="filters" aria-label="Filter">
<label>Thema<select id="topic"></select></label>
<label>Themenbreite<select id="breadth">
<option value="">Alle Themenbreiten</option><option value="3">Ab 3 Urteilen</option>
<option value="2">Genau 2 Urteile</option><option value="1">Einzelfall</option>
</select></label>
<label id="subFilter">Unterthema<select id="subtopic"></select></label>
<label id="issueFilter">Prozessuale Frage<select id="issue"></select></label>
<label>Teilbereich<select id="kind"></select></label>
<label>Suche<input id="q" type="search" placeholder="Aktenzeichen, Rechtsgebiet oder Text"></label>
<label>Urteil<select id="doc"></select></label>
<button id="random">Zufällige Fundstelle</button>
<button id="reset">Filter löschen</button>
</section>
<main>
<aside><div class="tag" id="count" role="status"></div><div id="list"></div></aside>
<article>
<div id="empty" hidden>Keine Fundstellen für diese Auswahl. Ändere die Filter.</div>
<div id="review">
<div class="row"><button id="prev">← Zurück</button><small id="position" aria-live="polite"></small><button id="next">Weiter →</button></div>
<div id="record"></div>
<div id="block"></div>
<div id="grading">
<b>Eigene Prüfung</b>
<label>Bewertung<select id="grade">
<option value="">Noch offen</option><option>Stimmig</option><option>Thema prüfen</option>
<option>Unterthema prüfen</option><option>Prozessuale Frage prüfen</option>
<option>Teilbereich prüfen</option><option>Randnummern prüfen</option><option>Sonstiger Hinweis</option>
</select></label>
<label>Notiz<textarea id="note" rows="2" placeholder="Was fällt dir an dieser Stelle auf?"></textarea></label>
</div></div>
<div class="row"><button id="save">Prüfnotizen speichern (JSON)</button><small id="progress"></small></div>
<p class="hint">Die Notizen bleiben nur bis zum Schließen oder Neuladen der Seite erhalten. Speichere sie vorher als Datei.</p>
</article>
</main>
<script type="application/json" id="report">{{REPORT}}</script>
<script>
'use strict';
const $ = id => document.getElementById(id);
const report = JSON.parse($('report').textContent);
$('report').remove();
const {documents,topics,subtopics={}}=report;
const subLabel=id=>subtopics[id]??('Unterthema '+id);
const kinds={reasons:'Entscheidungsgründe',jurisdiction:'Zuständigkeit',admissibility:'Zulässigkeit',
  facts:'Sachverhalt',law:'Rechtlicher Rahmen',submissions:'Vorbringen',costs:'Kosten',
  operative:'Tenor',unknown:'Unklar'};
const num=n=>n.toLocaleString('de-DE');
const fold=s=>String(s??'').normalize('NFC').toLowerCase().replaceAll('ß','ss').replaceAll('ä','ae').replaceAll('ö','oe').replaceAll('ü','ue');
const label=t=>t==null?'Nicht analysiert':topics[t]??(t===-1?'Ohne Zuordnung':'Thema '+t);
const rn=b=>b.rn_start==null?'Keine Randnummer erkannt':'Rn. '+b.rn_start+
  (b.rn_end!=null&&b.rn_end!==b.rn_start?'–'+b.rn_end:'');
const title=d=>[d.court,d.case_number||d.ecli||d.id,d.date].filter(Boolean).join(' · ');
const count=(map,key)=>map.set(key,(map.get(key)||0)+1);
const topicCounts=new Map(),kindCounts=new Map(),notes=new Map();
const entries=[],coverage=new Map(),subCoverage=new Map(),issueCounts=new Map();
function include(map,topic,id){
  if(!map.has(topic))map.set(topic,new Set());
  map.get(topic).add(id);
}
function add(parent,tag,text,cls=''){
  const el=document.createElement(tag);
  el.textContent=text;
  el.className=cls;
  parent.append(el);
  return el;
}
for(const [key,value] of Object.entries(report.stats)){
  const cell=add($('stats'),'div','');
  add(cell,'strong',num(value));
  add(cell,'small',key);
}
for(const d of documents){
  const meta=fold([d.case_number,d.ecli,d.date,d.court,...d.subjects].join(' '));
  d.blocks.forEach((b,i)=>{
    entries.push({d,b,i,meta,key:d.id+':'+i});
    include(coverage,b.topic,d.id);
    if(b.subtopic!=null)include(subCoverage,b.subtopic,d.id);
    for(const question of new Set(b.issues||[]))count(issueCounts,question);
    count(topicCounts,b.topic);
    count(kindCounts,b.kind);
  });
}
function options(id,counts,all,name,value=String){
  $(id).add(new Option(all,''));
  for(const [key,n] of [...counts].sort((a,b)=>b[1]-a[1])){
    $(id).add(new Option(name(key)+' · '+num(n),value(key)));
  }
}
const spread=(t,map=coverage)=>map.get(t).size===1?'Nur ein Urteil':num(map.get(t).size)+' Urteile';
const matchesBreadth=t=>!$('breadth').value||(t!=null&&t>=0&&
  Math.min(3,coverage.get(t).size)===Number($('breadth').value));
function topicOptions(){
  const selected=$('topic').value;
  const counts=new Map([...topicCounts].filter(([t])=>matchesBreadth(t)));
  $('topic').replaceChildren();
  options('topic',counts,'Alle Themen',t=>label(t)+' · '+spread(t)+' · Blöcke');
  if([...counts.keys()].some(t=>String(t)===selected))$('topic').value=selected;
  subOptions();
}
function subOptions(){
  const selected=$('subtopic').value, topic=$('topic').value;
  const counts=new Map();
  for(const {b} of entries){
    if(b.subtopic!=null&&matchesBreadth(b.topic)&&(!topic||String(b.topic)===topic))
      count(counts,b.subtopic);
  }
  $('subtopic').replaceChildren();
  options('subtopic',counts,'Alle Unterthemen',id=>subLabel(id)+' · '+spread(id,subCoverage)+' · Blöcke');
  if(counts.has(selected))$('subtopic').value=selected;
  $('subtopic').disabled=!counts.size;
}
$('subFilter').hidden=!subCoverage.size;
$('issueFilter').hidden=!issueCounts.size;
topicOptions();
options('issue',issueCounts,'Alle Fundstellen',q=>q);
options('kind',kindCounts,'Alle Teilbereiche',k=>kinds[k]||k);
let filtered=[],hits=[],index=0,query='';
function filter(){
  query=fold($('q').value.trim());
  const topic=$('topic').value,kind=$('kind').value;
  const sub=$('subtopic').value,issue=$('issue').value;
  filtered=entries.filter(({b,meta})=>
    matchesBreadth(b.topic)&&(!topic||String(b.topic)===topic)&&(!kind||kind===b.kind)&&
    (!sub||b.subtopic===sub)&&(!issue||b.issues?.includes(issue))&&
    (!query||meta.includes(query)||fold(b.heading).includes(query)||fold(b.text).includes(query)||
      fold(label(b.topic)).includes(query)||(b.subtopic!=null&&fold(subLabel(b.subtopic)).includes(query))||
      b.issues?.some(q=>fold(q).includes(query)||fold(b.issue_evidence?.[q]).includes(query))));
  const counts=new Map();
  for(const e of filtered) count(counts,e.d);
  const doc=$('doc').value;
  $('doc').replaceChildren();
  options('doc',counts,'Alle Urteile ('+counts.size+')',title,d=>String(d.id));
  if([...counts.keys()].some(d=>String(d.id)===doc))$('doc').value=doc;
  choose();
}
function choose(){
  const doc=$('doc').value;
  hits=doc?filtered.filter(e=>String(e.d.id)===doc):filtered;
  $('count').textContent=num(hits.length)+' Fundstellen';
  $('random').disabled=!hits.length;
  $('empty').hidden=!!hits.length;
  $('review').hidden=!hits.length;
  show(0);
}
function excerpt(b){
  const start=query?Math.max(0,fold(b.text).indexOf(query)-32):0;
  return (start?'…':'')+b.text.slice(start,start+110)+(start+110<b.text.length?'…':'');
}
function listing(){
  const list=$('list');
  list.replaceChildren();
  const first=Math.max(0,Math.min(index-12,hits.length-35));
  for(let i=first;i<Math.min(hits.length,first+35);i++){
    const {d,b,key}=hits[i];
    const btn=add(list,'button','');
    btn.onclick=()=>show(i);
    btn.setAttribute('aria-pressed',String(i===index));
    add(btn,'b',title(d));
    add(btn,'span',rn(b)+' · '+(kinds[b.kind]||b.kind),'tag');
    add(btn,'small',excerpt(b));
    if(notes.has(key))add(btn,'span','Geprüft','tag');
  }
  const active=list.querySelector('[aria-pressed=true]');
  if(active)list.scrollTop=active.offsetTop-list.firstElementChild.offsetTop-list.clientHeight/3;
}
function show(i){
  index=i;
  listing();
  if(!hits.length)return;
  const {d,b,key,i:blockIndex}=hits[i];
  $('position').textContent=num(i+1)+' von '+num(hits.length);
  $('prev').disabled=i===0;
  $('next').disabled=i===hits.length-1;
  const record=$('record'),section=$('block');
  record.replaceChildren();
  section.replaceChildren();
  add(record,'h2',title(d));
  add(record,'p',[d.ecli,d.text_origin].filter(Boolean).join(' · '),'hint');
  add(record,'p',d.subjects.join(' · '));
  if(/^https:\/\/(www\.)?lawdb\.eu\//i.test(d.url)){
    const a=add(record,'a','Urteil auf LawDB öffnen ↗');
    a.href=d.url;
    a.target='_blank';
    a.rel='noopener noreferrer';
  }
  add(section,'p',rn(b)+' · '+(kinds[b.kind]||b.kind),'tag');
  add(section,'h3',label(b.topic));
  if(b.topic>=0&&b.topic!=null)add(section,'p',spread(b.topic)+' in der Stichprobe · '+num(topicCounts.get(b.topic))+' Blöcke','hint');
  if(b.subtopic!=null){
    add(section,'h3','Unterthema · '+subLabel(b.subtopic));
    add(section,'p',spread(b.subtopic,subCoverage)+' in der Stichprobe','hint');
  }
  if(b.issues?.length){
    const box=add(section,'div','','context');
    add(box,'div','Prozessuale Fragen','tag');
    for(const issue of b.issues){
      add(box,'b',issue);
      if(b.issue_evidence?.[issue])add(box,'p',b.issue_evidence[issue]);
    }
  }
  if(b.heading)add(section,'b',b.heading);
  const quote=add(section,'blockquote','');
  if(!query) quote.textContent=b.text;
  else{
    const pattern=query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replaceAll('ss','(?:ss|ß|ẞ)').replaceAll('ae','(?:ae|ä)').replaceAll('oe','(?:oe|ö)').replaceAll('ue','(?:ue|ü)');
    const re=new RegExp(pattern,'giu');
    let cursor=0;
    for(const match of b.text.matchAll(re)){
      quote.append(b.text.slice(cursor,match.index));
      add(quote,'mark',match[0]);
      cursor=match.index+match[0].length;
    }
    quote.append(b.text.slice(cursor));
  }
  add(section,'small','Block '+(blockIndex+1)+' von '+d.blocks.length+' · Textposition '+num(b.start)+'–'+num(b.end));
  $('grade').value=notes.get(key)?.grade||'';
  $('note').value=notes.get(key)?.note||'';
}
function progress(){
  $('progress').textContent=num(notes.size)+' erfasste Prüfungen';
  $('save').disabled=!notes.size;
}
function annotate(){
  const {d,b,key,i}=hits[index];
  const grade=$('grade').value,note=$('note').value;
  if(grade||note.trim())notes.set(key,{id:d.id,case_number:d.case_number,ecli:d.ecli,
    block:i+1,start:b.start,end:b.end,rn_start:b.rn_start,rn_end:b.rn_end,kind:b.kind,
    topic:b.topic,label:label(b.topic),subtopic:b.subtopic??null,
    subtopic_label:b.subtopic==null?null:subLabel(b.subtopic),
    issues:b.issues||[],issue_evidence:b.issue_evidence||{},grade,note});
  else notes.delete(key);
  progress();
  listing();
}
$('grade').onchange=annotate;
$('note').oninput=annotate;
$('save').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify([...notes.values()],null,2)],{type:'application/json'}));
  a.download='lawdb-pruefung.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
$('prev').onclick=()=>show(index-1);
$('next').onclick=()=>show(index+1);
$('random').onclick=()=>show(Math.floor(Math.random()*hits.length));
$('breadth').onchange=()=>{topicOptions();filter()};
$('topic').onchange=()=>{subOptions();filter()};
$('issue').onchange=$('subtopic').onchange=$('kind').onchange=filter;
$('doc').onchange=choose;
let timer;
$('q').oninput=()=>{clearTimeout(timer);timer=setTimeout(filter,220)};
$('reset').onclick=()=>{
  for(const id of ['topic','subtopic','breadth','issue','kind','doc','q'])$(id).value='';
  topicOptions();
  filter();
};
progress();
filter();
</script>
</html>"""
