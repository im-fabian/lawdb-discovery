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
 const context=vm.createContext({Persons,Participation:require('../public/beteiligung.js'),URLSearchParams,location,
 document:{getElementById:element,title:''},history:{replaceState:(_a,_b,url)=>location.hash=url},window:{addEventListener:()=>{}},console:{error:()=>{}},fetch:async()=>{throw Error('unavailable');},renderPersons:state=>rendered.push({...state})});
 vm.runInContext(fs.readFileSync(require.resolve('../public/discovery.js'),'utf8'),context);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(rendered[0].nActor,'r');assert.equal(element('personen').hidden,false);assert.equal(element('content').hidden,false);assert.equal(element('status').hidden,true);
 const navLabels=()=>[...element('nav').innerHTML.matchAll(/>([^<]+)<\/a>/g)].map(m=>m[1]);
 assert.equal(navLabels()[0],'Überblick');assert.deepEqual(navLabels().slice(1),navLabels().slice(1).sort((a,b)=>a.localeCompare(b,'de')));
 vm.runInContext('showPassages=true;navigation()',context);assert.ok(navLabels().includes('Textstellen'));assert.deepEqual(navLabels().slice(1),navLabels().slice(1).sort((a,b)=>a.localeCompare(b,'de')));
 vm.runInContext("change({nActor:'s'})",context);assert.equal(rendered.at(-1).nActor,'s');
 vm.runInContext("change({page:'jahre'})",context);const params=new URLSearchParams(location.hash.slice(1));for(const key of Persons.keys)assert.equal(params.has(key),false);assert.equal(element('personen').hidden,true);
});
