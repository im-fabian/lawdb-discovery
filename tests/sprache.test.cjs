'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../public/discovery.js'),'utf8');

// Exercise normal startup, hash navigation and the actual click handlers.
async function explorer(legacy=false,kind='break',model){
  const series=[];
  for(const court of ['EuGH','EuG']){
    for(const scope of legacy?[undefined]:['all','reasons']){
      const key=court+'-'+scope;
      series.push({key,court,scope,label:key,type:'Formulierung',subject:'',
        quarters:[[50,50,0],[50,50,30]],signals:[{
          start:0,index:1,end:2,kind,before:[0,50],after:[30,50],
          q:0.01,stability:kind==='break'?0.94:0,...(legacy?{}:{by_q:0.03,ci:[40,75]})
        }]});
    }
  }
  const data={series,model,asof:'2026-05-31',quarters:['2025 Q1','2025 Q2'],
    phraseCatalog:legacy?undefined:{version:2,fullText:true}};
  const elements={};
  const getElementById=id=>elements[id]??={
    options:[{},{}],clientWidth:500,querySelectorAll(){return []},querySelector(){},setAttribute(){},
    showModal(){this.open=true},close(){this.open=false}
  };
  const location={hash:'#page=sprache'};
  const context={document:{getElementById},URLSearchParams,location,console,
    history:{replaceState(a,b,hash){location.hash=hash}},
    window:{addEventListener(){}},renderPassages(){},Persons:{keys:[]},Participation:{keys:[]},loadParticipationData:async()=>null,
    fetch:async url=>({ok:url.includes('latest'),json:async()=>data})};
  vm.runInNewContext(source,context);
  await new Promise(resolve=>setImmediate(resolve));
  return {el:elements,go:hash=>{location.hash=hash;context.render()}};
}
test('language selects exactly one court and corpus, with accessible methodology',async()=>{
  const {el,go}=await explorer();
  assert.equal(el.court.options[0].disabled,true);
  assert.match(el.list.innerHTML,/EuGH-reasons/);
  assert.doesNotMatch(el.list.innerHTML,/EuG-|EuGH-all/);
  el.court.onchange({target:{value:'EuG'}});
  el.scope.onchange({target:{value:'all'}});
  assert.match(el.list.innerHTML,/EuG-all/);
  assert.doesNotMatch(el.list.innerHTML,/EuGH-|EuG-reasons/);
  assert.match(el.detail.innerHTML,/q \(BY\) 0,030/);
  assert.match(el.detail.innerHTML,/40 bis 75 Pp/);
  assert.doesNotMatch(el.detail.innerHTML,/NaN|Infinity/);
  el.phraseOpen.onclick();
  assert.equal(el.phraseModal.open,true);
  assert.match(el.phraseBody.innerHTML,/500 parametrischen/);
  el.phraseClose.onclick();
  assert.equal(el.phraseModal.open,false);
  go('#page=sprache&key=EuG-all');
  assert.equal(el.scope.value,'all');
  assert.equal(el.court.value,'EuG');
  go('#page=bericht');
  assert.equal(el.phraseInfo.hidden,true);
  assert.equal(el.court.options[0].disabled,false);
  assert.match(el.list.innerHTML,/Volltext/);
  assert.match(el.list.innerHTML,/Erkannte Gründe/);
});
test('legacy snapshot shows original methodology and no scope switching',async()=>{
  const {el}=await explorer(true);
  assert.equal(el.scopeControl.hidden,true);
  el.phraseOpen.onclick();
  assert.match(el.phraseBody.innerHTML,/1.200 Urteilen/);
  assert.doesNotMatch(el.phraseBody.innerHTML,/500 parametrischen/);
  assert.doesNotMatch(el.detail.innerHTML,/q \(BY\)/);
});
test('the language methodology button follows the introduction before the filters',()=>{
  const html=fs.readFileSync(require.resolve('../public/index.html'),'utf8');
  assert.match(html,/<div id="intro"><\/div>\s*<div id="phraseInfo"[^>]*>\s*<button [^>]*id="phraseOpen"/);
  assert.ok(html.indexOf('id="phraseOpen"')<html.indexOf('id="controls"'));
});
test('break tooltip reports the observed stability and snapshot-specific simulation count',async()=>{
  for(const [legacy,count] of [[false,500],[true,100]]){
    const {el}=await explorer(legacy);
    const html=el.detail.innerHTML;
    assert.match(html,/Zeitliche Stabilität des Strukturbruchs/);
    assert.match(html,/role="tooltip"/);
    assert.ok(html.includes('In 94 % von '+count+' statistischen Simulationen'));
  }
});
test('early signals have no bootstrap stability or corresponding tooltip',async()=>{
  const {el}=await explorer(false,'early');
  assert.match(el.detail.innerHTML,/Frühes Signal/);
  assert.doesNotMatch(el.detail.innerHTML,/Zeitliche Stabilität des Strukturbruchs|statistischen Simulationen|role="tooltip"/);
});
test('brueche shows the methodology button and opens the structural-break documentation modal',async()=>{
  const {el,go}=await explorer();
  go('#page=brueche');
  assert.equal(el.phraseInfo.hidden,false);
  el.phraseOpen.onclick();
  assert.equal(el.phraseModal.open,true);
  assert.match(el.phraseBody.innerHTML,/InfoCuria/);
  assert.match(el.phraseBody.innerHTML,/REASONS\s*=/);
  assert.match(el.phraseBody.innerHTML,/discovery\/signals\.py/);
  assert.match(el.phraseBody.innerHTML,/500 parametrische Bootstrap-Läufe/);
  el.phraseClose.onclick();
  assert.equal(el.phraseModal.open,false);
  go('#page=themen');
  assert.equal(el.phraseInfo.hidden,false);
});

