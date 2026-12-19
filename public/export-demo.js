'use strict';
(async()=>{
 const status=document.getElementById('demoStatus');let db,series;
 try{
  const response=await fetch('data/latest.json',{cache:'no-cache'});if(!response.ok)throw new Error('Keine veröffentlichten Daten');
  db=await response.json();series=db.series.find(r=>r.court==='EuGH'&&r.label==='nach ständiger rechtsprechung'&&!r.subject)||db.series.find(r=>r.court==='EuGH'&&r.type==='Formulierung'&&!r.subject);
  if(!series)throw new Error('Keine passende Zeitreihe');status.textContent='Vorschau mit veröffentlichten Daten · Datenstand '+db.asof;
 }catch{
  db={asof:'2026-12-18',quarters:['2023 Q1','2023 Q2','2023 Q3','2023 Q4','2024 Q1','2024 Q2','2024 Q3','2024 Q4','2025 Q1','2025 Q2','2025 Q3','2025 Q4']};
  series={court:'EuGH',type:'Formulierung · DEMO – illustrative Daten',label:'nach ständiger rechtsprechung',quarters:[[100,95,32],[100,96,35],[100,94,36],[100,95,39],[100,72,31],[100,96,43],[100,98,48],[100,94,49],[100,97,53],[100,96,56],[100,98,61],[100,95,64]],signals:[{index:6}]};
  status.textContent='Layoutdemo mit illustrativen Daten. Diese Zahlen sind keine empirischen Ergebnisse; echte Daten werden automatisch verwendet, sobald data/latest.json veröffentlicht ist.';
 }
 document.getElementById('preview').innerHTML=LawDBChartExport.figure(series,db).svg;
 for(const format of ['svg','png']){const button=document.getElementById(format);button.disabled=false;button.onclick=async()=>{button.disabled=true;try{await LawDBChartExport.download(series,db,series.signals||[],format)}catch(error){status.textContent='Export fehlgeschlagen: '+error.message}finally{button.disabled=false}}}
})().catch(error=>{document.getElementById('demoStatus').textContent='Vorschau konnte nicht geladen werden: '+error.message});
