'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {figure,download}=require('../public/chart-export.js');
const db={asof:'2026-12-18',quarters:['2020 Q1','2020 Q2','2020 Q3','2020 Q4','2021 Q1']};
const series={court:'EuGH',type:'Formulierung',subject:'A & B',label:'Recht <Pflicht> & "Schutz"',quarters:[[10,10,1],[10,7,2],[10,0,0],[10,10,8],[10,10,9]],signals:[{index:3}],stats:[999,999,999]};
function parse(svg){const r=spawnSync('python3',['-c','import sys,xml.etree.ElementTree as E;E.fromstring(sys.stdin.read())'],{input:svg,encoding:'utf8'});assert.equal(r.status,0,r.stderr);}
test('standalone XML preserves labels, actual aggregate, source and print size',()=>{const {svg,width,height}=figure(series,db);parse(svg);assert.equal(width,1000);assert.ok(height>500);for(const text of ['180mm','EuGH','Formulierung','A &amp; B','Recht &lt;Pflicht&gt; &amp; &quot;Schutz&quot;','Gesamtanteil','54,1 %','37','2026-12-18','2020 Q1 – 2021 Q1','Quelle: LawDB Discovery','Unter 80 % Abdeckung'])assert.ok(svg.includes(text),text);assert.ok(!/quarterGuide|quarterBar|quarterPoint|Voriges Quartal/.test(svg));assert.ok(!/<(?:script|foreignObject|image)\b/.test(svg));});
test('missing denominator creates separate paths; coverage is behind grid and signals align with points',()=>{const {svg}=figure(series,db);const line=svg.match(/<path d="([^"]*)" fill="none" stroke="#006b60"/)[1];assert.equal((line.match(/M/g)||[]).length,2);assert.equal((svg.match(/<circle /g)||[]).length,4);const bands=[...svg.matchAll(/<rect x="([^"]+)"[^>]*fill="#f9e5cf"/g)];assert.equal(bands.length,3);assert.ok(svg.indexOf(bands[0][0])<svg.indexOf('stroke="#d4dad7"'));const point=[...svg.matchAll(/<circle cx="([^"]+)"/g)][2][1];assert.ok(svg.includes('<path d="M'+point+' '));assert.equal((svg.match(/stroke-dasharray="5 4"/g)||[]).length,2);});
test('explicit signal selection and no data are handled',()=>{assert.equal((figure(series,db,[]).svg.match(/stroke-dasharray="5 4"/g)||[]).length,1);assert.throws(()=>figure({...series,quarters:[[0,0,0]]},{...db,quarters:['2020 Q1']}),/Keine Quartalsdaten/);parse(figure({...series,quarters:[[10,0,0]]},{...db,quarters:['2020 Q1']}).svg);});
test('long headings grow height and retain escaped text',()=>{const long=figure({...series,label:'Wort '.repeat(50),subject:'Rechtsgebiet '.repeat(20)},db);assert.ok(long.height>figure(series,db).height);parse(long.svg);});
test('metadata series uses the correct denominator label',()=>{assert.ok(figure({...series,type:'Rechtsgebiet'},db).svg.includes('Urteile mit Rechtsgebiet'));});
test('PNG download produces 300 dpi pHYs with valid CRC and paper pixel dimensions',async()=>{const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');let saved,canvas;const old={document:global.document,Image:global.Image,setTimeout:global.setTimeout};global.setTimeout=fn=>{fn()};global.Image=class{set src(v){queueMicrotask(()=>this.onload())}};global.document={body:{append(){}},createElement(tag){if(tag==='canvas')return canvas={getContext(){return {fillRect(){},drawImage(){}}},toBlob(cb){cb(new Blob([png],{type:'image/png'}))}};return {set href(value){this.url=value},set download(value){this.name=value},click(){saved={url:this.url,name:this.name}},remove(){}}}};const orig=URL.createObjectURL,revoke=URL.revokeObjectURL;URL.createObjectURL=blob=>{if(blob.type==='image/png')saved={blob};return 'blob:test'};URL.revokeObjectURL=()=>{};let result;global.document.createElement=((fn)=>function(tag){const el=fn(tag);if(tag==='a')el.click=function(){result={...saved,name:this.name}};return el})(global.document.createElement);try{await download(series,db,series.signals,'png');assert.equal(canvas.width,2126);assert.equal(canvas.height,Math.round(2126*figure(series,db).height/1000));assert.match(result.name,/\.png$/);const bytes=Buffer.from(await result.blob.arrayBuffer());assert.equal(bytes.toString('ascii',37,41),'pHYs');assert.equal(bytes.readUInt32BE(41),11811);assert.equal(bytes.readUInt32BE(45),11811);assert.equal(bytes[49],1);let crc=0xffffffff;for(const b of bytes.subarray(37,50)){crc^=b;for(let k=0;k<8;k++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1}assert.equal(bytes.readUInt32BE(50),(crc^0xffffffff)>>>0);assert.deepEqual(bytes.subarray(54),png.subarray(33));}finally{Object.assign(global,old);URL.createObjectURL=orig;URL.revokeObjectURL=revoke;}});
test('barFigure creates valid standalone landscape SVG with escaped labels and legend only when mixed',()=>{
 const {barFigure}=require('../public/chart-export.js');
 const mixed=barFigure({title:'Beteiligungen je Akteur',subtitle:'EuGH · Alle Urteile',stats:[{label:'Verfahren mit Beteiligung',value:'2'}],rows:[{label:'Deutschland & Co.',kind:'government',count:10,rate:'50 %'},{label:'Europäische Kommission',kind:'eu_institution',count:18,rate:'90 %'}],footnotes:['Quelle: LawDB Discovery']});
 parse(mixed.svg);
 assert.ok(mixed.width>mixed.height,'expected landscape orientation');
 assert.ok(mixed.svg.includes('270mm'));
 assert.ok(mixed.svg.includes('Deutschland &amp; Co.'));
 assert.ok(mixed.svg.includes('Regierung / Mitgliedstaat'));
 assert.ok(mixed.svg.includes('EU-Organ / -Einrichtung'));
 const govOnly=barFigure({title:'Beteiligungen je Mitgliedstaat',subtitle:'EuGH',rows:[{label:'Deutschland',kind:'government',count:10,rate:'50 %'}]});
 parse(govOnly.svg);
 assert.ok(govOnly.width>govOnly.height);
 assert.ok(!govOnly.svg.includes('EU-Organ / -Einrichtung'));
 const dist=barFigure({title:'Verfahren nach Anzahl der Beteiligten',subtitle:'EuGH',rows:[{label:'1',kind:'government',count:10},{label:'2',kind:'government',count:5}],horizontalLabels:true,xAxisLabel:'Anzahl der Mitgliedstaaten je Verfahren'});
 parse(dist.svg);
 assert.ok(dist.svg.includes('Anzahl der Mitgliedstaaten je Verfahren'));
 assert.ok(!dist.svg.includes('rotate(-42'));
 assert.throws(()=>barFigure({title:'Leer',rows:[]}),/Keine Daten/);
});
test('yearFigure creates valid standalone SVG for lines with gaps, dashed overflow and stacked bars',()=>{
 const {yearFigure}=require('../public/chart-export.js');
 const lines=yearFigure({
  title:'Themen im Zeitverlauf',
  subtitle:'Beide Gerichte · Anteil in % · 2020 – 2023',
  mode:'lines',
  years:[2020,2021,2022,2023],
  percent:true,
  partial:true,
  endYear:2023,
  series:[
   {n:'Schutz & Daten',k:'Rechtsgebiet',color:'#006b60',values:[10,null,15,20]},
   ...Array.from({length:8},(_,i)=>({n:'Thema '+i,k:'Thema',color:'#5751ad',values:[1,2,3,4]}))
  ],
  footnotes:['* 2023 ist unvollständig.','Quelle: LawDB Discovery']
 });
 parse(lines.svg);
 assert.ok(lines.svg.includes('180mm'));
 assert.ok(lines.svg.includes('Themen im Zeitverlauf'));
 assert.ok(lines.svg.includes('Schutz &amp; Daten (Rechtsgebiet)'));
 assert.ok(lines.svg.includes('2023*'));
 assert.ok(lines.svg.includes('stroke-dasharray="6 3"'));
 const firstLine=lines.svg.match(/<path d="([^"]*)" fill="none" stroke="#006b60"/)[1];
 assert.equal((firstLine.match(/M/g)||[]).length,2);
 const bars=yearFigure({
  title:'Alle Urteile',
  subtitle:'Beide Gerichte · 100 Urteile · 2020 – 2021',
  mode:'bars',
  years:[2020,2021],
  percent:false,
  series:[{n:'EuGH',color:'#006b60',values:[20,30]},{n:'EuG',color:'#b44b20',values:[25,25]}],
  footnotes:['Quelle: LawDB Discovery']
 });
 parse(bars.svg);
 assert.ok(bars.svg.includes('<rect '));
 assert.ok(bars.svg.includes('Alle Urteile'));
 assert.throws(()=>yearFigure({title:'Leer',years:[],series:[]}),/Keine Jahresdaten/);
});