test('shared dialog follows the page when switching between judgments and passages',async()=>{
  const {el,go}=await explorer();
  go('#page=themen');
  el.phraseOpen.onclick();
  assert.equal(el.phraseModal.open,true);
  assert.match(el.phraseBody.innerHTML,/CURIA/);
  assert.match(el.phraseBody.innerHTML,/Karte/);
  go('#page=passagen');
  assert.equal(el.phraseModal.open,false);
  assert.equal(el.phraseInfo.hidden,false);
  el.phraseOpen.onclick();
  assert.equal(el.phraseModal.open,true);
  assert.match(el.phraseBody.innerHTML,/vier Fundstellen in zwei Urteilen/);
  assert.doesNotMatch(el.phraseBody.innerHTML,/Karte/);
  go('#page=bericht');
  assert.equal(el.phraseModal.open,false);
  assert.equal(el.phraseInfo.hidden,true);
});

test('topics identifies the active model and keeps export filters visible in both methods',async()=>{
  for(const [model,description] of [
    ['TF-IDF und NMF (v3)','bis zu zwei Themen'],
    ['E5-Textausschnitte und BERTopic (v3)','höchstens ein Thema'],
    [undefined,'in dieser Ausgabe nicht angegeben']
  ]){
    const {el,go}=await explorer(false,'break',model);
    for(const page of ['themen','passagen']){
      go('#page='+page);
      el.phraseOpen.onclick();
      const html=el.phraseBody.innerHTML;
      for(const term of ['discovery/export.py','ARRET_REF','ARRET_EXT','full_text','--through'])
        assert.ok(html.includes(term),term);
      const expected=page==='themen'
        ? [description,'keep_labels()','45 %','150 Urteile','discovery/build.py','discovery/signals.py']
        : ['discovery/corpus.py','min_topic_size=12','10. Perzentil','discovery/refine.py','0,15','discovery/issues.py'];
      for(const term of expected)assert.ok(html.includes(term),term);
      assert.equal(html.match(/<details>/g).length,html.match(/<\/details>/g).length);
      if(page==='passagen')assert.doesNotMatch(html,/Verwendetes Modell|keep_labels/);
    }
  }
});
