const test=require('node:test');
const assert=require('node:assert/strict');
const Persons=require('../public/personen.js');
const data={subjects:[{id:'x',label:'X'},{id:'y',label:'Y'}],rapporteurs:[{id:'r',label:'R'}],documents:[
{id:1,date:'2020-01-01',court:'EuGH',subjects:['x','x'],rapporteurs:['r','r'],referring_countries:['DE','DE']},
{id:2,date:'2021-01-01',court:'EuGH',subjects:['y'],rapporteurs:[]},
{id:3,date:'2021-01-01',court:'EuG',subjects:['x'],rapporteurs:['s']} ]};
test('annual attribution deduplicates joined-case metadata',()=>{
const m=Persons.model(data);assert.equal(m.groups('rapporteurs')[0].count,1);assert.equal(m.groups('referring_countries')[0].count,1);assert.equal(m.groups('rapporteurs')[0].years['2020'],1);
});
test('subject comparisons use covered role population',()=>{
const rows=Persons.model(data).subjectRows('rapporteurs','r');assert.equal(rows.length,1);assert.equal(rows[0].count,1);assert.equal(rows[0].baseline,2);assert.equal(rows[0].total,2);
});
test('court, subject, and year filters apply before aggregation',()=>{
assert.equal(Persons.model(data,{nCourt:'EuGH',nSubject:'x',nFrom:'2020',nTo:'2020'}).docs.length,1);
assert.equal(Persons.model(data,{nFrom:'2022'}).docs.length,0);
});
test('CSV quotes content and neutralizes formula prefixes',()=>{
assert.equal(Persons.csv([['=HYPERLINK("x")','A;B']]),'\ufeff"\'=HYPERLINK(""x"")";"A;B"');
});
test('published nested registries supply readable names and country metadata',()=>{
 const published={documents:data.documents,registries:{subjects:data.subjects,rapporteurs:data.rapporteurs,referring_countries:[{id:'DE',label:'Deutschland'}]}};
 assert.equal(Persons.model(published).groups('rapporteurs')[0].label,'R');
 assert.equal(Persons.model(published).groups('referring_countries')[0].label,'Deutschland');
 assert.equal(Persons.model(published).subjectRows('rapporteurs','r')[0].label,'X');
});
test('persons bootstraps without legacy data, navigation sorts and clears role filters',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),elements=new Map(),rendered=[];
 const element=id=>{if(!elements.has(id))elements.set(id,{hidden:false,innerHTML:'',textContent:''});return elements.get(id);};
 const location={hash:'#page=personen&nCourt=EuGH&nGroup=rapporteurs&nActor=r'};
 const context=vm.createContext({Persons,Participation:require('../public/beteiligung.js'),loadParticipationData:async()=>null,URLSearchParams,location,
 document:{getElementById:element,title:''},history:{replaceState:(_a,_b,url)=>location.hash=url},window:{addEventListener:()=>{}},console:{error:()=>{}},fetch:async()=>{throw Error('unavailable');},renderPersons:state=>rendered.push({...state})});
 vm.runInContext(fs.readFileSync(require.resolve('../public/discovery.js'),'utf8'),context);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(rendered[0].nActor,'r');assert.equal(element('personen').hidden,false);assert.equal(element('content').hidden,false);assert.equal(element('status').hidden,true);
 const navLabels=()=>[...element('nav').innerHTML.matchAll(/>([^<]+)<\/a>/g)].map(m=>m[1]);
 assert.equal(navLabels()[0],'Überblick');assert.equal(navLabels().at(-1),'Korpus & Methodik');assert.deepEqual(navLabels().slice(1,-1),navLabels().slice(1,-1).sort((a,b)=>a.localeCompare(b,'de')));
 vm.runInContext('showPassages=true;navigation()',context);assert.ok(navLabels().includes('Textstellen'));assert.equal(navLabels().at(-1),'Korpus & Methodik');assert.deepEqual(navLabels().slice(1,-1),navLabels().slice(1,-1).sort((a,b)=>a.localeCompare(b,'de')));
 vm.runInContext("change({nActor:'s'})",context);assert.equal(rendered.at(-1).nActor,'s');
 vm.runInContext("change({page:'jahre'})",context);const params=new URLSearchParams(location.hash.slice(1));for(const key of Persons.keys)assert.equal(params.has(key),false);assert.equal(element('personen').hidden,true);
});
test('all people remain individual and ordered by first and last observed year',()=>{
 const rows=Array.from({length:12},(_,i)=>({id:'p'+i,label:'Person '+i,years:{[2000+i]:i+1},count:i+1})).reverse();
 const series=Persons.series('rapporteurs',rows);
 assert.equal(series.length,12);assert.deepEqual(series.map(s=>s.id),Array.from({length:12},(_,i)=>'p'+i));
 assert.ok(series.every(s=>s.id&&s.color));
 const tied=[{id:'b',label:'B',years:{2000:1,2002:1}},{id:'a',label:'A',years:{2000:1,2001:1}}];
 assert.deepEqual(Persons.temporal(tied).map(r=>r.id),['a','b']);
});
test('year legend excludes inactive people and ranks actual annual counts',()=>{
 const rows=[{id:'old',label:'Old',years:{1990:12}},{id:'a',label:'A',years:{2020:2}},{id:'b',label:'B',years:{2020:4}}];
 assert.deepEqual(Persons.activeYear(rows,'2020').map(r=>r.id),['b','a']);
 assert.deepEqual(Persons.activeYear(rows,'2000'),[]);
 assert.equal(Persons.series('advocates_general',rows)[0].color,Persons.series('advocates_general',rows.slice(0,1))[0].color);
 assert.equal(Persons.color('rapporteurs','a'),Persons.color('rapporteurs','a'));
});
test('reverse subject ranking deduplicates people and uses known-role judgments',()=>{
 const report={registries:{advocates_general:[{id:'a',label:'A',nationality:'DE'},{id:'b',label:'B'}]},documents:[
 {date:'2020-01-01',court:'EuGH',subjects:['x'],advocates_general:['a','a','b']},
 {date:'2020-02-01',court:'EuGH',subjects:['x'],advocates_general:['a']},
 {date:'2020-03-01',court:'EuGH',subjects:['x'],advocates_general:[]},
 {date:'2020-01-01',court:'EuG',subjects:['x'],advocates_general:['b']},
 {date:'2010-01-01',court:'EuGH',subjects:['x'],advocates_general:['b']},
 {date:'2020-01-01',court:'EuGH',subjects:['y'],advocates_general:['b']}]};
 const state={nCourt:'EuGH',nFrom:'2020',nTo:'2020',nSubject:'y'};
 const result=Persons.subjectPeople(report,state,'x','advocates_general');
 assert.equal(result.total,3);assert.equal(result.covered,2);assert.equal(result.missing,1);
 assert.deepEqual(result.rows.map(r=>[r.id,r.count]),[['a',2],['b',1]]);
 assert.equal(result.rows[0].nationality,'DE');
 assert.equal(Persons.subjectPeople(report,state,'none','advocates_general').rows.length,0);
 assert.equal(Persons.subjectPeople(report,state,'x','rapporteurs').covered,0);
 assert.equal(state.nSubject,'y');
});
