const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../public/beteiligung.js');
const actors=[{id:'DE',label:'Deutschland',kind:'government',country_code:'DE',eu_from:'1952-07-23'},{id:'GB',label:'Vereinigtes Königreich',kind:'government',country_code:'GB',eu_from:'1973-01-01',eu_to:'2020-02-01'},{id:'NO',label:'Norwegen',kind:'government',country_code:'NO',eu_from:null},{id:'COM',label:'Kommission',kind:'eu_institution'}];
const doc=(id,date,ids,subjects=['A'],origins=['FR'],status='analysed')=>({id,date,actors:ids,subjects,referring_countries:origins,status,court:'EuGH'});
const data={actors,subjects:[],documents:[doc(1,'2019-01-01',['DE','GB','NO','COM'],['A','A','B'],['FR','FR','DE']),doc(2,'2021-01-01',['GB','COM']),doc(3,'2021-02-01',[],[],[]),doc(4,'2021-02-01',['DE'],['A'],['DE'],'source_conflict'),doc(5,'2021-03-01',[],['A'],['FR'],'missing')]};
test('ranking respects historical membership, deduplicates actors, retains institutional counts',()=>{let m=P.model(data,{});assert.deepEqual(m.rank.map(d=>[d.id,d.count]),[[1,2]]);assert.equal(m.actors.find(a=>a.id==='COM').count,2);assert.equal(m.actors.find(a=>a.id==='GB').denominator,1);assert.equal(P.model(data,{bScope:'all'}).rank[0].count,3);assert.equal(P.member(actors[1],'2020-02-01'),false);});
test('subject and origin denominators exclude bad sources and deduplicate assignments; unknown separate',()=>{let m=P.model(data,{bActor:'DE'});assert.equal(m.usable.length,3);assert.deepEqual(m.subject.find(g=>g.key==='A'),{key:'A',count:1,denominator:2});assert.deepEqual(m.subject.find(g=>g.key==='__unknown'),{key:'__unknown',count:0,denominator:1});assert.equal(m.origins.find(g=>g.key==='FR').denominator,2);assert.equal(m.origins.find(g=>g.key==='__unknown').denominator,1);assert.deepEqual(P.model(data,{bActor:'DE',bCountry:'own'}).origins.map(g=>g.key),['DE']);assert.deepEqual(P.model(data,{bActor:'DE',bCountry:'other'}).origins.map(g=>g.key),['FR']);});
test('membership applies equally to government subject denominators and positives',()=>{let m=P.model(data,{bActor:'GB'});assert.equal(m.base.length,1);assert.equal(m.subject.find(g=>g.key==='A').count,1);assert.equal(m.subject.find(g=>g.key==='A').denominator,1);});
test('CSV prevents formula execution and quotes cells',()=>{assert.equal(P.csv([['=SUM(A1)','a"b','a;b']]),'\ufeff"\'=SUM(A1)";"a""b";"a;b"');});
test('participation bootstraps despite legacy fetch failure and navigation clears its filters',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const elements=new Map(),rendered=[],requests=[];
 const element=id=>{if(!elements.has(id))elements.set(id,{hidden:false,innerHTML:'',textContent:''});return elements.get(id);};
 const location={hash:'#page=beteiligung&bActor=DE&bScope=all&bSort=rate'};
 const context=vm.createContext({Participation:P,loadParticipationData:async()=>null,Persons:require('../public/personen.js'),URLSearchParams,location,
  document:{getElementById:element,title:''},
  history:{replaceState:(_a,_b,url)=>{location.hash=url;}},
  window:{addEventListener:()=>{}},console:{error:()=>{}},
  fetch:async url=>{requests.push(url);throw Error('legacy data unavailable');},
  renderParticipation:state=>rendered.push({...state})
 });
 vm.runInContext(fs.readFileSync(require.resolve('../public/discovery.js'),'utf8'),context);
 await new Promise(resolve=>setImmediate(resolve));
 assert.ok(requests.includes('data/latest.json'));
 assert.equal(rendered[0].bActor,'DE');
 assert.equal(element('content').hidden,false);
 assert.equal(element('status').hidden,true);
 assert.equal(element('beteiligung').hidden,false);
 vm.runInContext("change({bActor:'GB'})",context);
 assert.equal(rendered.at(-1).bActor,'GB');
 assert.equal(new URLSearchParams(location.hash.slice(1)).get('bScope'),'all');
 vm.runInContext("change({page:'jahre'})",context);
 const params=new URLSearchParams(location.hash.slice(1));
 assert.equal(params.get('page'),'jahre');
 for(const key of P.keys)assert.equal(params.has(key),false);
 assert.equal(element('beteiligung').hidden,true);
});
test('applicable member states with zero detected observations remain visible',()=>{const d={...data,actors:[...actors,{id:'ES',label:'Spanien',kind:'government',eu_from:'1986-01-01',country_code:'ES'}]};const es=P.model(d,{}).actors.find(a=>a.id==='ES');assert.equal(es.count,0);assert.equal(es.denominator,3);const eca={id:'ECA',label:'Europäischer Rechnungshof',kind:'eu_institution'};const none=P.model({...data,actors:[...actors,eca],documents:[]},{});assert.equal(none.actors.find(a=>a.id==='ECA').count,0);assert.equal(none.actors.find(a=>a.id==='ECA').denominator,0);assert.equal(none.actors.some(a=>a.kind==='government'),false);assert.match(P.csv([['  =SUM(A1)']]),/"'  =SUM/);});
test('small positive shares remain visible and specialty rows can sort by rate',()=>{assert.equal(P.formatRate(2,14490),'<0,1 %');assert.equal(P.formatRate(0,14490),'0 %');assert.equal(P.formatRate(1,0),'–');const m=P.model(data,{bActor:'DE',bSort:'rate'});assert.equal(m.subject[0].key,'B');assert.ok(P.keys.includes('bSort'));});
test('actor group filter hides institutions and prevents commission from inflating participated count',()=>{
 const all=P.model(data,{});
 assert.equal(all.participatedCount,2);
 const govs=P.model(data,{bKind:'governments'});
 assert.equal(govs.actors.some(a=>a.id==='COM'),false);
 assert.equal(govs.actors.some(a=>a.id==='NO'),false);
 assert.equal(govs.actors.some(a=>a.id==='DE'),true);
 assert.equal(govs.participatedCount,1);
 const govsAllStates=P.model(data,{bKind:'governments',bScope:'all'});
 assert.equal(govsAllStates.actors.some(a=>a.id==='NO'),true);
 assert.equal(govsAllStates.participatedCount,2);
 const inst=P.model(data,{bKind:'institutions'});
 assert.deepEqual(inst.actors.map(a=>a.id),['COM']);
 assert.equal(inst.participatedCount,2);
 const withOrigin=P.model(data,{bKind:'governments',bReferral:'with_origin'});
 assert.equal(withOrigin.usable.length,2);
 assert.equal(withOrigin.participatedCount,1);
 assert.ok(P.keys.includes('bKind'));
 assert.ok(P.keys.includes('bReferral'));
});
test('distribution counts procedures by number of active participants and fills gaps',()=>{
 const d2={actors,subjects:[],documents:[
  doc(10,'2019-01-01',['DE','GB','NO','COM']),
  doc(11,'2021-01-01',['DE','COM']),
  doc(12,'2021-02-01',['COM']),
  doc(13,'2021-03-01',[]),
  doc(14,'2021-04-01',['DE','GB','NO'])
 ]};
 assert.deepEqual(P.model(d2,{}).distribution,[{participants:1,count:2},{participants:2,count:1},{participants:3,count:1}]);
 assert.deepEqual(P.model(d2,{bKind:'governments'}).distribution,[{participants:1,count:2},{participants:2,count:1}]);
 assert.deepEqual(P.model(d2,{bKind:'governments',bScope:'all'}).distribution,[{participants:1,count:1},{participants:2,count:0},{participants:3,count:2}]);
 assert.deepEqual(P.model(d2,{bKind:'institutions'}).distribution,[{participants:1,count:3}]);
});
test('startup fetches all three datasets in parallel and reuses requests during navigation',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const ranking='#bView=ranking&bCourt=EuGH&bKind=governments&bReferral=with_origin&page=beteiligung';
 for(const hash of ['',ranking,'#page=passagen']){
  const location={hash},requests=[],elements={};
  let resolvePassages;
  const context=vm.createContext({URLSearchParams,location,Persons:{keys:[]},DecompressionStream,
   document:{getElementById:id=>elements[id]??={}},
   window:{addEventListener(){}},
   // Keep responses pending to verify that all downloads start independently.
   fetch:(url,{method='GET'}={})=>{
    requests.push({url,method});
    return new Promise(resolve=>{if(url==='data/passages.json')resolvePassages=resolve;});
   }
  });
  for(const file of ['passagen','beteiligung','discovery']){
   vm.runInContext(fs.readFileSync(require.resolve('../public/'+file+'.js'),'utf8'),context);
  }
  await new Promise(resolve=>setImmediate(resolve));
  function checkDownloads(){
   for(const file of ['latest.json.gz','observations.json','passages.json']){
    const url='data/'+file;
    assert.deepEqual(requests.filter(r=>r.url===url),[{url,method:'GET'}]);
   }
  }
  checkDownloads();
  for(const next of [ranking,'#page=passagen']){
   location.hash=next;
   vm.runInContext('render()',context);
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal(elements[next===ranking?'beteiligung':'passagen'].hidden,false);
   checkDownloads();
  }
  // Leave the view before the response arrives to skip mounting the full UI.
  location.hash=ranking;
  vm.runInContext('render()',context);
  resolvePassages(new Response('{}',{headers:{'Content-Type':'application/json'}}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(elements.nav.innerHTML,/Textstellen/);
  checkDownloads();
 }
});
test('archive replay exposes participation functions across script blocks and renders the ranking',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const elements={};
 const element=id=>elements[id]??={querySelector:element,querySelectorAll:()=>[],addEventListener(){}};
 const dataset={schema:1,actors,subjects:[],documents:[{...doc(1,'2019-01-01',['DE']),case_number:'C-123/19'}]};
 const context=vm.createContext({
  URLSearchParams,Persons:{keys:[]},addEventListener(){},document:{getElementById:element},
  location:{hash:'#bView=ranking&bCourt=EuGH&bKind=governments&bReferral=with_origin&page=beteiligung'},
  fetch:async url=>url==='data/observations.json'?{ok:true,json:async()=>dataset}:{ok:false}
 });
 vm.runInContext('globalThis.self=globalThis.window=globalThis',context);
 // Perma wraps scripts in blocks and publishes top-level const/let bindings on self.
 // Regular functions escape sloppy blocks, but async function declarations do not.
 const replay=file=>{
  const source=fs.readFileSync(require.resolve('../public/'+file+'.js'),'utf8');
  const publish=Array.from(source.matchAll(/^(?:const|let) (\w+)/gm),([,name])=>'self.'+name+'='+name+';');
  vm.runInContext('{\n'+source+'\n'+publish.join('\n')+'\n}',context,{filename:file+'.js'});
 };
 replay('beteiligung');
 assert.equal(typeof context.renderParticipation,'function');
 assert.equal(typeof context.loadParticipationData,'function');
 replay('discovery');
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(elements.beteiligung.hidden,false);
 assert.match(elements['#bResults'].innerHTML,/<td>C-123\/19<\/td>/);
});
