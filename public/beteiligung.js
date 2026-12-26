'use strict';
/* Counts use judgments with analysable German source texts, never inferred nonparticipation. */
const Participation = (()=>{
 const keys=['bView','bCourt','bActor','bSubject','bFrom','bTo','bScope','bKind','bReferral','bQuery','bCountry','bDoc','bPage','bSort'];
 const formatRate=(a,b)=>!b?'–':a>0&&100*a/b<0.1?'<0,1 %':(100*a/b).toLocaleString('de-DE',{maximumFractionDigits:1})+' %';
 const unique=a=>[...new Set(a||[])];
 const member=(a,date)=>!!a.eu_from&&date>=a.eu_from&&(!a.eu_to||date<a.eu_to);
 const eligible=d=>d.status==='analysed';
 const inKind=(a,kind)=>kind==='governments'?a?.kind==='government':kind==='institutions'?!!a&&a.kind!=='government':!!a;
 function model(data,state={}){
  const registry=new Map(data.actors.map(a=>[a.id,a]));
  const scope=state.bScope!=='all';
  const kind=['governments','institutions'].includes(state.bKind)?state.bKind:'all';
  const referral=state.bReferral==='with_origin';
  const gov=(id,date)=>{const a=registry.get(id);return a?.kind==='government'&&(!scope||member(a,date));};
  const activeActor=(id,date)=>{const a=registry.get(id);return inKind(a,kind)&&(a.kind!=='government'||!scope||member(a,date));};
  const docs=data.documents.filter(d=>(!state.bCourt||d.court===state.bCourt)&&(!state.bFrom||d.date.slice(0,4)>=state.bFrom)&&(!state.bTo||d.date.slice(0,4)<=state.bTo)&&(!state.bSubject||(d.subjects||[]).includes(state.bSubject))&&(!referral||(d.referring_countries||[]).length>0));
  const usable=docs.filter(eligible), actor=registry.get(state.bActor);
  const base=actor?usable.filter(d=>actor.kind!=='government'||!scope||member(actor,d.date)):[];
  const has=(d,id)=>(d.actors||[]).includes(id);
  const participatedDocs=usable.filter(d=>unique(d.actors).some(id=>activeActor(id,d.date)));
  const countMap=new Map();
  for(const d of usable){const c=unique(d.actors).filter(id=>activeActor(id,d.date)).length;if(c>0)countMap.set(c,(countMap.get(c)||0)+1);}
  const distribution=[];
  if(countMap.size){const maxP=Math.max(...countMap.keys());for(let p=1;p<=maxP;p++)distribution.push({participants:p,count:countMap.get(p)||0});}
  const rank=usable.map(d=>({...d,count:unique(d.actors).filter(id=>gov(id,d.date)).length})).filter(d=>d.count).sort((a,b)=>b.count-a.count||b.date.localeCompare(a.date)||String(a.id).localeCompare(String(b.id)));
  const actors=data.actors.map(a=>{
   const den=usable.filter(d=>a.kind!=='government'||!scope||member(a,d.date));
   return {...a,count:den.filter(d=>has(d,a.id)).length,denominator:den.length};
  }).filter(a=>inKind(a,kind)&&(a.kind==='eu_institution'||(a.kind==='government'?a.denominator>0:a.count>0))).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'de'));
  const grouped=(values)=>{
   const groups=new Map();
   for(const d of base)for(const key of unique(values(d))){const g=groups.get(key)||{key,count:0,denominator:0};g.denominator++;if(has(d,actor.id))g.count++;groups.set(key,g);}
   return [...groups.values()].sort((a,b)=>b.count-a.count||a.key.localeCompare(b.key));
  };
  const subject=grouped(d=>d.subjects?.length?d.subjects:['__unknown']);
  const origins=grouped(d=>d.referring_countries?.length?d.referring_countries:['__unknown']).filter(g=>state.bCountry!=='own'||g.key===actor?.country_code).filter(g=>state.bCountry!=='other'||(g.key!=='__unknown'&&g.key!==actor?.country_code));
  if(state.bSort==='rate')for(const list of [subject,origins])list.sort((a,b)=>(b.denominator?b.count/b.denominator:0)-(a.denominator?a.count/a.denominator:0)||b.count-a.count);
  const years=grouped(d=>[d.date.slice(0,4)]).sort((a,b)=>a.key.localeCompare(b.key));
  return {docs,usable,rank,actors,subject,origins,years,actor,registry,base,participatedDocs,participatedCount:participatedDocs.length,distribution,actorKind:kind};
 }
 const csvCell=value=>'"'+String(value??'').replace(/^[\s]*[=+\-@]|^[\t\r\n]/,"'$&").replaceAll('"','""')+'"';
 const csv=rows=>'\ufeff'+rows.map(r=>r.map(csvCell).join(';')).join('\r\n');
 return {keys,member,eligible,inKind,model,csv,formatRate};
})();
if(typeof module!=='undefined')module.exports=Participation;

let participationData, participationPromise, participationRender=0;
const participationDetails=new Map();
function buildMethodModalHtml(data,escape){
 /* DOKU-SYNC: Inhalte müssen bei Änderungen in discovery/observations.py,
    discovery/observations_full.py, discovery/clean.py oder discovery/export.py
    hier aktualisiert werden. */
 const infoIcon='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10" cy="10" r="8"/><path d="M10 9v5M10 6.2h.01" stroke-linecap="round"/></svg>';
 const btn='<div class="bInfoRow"><button type="button" class="bInfoBtn" id="bMethodOpen" aria-haspopup="dialog" aria-controls="bMethodModal">'+infoIcon+'<span>Wie werden diese Daten ermittelt?</span></button></div>';
 const extractor=escape(data.extractor||'observations-de-10');
 const asof=escape(data.asof||'–');
 const instRows=[
  ['institution:COM','Europäische Kommission',String.raw`\b(?:(?:EWG|EG)[ -‑–]kommission|europäischen?\s+kommission|(?:der|die)\s+kommission(?=\s*[,;]|\s+(?:und|sowie)\s+|\s+hat\s+erklärungen|$)|kommission\s+der\.?\s+(?:EWG|EG|europäischen\.?\s+(?:gem(?:e)?inschaft(?:en)?|wirtschaftsgemeinschaft)))\b`],
  ['institution:EP','Europäisches Parlament',String.raw`\beuropäischen?\s+parlament(?:s)?\b`],
  ['institution:EUCO','Europäischer Rat',String.raw`\beuropäischen?\s+rat(?:s|es)?\b`],
  ['institution:COUNCIL','Rat der Europäischen Union',String.raw`\brat(?:s|es)?\s+der\s+europäischen\s+(?:union|gemeinschaften|wirtschaftsgemeinschaft)\b`],
  ['institution:ECB','Europäische Zentralbank',String.raw`\beuropäischen?\s+zentralbank\b`],
  ['institution:ECA','Europäischer Rechnungshof',String.raw`\b(?:europäischen?\s+rechnungshof(?:s|es)?|rechnungshof(?:s|es)?\s+der\s+europäischen\s+(?:union|gemeinschaften))\b`],
  ['institution:CJEU','Gerichtshof der Europäischen Union',String.raw`\bgerichtshof(?:s|es)?\s+der\s+europäischen\s+(?:union|gemeinschaften)\b`],
  ['body:FRA','Agentur der Europäischen Union für Grundrechte',String.raw`\bagentur\s+der\s+europäischen\s+union\s+für\s+grundrechte\b`],
  ['body:EMA','Europäische Arzneimittel-Agentur',String.raw`\beuropäischen?\s+arzneimittel[ -‑–]agentur\b`],
  ['body:EASA','Europäische Agentur für Flugsicherheit',String.raw`\beuropäischen?\s+agentur\s+für\s+flugsicherheit\b`],
  ['body:EDPS','Europäischer Datenschutzbeauftragter',String.raw`\beuropäischen?\s+datenschutzbeauftragten\b`],
  ['body:ENISA','ENISA',String.raw`\b(?:agentur\s+der\s+europäischen\s+union\s+für\s+cybersicherheit|ENISA)\b`],
  ['body:ESA','EFTA-Überwachungsbehörde',String.raw`\b(?:EFTA[ -‑–]überwachungsbehörde|überwachungsbehörde\s+der\s+EFTA)\b`]
 ].map(([id,label,rx])=>'<tr><td><strong>'+escape(label)+'</strong><br><code>'+escape(id)+'</code></td><td><code>'+escape(rx)+'</code></td></tr>').join('');
 const modal='<dialog id="bMethodModal" class="bModal" aria-labelledby="bMethodModalTitle">'+
  '<div class="bModalHead"><div><span class="tag">Methodik &amp; Datenquelle</span><h2 id="bMethodModalTitle">Wie werden diese Daten ermittelt?</h2></div><button type="button" class="bModalClose" id="bMethodClose" aria-label="Dialog schließen">Schließen ×</button></div>'+
  '<div class="bModalBody">'+
   '<p class="bModalLead">Diese Seite kombiniert <strong>direkt aus InfoCuria / LawDB übernommene Urteilsmetadaten</strong> mit <strong>regelbasiert aus den deutschen Urteilstexten ermittelten Beteiligungen</strong> (Erklärungen von Regierungen, EU-Organen, Agenturen und der EFTA-Überwachungsbehörde). Datenstand: <strong>'+asof+'</strong> · Extraktor: <code>'+extractor+'</code>. Jedes Urteil (einschließlich verbundener Rechtssachen mit gemeinsamem Urteil) zählt genau einmal.</p>'+
   '<h3>1. Daten direkt aus InfoCuria / LawDB</h3>'+
   '<p>Folgende Felder stammen ohne inhaltliche Veränderung aus der Datenbank (Snapshot bis zum Stichtag <code>--through</code>, Filter in <code>discovery/export.py</code>):</p>'+
   '<ul>'+
    '<li><strong>Gericht:</strong> <code>courts.slug IN (\'eugh\', \'eug\')</code> → angezeigt als EuGH bzw. EuG.</li>'+
    '<li><strong>Entscheidungstyp-Filter:</strong> <code>decision_type IN (\'ARRET\', \'ARRET_DR\', \'ARRET_NP\', \'ARRET_EXT\', \'JUDG\', \'JUDGMENT\')</code>. Verweise (z.&nbsp;B. <code>ARRET_REF</code>) und Beschlüsse sind dadurch ausgeschlossen.</li>'+
    '<li><strong>Entscheidungsdatum, ECLI / CELEX und Aktenzeichen:</strong> <code>decision_date &lt;= Stichtag</code>; Aktenzeichen verbundener Rechtssachen werden kommagetrennt zusammengeführt.</li>'+
    '<li><strong>Rechtsgebiete:</strong> Amtliche Codes und deutsche Bezeichnungen (<code>subject_matter_codes</code>, <code>subject_matter_labels</code>).</li>'+
    '<li><strong>Vorlagestaat:</strong> <code>referring_country_code</code>. Fehlt diese Angabe in der Quelle, bleibt die Herkunft „unbekannt“.</li>'+
    '<li><strong>Deutscher Volltext:</strong> <code>decision_expressions</code> mit <code>language=\'de\'</code> und <code>variant=\'full_text\'</code> (dient nur zur internen Auswertung; veröffentlicht werden ausschließlich die erkannten Belegstellen, keine Volltexte).</li>'+
   '</ul>'+
   '<h3>2. Vorprüfung &amp; Ausschlussfilter (<code>discovery/observations_full.py</code>)</h3>'+
   '<p>Vor der Textanalyse prüft <code>quality()</code> jeden Datensatz. Nur Urteile mit dem Status <code>analysed</code> gehen in die Beteiligungserkennung ein:</p>'+
   '<ul>'+
    '<li><strong><code>missing</code>:</strong> Kein Text vorhanden oder nur Leerzeichen.</li>'+
    '<li><strong><code>reference</code>:</strong> Platzhalter-/Verweistext ohne Urteilsinhalt (exakt <code>urteil</code>, <code>tenor</code> oder <code>auszug</code> oder beginnend mit <code>Der vollständige Wortlaut eines für die</code>).</li>'+
    '<li><strong><code>dense</code>:</strong> Komprimierter bzw. OCR-fehlerhafter Text mit mindestens 100 Zeichen und weniger als 1&nbsp;% Leerzeichen (<code>raw.count(\' \')*100 &lt; len(raw)</code>).</li>'+
    '<li><strong><code>source_conflict</code>:</strong>'+
     '<ul>'+
      '<li>Das ECLI-Jahr weicht vom Entscheidungsjahr ab: <code>^ECLI:EU:[CTF]:(\\d{4}):\\d+$</code></li>'+
      '<li>Eine abweichende ECLI steht in den ersten 1.200 Zeichen als Dokumentüberschrift: <code>(?im)^\\s*ECLI:\\s*(EU:[CTF]:\\d{4}:\\d+)\\s*$</code></li>'+
      '<li>Manuell gesperrte Einzelfälle (<code>QUARANTINE</code>, per SHA-256-Prüfsumme des Rohtexts abgesichert): <code>ECLI:EU:C:1984:331</code> (angehängter Generalanwaltstext) und <code>ECLI:EU:C:2007:648</code> (Textdatum weicht von Urteilsidentität ab).</li>'+
     '</ul>'+
    '</li>'+
   '</ul>'+
   '<h3>3. Textbereinigung (<code>discovery/clean.py</code>)</h3>'+
   '<p><code>clean_text()</code> entfernt HTML-Struktur (Block-Tags werden zu Zeilenumbrüchen; <code>head</code>, <code>style</code>, <code>script</code> entfallen), normalisiert nach Unicode NFC, löscht unsichtbare Zeichen (<code>\\u200b</code>, <code>\\u2060</code>, <code>\\ufeff</code>, <code>\\x00</code>) sowie weiche Trennstriche (<code>\\xad</code>) und entfernt reine Layout-/Metadatenzeilen (z.&nbsp;B. Trennlinien, Seitenzahlen, <code>EUR-Lex</code>-Köpfe, URLs, Kopfzeilen wie <code>URTEIL VOM …</code> und alleinstehende ECLI-Zeilen). Originalschreibweise und Randnummern bleiben erhalten, damit jede Belegposition exakt im Text verortbar ist.</p>'+
   '<h3>4. Ermittlung der Beteiligungen: Abschnittserkennung (<code>discovery/observations.py</code>)</h3>'+
   '<p>Eine Beteiligung wird <strong>nicht</strong> aus dem gesamten Urteilstext erraten, sondern ausschließlich aus zwei streng abgegrenzten formalen Textbereichen mit dem Flag <code>re.I</code> (Groß-/Kleinschreibung ignoriert) extrahiert:</p>'+
   '<h4>Regel A · Erklärungsliste im Rubrum (<code>preamble-list</code>)</h4>'+
   '<p>Der Suchbereich endet vor Beginn der Entscheidungsgründe — gesucht wird zuerst nach <code>\\bfolgendes\\s+urteil\\b</code>, hilfsweise nach <code>(?m)^\\s*\\[Rn\\.\\s*1\\]</code> oder <code>(?im)^\\s*(?:#{1,6}\\s+)?(?:tatbestand|entscheidungsgründe)\\s*(?:\\{#[^}]+\\})?\\s*$</code>. Auch wiederholte Listen (z.&nbsp;B. nach Wiedereröffnung) werden erfasst.</p>'+
   '<pre>START = r\'\\b(?:unter\\s+berücksichtigung|nach\\s+anhörung)\\s+der\\s+(?:(?:schriftlichen|mündlichen)\\s+)?erklärungen\\b|\\bbeteiligte,\\s*die\\s+erklärungen\\s+abgegeben\\s+haben\\s*:\'\nSTOP  = r\'\\b(?:nach\\s+anhörung|aufgrund\\s+des\\s+(?:beschlusses|sitzungsberichts)|folgendes\\s+urteil|unter\\s+berücksichtigung\\s+der)\\b\'</pre>'+
   '<p>Einzelne Einträge werden an Aufzählungszeichen, Semikolons oder bestimmten Zeilenumbrüchen getrennt (nicht an normalen Kommas innerhalb von Namen/Titeln):</p>'+
   '<pre>divider = r\'(?:^|(?&lt;=\\s))[–—−‑•·-]\\s+|;\\s*|\\n(?=(?:der|des|von|Irlands|Irland|dem)\\s)\'</pre>'+
   '<p>Anschließend werden Vertreterangaben abgeschnitten (<code>re.split(r\',?\\s+vertreten\\s+durch\\b\', evidence, flags=re.I)[0]</code>), damit Nationalitäten von Bevollmächtigten niemals als Regierungsbeteiligung zählen. Der bekannte Silbentrennungsfehler <code>(?i)\\b(spani|iri)\\s+(schen)\\b</code> wird zu <code>\\1\\2</code> normalisiert. Enthält ein Eintrag mehr als einmal <code>vertreten durch</code>, wird eine Prüfwarnung erzeugt.</p>'+
   '<h4>Regel B · Historische Kostenentscheidung (<code>costs-explicit</code>)</h4>'+
   '<p>Nur Kostenüberschriften in der <strong>zweiten Texthälfte</strong> (<code>heading.start() &gt;= len(text)//2</code>) werden berücksichtigt. Der Abschnitt endet bei <code>tenor</code> oder <code>aus diesen gründen</code> (maximal 6.000 Zeichen).</p>'+
   '<pre>COST_HEAD = r\'(?im)^\\s*(?:#{1,6}\\s+)?(?:(?:\\[Rn\\.\\s*\\d+\\]|\\d+)[ .]*)?(?:kosten(?:entscheidung)?|zu den kosten)(?:\\s*:?(?:\\s*\\{#[^}\\n]+\\})?\\s*$|(?=\\s+KOSTEN\\b))\'</pre>'+
   '<p>Der Text wird satzweise geprüft (<code>[^.]+(?:\\.|$)</code>). Ein Satz wird nur gewertet, wenn er <code>\\berklärungen\\b</code> <strong>und</strong> <code>\\b(?:eingereicht|abgegeben)\\b</code> enthält, <strong>keine</strong> Verneinung und <strong>keinen</strong> Bezug auf ein anderes Verfahren aufweist, und zusätzlich entweder eine Erstattungsformel oder die direkte Feststellungsformel trifft:</p>'+
   '<pre>direct        = r\'^\\s*(?:KOSTEN\\s+)?(?:\\[Rn\\.\\s*\\d+\\]\\s*|\\d+\\s+)?DIE\\s+REGIERUNG\\b[^.]{0,900}\\bHABEN\\s+VOR\\s+DEM\\s+GERICHTSHOF\\s+ERKLÄRUNGEN\\s+ABGEGEBEN\\s*\\.?\\s*$\'\nreimbursement = r\'(?:erstatt|ersatz)\'\nforeign       = r\'\\b(?:ander(?:en|es|em)\\s+(?:urteils?|verfahrens?)|damaligen\\s+verfahren|früheren\\s+(?:urteil|verfahren))\\b\'\nnegation      = r\'\\bkeine(?:rlei)?\\s+(?:schriftlichen\\s+)?erklärungen\\b\'</pre>'+
   '<h3>5. Akteurs-Erkennung (alle RegEx-Muster)</h3>'+
   '<p>Jeder segmentierte Eintrag (<code>actor_text</code>) wird mit <code>re.I</code> gegen <code>PATTERNS</code> in <code>discovery/observations.py</code> abgeglichen. Die Prüfung umfasst 33 Staaten (EU-27, GB, NO, IS, LI, CH, TR), 7 EU-Organe, 5 EU-Agenturen/Stellen sowie die EFTA-Überwachungsbehörde. Regionalregierungen (z.&nbsp;B. flämische Regierung) werden bewusst <strong>nicht</strong> als Nationalstaat gezählt, lösen aber eine Prüfwarnung aus.</p>'+
   '<h4>Grundmuster für Regierungen (<code>government:&lt;ISO&gt;</code>)</h4>'+
   '<pre>pat = rf\'\\b(?:{adj}(?:e|en|er)(?:\\s+regierung|(?=\\s+und\\s+(?:der\\s+)?[a-zäöü]+\\s+regierung))|regierung\\s+(?:(?:des|der|von)\\s+)?(?:republik\\s+|königreichs?\\s+)?{noun})\\b\'</pre>'+
   '<details><summary>Staatsnamen-Sonderregeln, Tippfehler-Varianten &amp; Zusatzregeln in Kostensätzen</summary>'+
    '<ul>'+
     '<li><strong>DE:</strong> <code>(?:bundesrepublik\\s+)?deutschland</code> sowie <code>\\b(?:bundesregierung|bundesrepublik\\s+deutschland)\\b</code></li>'+
     '<li><strong>GB:</strong> <code>vereinigten\\s+königreichs(?:\\s+großbritannien\\s+und\\s+nordirland)?</code>, <code>\\bregierung\\s+des\\s+vereinigte(?:n|s)\\s+königs?reichs\\b</code> und Alleinstellung <code>\\b{noun}\\b</code></li>'+
     '<li><strong>IE:</strong> zusätzlich Alleinstellung <code>\\b{noun}\\b</code> (Irland steht in Listen oft ohne „Regierung“)</li>'+
     '<li><strong>SK:</strong> <code>(?:slowakischen\\s+republik|slowakei)</code> sowie <code>\\bslowakisch(?:e|en|er)\\s+republik\\b</code></li>'+
     '<li><strong>GR:</strong> <code>(?:(?:hellenischen|griechischen)\\s+republik|griechenland)</code> sowie <code>\\bhellenisch(?:e|en|er)\\s+regierung\\b</code></li>'+
     '<li><strong>CH:</strong> <code>\\bschweizerisch(?:e|en|er)\\s+eidgenossenschaft\\b</code> sowie <code>\\bschweizer\\s+regierung\\b</code></li>'+
     '<li><strong>BE:</strong> <code>\\bkönigreichs?\\s+belgien\\b</code> · <strong>CY:</strong> <code>\\bzypriotisch(?:e|en|er)\\s+regierung\\b</code></li>'+
     '<li><strong>HU:</strong> <code>\\bungarischem\\s+regierung\\b</code> · <strong>FR:</strong> <code>\\bfranzösich(?:e|en|er)\\s+regierung\\b</code> (beide fangen historische Tippfehler ab)</li>'+
     '<li><strong>Weitere <code>noun</code>-Erweiterungen:</strong> NL (<code>(?:königreichs\\s+der\\s+)?niederlanden?</code>), CZ (<code>(?:tschechischen\\s+republik|tschechien)</code>), PT (<code>(?:portugiesischen\\s+republik|portugal)</code>), LI (<code>(?:fürstentums\\s+)?liechtenstein</code>), LU (<code>(?:großherzogtums\\s+)?luxemburg</code>), FR (<code>(?:französischen\\s+republik|frankreich)</code>), IT (<code>(?:italienischen\\s+republik|italien)</code>).</li>'+
     '<li><strong>Nur in <code>costs-explicit</code>:</strong> Koordinierte Aufzählungen <code>\\b{adj}(?:e|en|er)(?=[^.;]{0,240}\\bregierung\\b)</code>, Länderlisten nach <code>\\bregierungen\\b</code> (<code>\\b{country_label}s?\\b</code>) sowie für den Rat <code>\\bdes\\s+rates\\s+und\\s+der\\s+kommission</code>.</li>'+
     '<li><strong>Sonderregel für <code>institution:CJEU</code>:</strong> Treffer werden verworfen, wenn unmittelbar davor ein Forum-Ausdruck steht (<code>\\b(?:vor\\s+dem|bei\\s+dem|beim|am|an\\s+den|dem)\\s*$</code>).</li>'+
    '</ul>'+
   '</details>'+
   '<details><summary>Alle RegEx-Muster für EU-Organe, EU-Einrichtungen &amp; EFTA-Überwachungsbehörde</summary>'+
    '<div class="bModalScroll"><table><thead><tr><th>Akteur &amp; ID</th><th>RegEx-Muster (<code>re.I</code>)</th></tr></thead><tbody>'+instRows+'</tbody></table></div>'+
   '</details>'+
   '<h3>6. Mitgliedschaftsfilter, Quoten &amp; Grenzen</h3>'+
   '<ul>'+
    '<li><strong>EU-/EG-Beitrittsdaten (<code>ACCESSION</code>):</strong> BE, DE, FR, IT, LU, NL (<code>1952-07-23</code>); DK, IE, GB (<code>1973-01-01</code>); GR (<code>1981-01-01</code>); ES, PT (<code>1986-01-01</code>); AT, FI, SE (<code>1995-01-01</code>); CY, CZ, EE, HU, LV, LT, MT, PL, SK, SI (<code>2004-05-01</code>); BG, RO (<code>2007-01-01</code>); HR (<code>2013-07-01</code>). Austrittsdatum GB exklusiv: <code>2020-02-01</code>.</li>'+
    '<li><strong>Quotenberechnung:</strong> Anzahl der Urteile mit Nachweis geteilt durch alle auswertbaren Urteile (<code>status === \'analysed\'</code>) in der aktuellen Filterauswahl; bei Mitgliedstaaten begrenzt auf deren Mitgliedschaftszeitraum zum Urteilsdatum.</li>'+
    '<li><strong>Grenzen:</strong> Ein fehlender Treffer bedeutet <em>keine festgestellte Nichtbeteiligung</em>. Prozessparteien oder Streithelfer werden allein durch ihre Rolle nicht gezählt. Unbekannte Akteursnennungen im Rubrum werden als Prüfwarnung vermerkt (<code>\\b(?:regierung|kommission|rat|parlament|agentur|behörde)\\b</code>).</li>'+
   '</ul>'+
   '<p class="bModalNote"><strong>Hinweis für Pflege &amp; Nachvollziehbarkeit:</strong> Die Extraktionslogik liegt in <code>discovery/observations.py</code> und <code>discovery/observations_full.py</code> (ergänzt durch <code>discovery/clean.py</code> und <code>discovery/export.py</code>). Bei Änderungen an Filtern oder RegEx-Mustern muss diese Beschreibung im Modal synchron angepasst werden.</p>'+
  '</div></dialog>';
 return btn+modal;
}
function loadParticipationData(){
 return participationPromise??=fetch('data/observations.json',{cache:'no-cache'})
  .then(response=>{
   if(!response.ok)throw Error(response.status);
   return response.json();
  })
  .then(data=>{
   if(data.schema!==1)throw Error('Unbekanntes Datenformat');
   participationData=data;
   return data;
  })
  .catch(()=>{
   participationPromise=null;
   return null;
  });
}
// Perma.cc übernimmt skriptübergreifende async-Funktionen als const ins Replay.
const renderParticipation = async (state,change) => {
 const host=document.getElementById('beteiligung'), token=++participationRender;
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
 const n=x=>Number(x).toLocaleString('de-DE');
 const rate=Participation.formatRate;
 if(!participationData){
  host.innerHTML='<p role="status">Beteiligungen werden geladen …</p>';
  const loaded=await loadParticipationData();
  if(token!==participationRender)return;
  if(!loaded){host.innerHTML='<p role="alert">Beteiligungsdaten sind derzeit nicht verfügbar.</p>';return;}
 }
 const data=participationData,m=Participation.model(data,state),subjects=new Map(data.subjects.map(s=>[s.code,s.label]));
 const view=['ranking','actors','subjects','origins'].includes(state.bView)?state.bView:'ranking';
 const governments=data.actors.filter(a=>a.kind==='government').sort((a,b)=>a.label.localeCompare(b.label,'de'));
 const selected=state.bActor||governments.find(a=>a.country_code==='DE')?.id||governments[0]?.id||'';
 if(!state.bActor&&(view==='subjects'||view==='origins'))return renderParticipation({...state,bActor:selected},change);
 const opt=(v,l,current)=>'<option value="'+escape(v)+'"'+(v===current?' selected':'')+'>'+escape(l)+'</option>';
 const field=(label,key,options)=>'<label>'+label+'<select aria-label="'+label+'" data-filter="'+key+'">'+options+'</select></label>';
 const actorOptions=governments.map(a=>opt(a.id,a.label,selected)).join('');
 const tabs=[['ranking','Die meisten Regierungen'],['actors','Akteure'],['subjects','Rechtsgebiete'],['origins','Vorlagestaaten']];
 const controls=field('Gericht','bCourt',opt('','Beide Gerichte',state.bCourt||'')+['EuGH','EuG'].map(c=>opt(c,c,state.bCourt)).join(''))+
 field('Akteure','bKind',opt('all','Alle Akteure',m.actorKind)+opt('governments','Nur Regierungen (ohne Kommission u. a.)',m.actorKind)+opt('institutions','Nur EU-Organe & Einrichtungen',m.actorKind))+
 field('Regierungen','bScope',opt('members','Mitgliedstaaten zum Urteilsdatum',state.bScope||'members')+opt('all','Alle Staaten',state.bScope))+
 field('Vorlagebezug','bReferral',opt('','Alle Urteile',state.bReferral||'')+opt('with_origin','Mit bekanntem Vorlagestaat',state.bReferral))+
 field('Rechtsgebiet','bSubject',opt('','Alle Rechtsgebiete',state.bSubject||'')+data.subjects.map(s=>opt(s.code,s.label,state.bSubject)).join(''))+
 ['bFrom','bTo'].map((k,i)=>'<label>'+['Ab Jahr','Bis Jahr'][i]+'<input data-filter="'+k+'" type="number" min="1950" max="2100" value="'+escape(state[k]||'')+'"></label>').join('')+
 ((view==='subjects'||view==='origins')?field('Regierung','bActor',actorOptions):'')+
 (view==='origins'?field('Herkunft','bCountry',opt('','Alle einschließlich unbekannt',state.bCountry||'')+opt('own','Eigener Staat',state.bCountry)+opt('other','Andere bekannte Staaten',state.bCountry)):'')+
 ((view==='subjects'||view==='origins')?field('Sortierung','bSort',opt('count','Nach Anzahl',state.bSort||'count')+opt('rate','Nach Anteil',state.bSort)):'')+
 '<label>Suche<input aria-label="Suche" data-filter="bQuery" type="search" value="'+escape(state.bQuery||'')+'" placeholder="Akteur, Aktenzeichen oder Land"></label><button id="bReset">Zurücksetzen</button>';
 const issues=m.docs.filter(d=>d.status==='source_conflict').length,missing=m.docs.length-m.usable.length;
 const onlyGov=m.actorKind==='governments';
 const kindNote=onlyGov?'Ohne EU-Organe und -Einrichtungen (z. B. Kommission, EDSA/EDPS)':m.actorKind==='institutions'?'Nur EU-Organe und -Einrichtungen':'Alle Akteure (inkl. EU-Organe und -Einrichtungen)';
 const query=(state.bQuery||'').toLocaleLowerCase('de');
 const country=code=>{if(code==='__unknown')return 'Unbekannt';try{return new Intl.DisplayNames(['de'],{type:'region'}).of(code)||code;}catch{return code;}};
 const actorNames=d=>(d.actors||[]).map(id=>m.registry.get(id)?.label||id).join(', ');
 const actorLabel=m.actor?.label||'';
 const unitLabel=(count)=>onlyGov?(state.bScope==='all'?(count===1?'Staat':'Staaten'):(count===1?'Mitgliedstaat':'Mitgliedstaaten')):m.actorKind==='institutions'?(count===1?'EU-Organ / -Einrichtung':'EU-Organe / -Einrichtungen'):(count===1?'Beteiligter':'Beteiligte');
 const axisLabel=onlyGov?(state.bScope==='all'?'Anzahl der Staaten je Verfahren':'Anzahl der Mitgliedstaaten je Verfahren'):m.actorKind==='institutions'?'Anzahl der EU-Organe / -Einrichtungen je Verfahren':'Anzahl der beteiligten Akteure je Verfahren';
 const barKindForAll=m.actorKind==='institutions'?'eu_institution':'government';
 let chartTitle,chartDesc,chartStats,chartRows,horizontalLabels=false,xAxisLabel='',showKindToggle=false,chartFilename;
 if(view==='ranking'){
  chartTitle='Verfahren nach Anzahl der Beteiligten';
  chartDesc=kindNote+(state.bReferral==='with_origin'?' · Nur Urteile mit bekanntem Vorlagestaat':'')+'. Klick auf einen Balken öffnet die zugehörigen Urteile.';
  chartStats=[{label:'Verfahren mit Beteiligung',value:n(m.participatedCount)},{label:'Auswertbare Urteile',value:n(m.usable.length)},{label:'Anteil mit Beteiligung',value:rate(m.participatedCount,m.usable.length)}];
  chartRows=m.distribution.map(d=>({label:String(d.participants),fullLabel:d.participants+' '+unitLabel(d.participants),kind:barKindForAll,count:d.count,rate:rate(d.count,m.participatedCount),participants:d.participants}));
  horizontalLabels=true;xAxisLabel=axisLabel;showKindToggle=true;
  chartFilename='lawdb-beteiligungen-verteilung-'+(onlyGov?'mitgliedstaaten':m.actorKind==='institutions'?'institutionen':'akteure');
 }else if(view==='actors'){
  chartTitle=onlyGov?(state.bScope==='all'?'Beteiligungen je Staat':'Beteiligungen je Mitgliedstaat'):m.actorKind==='institutions'?'Beteiligungen je EU-Organ / -Einrichtung':'Beteiligungen je Akteur';
  chartDesc=kindNote+(state.bReferral==='with_origin'?' · Nur Urteile mit bekanntem Vorlagestaat':'')+'. Klick auf einen Balken öffnet die Urteile und Jahreszahlen.';
  chartStats=[{label:'Verfahren mit Beteiligung',value:n(m.participatedCount)},{label:'Auswertbare Urteile',value:n(m.usable.length)},{label:'Anteil mit Beteiligung',value:rate(m.participatedCount,m.usable.length)}];
  chartRows=m.actors.filter(a=>!query||a.label.toLocaleLowerCase('de').includes(query)).map(a=>({label:a.label,fullLabel:a.label,kind:a.kind,count:a.count,rate:rate(a.count,a.denominator),actor:a}));
  showKindToggle=true;
  chartFilename='lawdb-beteiligungen-'+(onlyGov?'mitgliedstaaten':m.actorKind==='institutions'?'institutionen':'akteure');
 }else{
  const isSubj=view==='subjects';
  const groupList=(isSubj?m.subject:m.origins).map(g=>({label:isSubj?(subjects.get(g.key)||(g.key==='__unknown'?'Ohne Rechtsgebietsangabe':g.key)):country(g.key),group:g}));
  const filteredGroups=groupList.filter(r=>!query||r.label.toLocaleLowerCase('de').includes(query));
  chartTitle=(isSubj?'Rechtsgebiete':'Vorlagestaaten')+(actorLabel?' · '+actorLabel:'');
  chartDesc='Auswertbare Urteile für '+actorLabel+(state.bScope==='all'?' (alle Staaten)':' (Mitgliedschaftszeitraum)')+(state.bReferral==='with_origin'?' · Nur Urteile mit bekanntem Vorlagestaat':'')+'. Klick auf einen Balken öffnet die Urteile.';
  const actorHits=m.actor?m.base.filter(d=>(d.actors||[]).includes(m.actor.id)).length:0;
  chartStats=[{label:'Urteile mit Nachweis',value:n(actorHits)},{label:'Bezugsgröße',value:n(m.base.length)},{label:'Anteil',value:rate(actorHits,m.base.length)}];
  chartRows=filteredGroups.slice(0,40).map(r=>({label:r.label,fullLabel:r.label,kind:'government',count:r.group.count,rate:rate(r.group.count,r.group.denominator),group:r.group}));
  chartFilename='lawdb-beteiligungen-'+(isSubj?'rechtsgebiete':'vorlagestaaten')+(m.actor?.id?'-'+m.actor.id:'');
 }
 const chartMax=Math.max(1,...chartRows.map(a=>a.count));
 const hasGov=chartRows.some(a=>a.kind==='government'),hasInst=chartRows.some(a=>a.kind!=='government');
 const chartRowsHtml=chartRows.length?'<div class="bColScroll"><div class="bColChart" role="list" aria-label="'+escape(chartTitle)+'">'+chartRows.map((a,i)=>{const hPct=a.count?Math.max(1.5,Math.min(100,100*a.count/chartMax)):0;const tip=view==='ranking'?a.fullLabel+': '+n(a.count)+' Verfahren ('+a.rate+' der Verfahren mit Beteiligung)':a.fullLabel+': '+n(a.count)+' Urteile ('+a.rate+')';const labelHtml=horizontalLabels?'<span class="bColLabelNum">'+escape(a.label)+'</span>':'<span class="bColLabelWrap"><span class="bColLabel">'+escape(a.label)+'</span></span>';return '<button type="button" class="bColItem" role="listitem" data-chart-item="'+i+'" title="'+escape(tip)+'"><span class="bColVal">'+(a.count?n(a.count):'0')+'</span><span class="bColTrack" aria-hidden="true"><span class="bColFill '+(a.kind==='government'?'is-gov':'is-inst')+'" style="height:'+hPct+'%"></span></span>'+labelHtml+'</button>';}).join('')+'</div></div>'+(horizontalLabels&&xAxisLabel?'<p class="bColAxisNote">'+escape(xAxisLabel)+'</p>':''):'<p class="note">Keine Daten für diese Auswahl.</p>';
 const toggleBtnHtml=showKindToggle?'<button type="button" class="bToggleBtn" id="bOnlyGovToggle" aria-pressed="'+onlyGov+'">'+(onlyGov?'Alle Akteure zeigen':'Kommission &amp; EU-Organe ausblenden')+'</button>':'';
 const chartPanel='<section class="bChartPanel" id="bChartPanel"><div class="topline"><h2>'+escape(chartTitle)+'</h2><div class="export-actions">'+toggleBtnHtml+'<button type="button" id="bExportSvg" title="Vektorgrafik im Querformat, 270 mm breit"'+(!chartRows.length?' disabled':'')+'>SVG ↓</button><button type="button" id="bExportPng" title="Querformat, 270 mm breit, 300 dpi"'+(!chartRows.length?' disabled':'')+'>PNG ↓</button></div></div><p id="bExportStatus" class="note" role="status" hidden></p><p class="note">'+escape(chartDesc)+'</p><dl class="bChartKpis">'+chartStats.map(s=>'<div><dt>'+escape(s.label)+'</dt><dd>'+escape(s.value)+'</dd></div>').join('')+'</dl>'+(hasGov&&hasInst?'<div class="bChartLegend" aria-hidden="true"><span><i style="background:#006b60"></i>Regierung / Mitgliedstaat</span><span><i style="background:#a74320"></i>EU-Organ / -Einrichtung</span></div>':'')+chartRowsHtml+'</section>';
 host.innerHTML=buildMethodModalHtml(data,escape)+'<nav class="bTabs" aria-label="Beteiligungsauswertung">'+tabs.map(([v,l])=>'<button data-view="'+v+'" aria-pressed="'+(view===v)+'">'+l+'</button>').join('')+'</nav><div class="bFilters">'+controls+'</div><p class="note">Datenstand '+escape(data.asof)+' · '+n(m.docs.length)+' Urteile in der Auswahl · '+n(m.usable.length)+' auswertbare Texte · '+n(m.participatedCount)+' mit Beteiligung ('+escape(rate(m.participatedCount,m.usable.length))+') · '+n(missing)+' ausgeschlossen oder ohne auswertbaren Text, darunter '+n(issues)+' mit Quellkonflikt. Ein gemeinsames Urteil zählt einmal.</p>'+chartPanel+'<div id="bResults"></div><section id="bEvidence" aria-live="polite"></section><details class="bMethod"><summary>Bezugsgrößen und Grenzen</summary><p>Gezählt werden ausdrücklich belegte Erklärungen. Kein erkannter Nachweis bedeutet keine festgestellte Nichtbeteiligung. Prozessparteien oder Streithelfer werden durch ihre Rolle allein nicht gezählt. Die Mitgliedschaft wird am Urteilsdatum eingeordnet; dieses kann vom Zeitpunkt der Erklärung abweichen. Frühere Gemeinschaften sind eingeschlossen. Drittstaaten und EU-Einrichtungen bleiben getrennt erkennbar.</p><p>Quoten teilen die Urteile mit Nachweis durch alle auswertbaren Urteile der jeweiligen Auswahl. Bei Mitgliedstaaten umfasst die Bezugsgröße nur die Mitgliedschaftszeit der Regierung. Rechtsgebiete und Vorlagestaaten können mehrfach zugeordnet sein; Zeilen summieren sich deshalb nicht zwingend zum Gesamtergebnis. Unbekannte Vorlagestaaten sind eine eigene Gruppe und belegen kein bestimmtes Verfahren. Rechtsgebietsmuster sind explorativ und können auf Fallzusammensetzung oder Textabdeckung beruhen.</p><p>Texte mit erkanntem Quellkonflikt werden ausgeschlossen. Fehlende Texte, Verweise und nicht auswertbare Texte bleiben in der Abdeckungszahl sichtbar.</p></details>';
 const methodModal=host.querySelector('#bMethodModal'),methodOpen=host.querySelector('#bMethodOpen'),methodClose=host.querySelector('#bMethodClose');
 if(methodModal&&methodOpen){
  methodOpen.onclick=()=>{if(typeof methodModal.showModal==='function')methodModal.showModal();else methodModal.setAttribute('open','');};
  if(methodClose)methodClose.onclick=()=>methodModal.close();
  methodModal.addEventListener('click',e=>{if(e.target===methodModal)methodModal.close();});
 }
 const conflicts=m.docs.filter(d=>d.status==='source_conflict');
 if(conflicts.length)host.querySelector('.bMethod').insertAdjacentHTML('beforeend','<h3>Ausgeschlossene Quellkonflikte</h3>'+conflicts.slice(0,100).map(d=>'<button class="bDoc" data-conflict="'+escape(d.id)+'">'+escape(d.date+' · '+(d.ecli||d.case_number))+'</button>').join(''));
 host.querySelectorAll('[data-conflict]').forEach(b=>b.onclick=()=>change({bDoc:b.dataset.conflict}));
 let rows,headers;
 if(view==='ranking'){headers=['Urteil','Datum','Gericht','Regierungen','Erkannte Akteure'];rows=m.rank.map(d=>({label:d.case_number||d.ecli||String(d.id),values:[d.case_number||d.ecli||d.id,d.date,d.court,d.count,actorNames(d)],doc:d}));}
 if(view==='actors'){headers=['Akteur','Art','Urteile mit Nachweis','Bezugsgröße','Anteil'];rows=m.actors.map(a=>({label:a.label,values:[a.label,({government:'Regierung',eu_institution:'Unionsorgan',eu_body:'EU-Einrichtung',other:'Sonstige'})[a.kind]||a.kind,a.count,a.denominator,rate(a.count,a.denominator)],actor:a}));}
 if(view==='subjects'||view==='origins'){headers=[view==='subjects'?'Rechtsgebiet':'Vorlagestaat','Urteile mit Nachweis','Bezugsgröße','Anteil'];rows=(view==='subjects'?m.subject:m.origins).map(g=>({label:view==='subjects'?(subjects.get(g.key)||(g.key==='__unknown'?'Ohne Rechtsgebietsangabe':g.key)):country(g.key),values:[view==='subjects'?(subjects.get(g.key)||(g.key==='__unknown'?'Ohne Rechtsgebietsangabe':g.key)):country(g.key),g.count,g.denominator,rate(g.count,g.denominator)],group:g}));}
 rows=rows.filter(r=>(r.label+' '+(r.doc?.ecli||'')+' '+(r.doc?actorNames(r.doc):'')).toLocaleLowerCase('de').includes(query));
 const pages=Math.max(1,Math.ceil(rows.length/30)),page=Math.max(1,Math.min(pages,parseInt(state.bPage,10)||1)),slice=rows.slice((page-1)*30,page*30);
 const results=host.querySelector('#bResults');
 const barMax=Math.max(1,...rows.map(r=>typeof r.values[view==='ranking'?3:view==='actors'?2:1]==='number'?r.values[view==='ranking'?3:view==='actors'?2:1]:0));
 results.innerHTML='<div class="bActions"><p>'+n(rows.length)+' Zeilen · Seite '+page+' von '+pages+'</p><button id="bCsv">CSV herunterladen</button></div><div class="scroll"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+escape(h)+'</th>').join('')+'<th scope="col">Details</th></tr></thead><tbody>'+slice.map((r,i)=>'<tr>'+r.values.map((v,j)=>'<td>'+escape(typeof v==='number'?n(v):v)+(typeof v==='number'&&j===(view==='ranking'?3:view==='actors'?2:1)?'<span class="bBar" aria-hidden="true" style="width:'+Math.max(1,Math.min(100,100*v/barMax))+'%"></span>':'')+'</td>').join('')+'<td><button data-row="'+i+'">'+(r.doc?'Belege':r.actor?'Urteile & Jahreszahlen':'Urteile')+'</button></td></tr>').join('')+'</tbody></table></div>'+(!rows.length?'<p>Keine Nachweise für diese Auswahl.</p>':'')+'<div class="bActions"><button id="bPrev"'+(page===1?' disabled':'')+'>Vorige Seite</button><button id="bNext"'+(page===pages?' disabled':'')+'>Nächste Seite</button></div>';
 const set=p=>change({...p,bPage:'',bDoc:''});
 host.querySelectorAll('[data-filter]').forEach(el=>el.onchange=()=>set({[el.dataset.filter]:el.value}));
 host.querySelectorAll('[data-view]').forEach(el=>el.onclick=()=>set({bView:el.dataset.view}));
 const onlyGovBtn=host.querySelector('#bOnlyGovToggle');
 if(onlyGovBtn)onlyGovBtn.onclick=()=>set({bKind:onlyGov?'all':'governments'});
 const exportSpec=()=>({
  title:chartTitle,
  subtitle:[state.bCourt||'Beide Gerichte',state.bReferral==='with_origin'?'Mit bekanntem Vorlagestaat':'Alle Urteile',state.bSubject?(subjects.get(state.bSubject)||state.bSubject):'Alle Rechtsgebiete',(state.bFrom||state.bTo)?(state.bFrom||'…')+'–'+(state.bTo||'…'):''].filter(Boolean).join(' · '),
  description:chartTitle+'. '+chartDesc+' Datenstand '+data.asof+'.',
  filename:chartFilename,
  stats:chartStats,
  rows:chartRows.map(a=>({label:a.label,kind:a.kind,count:a.count,rate:a.rate})),
  horizontalLabels,
  xAxisLabel,
  footnotes:['Filter: '+kindNote+(state.bScope==='all'?' · Alle Staaten':' · Mitgliedstaaten zum Urteilsdatum')+'.','Quelle: LawDB Discovery · Datenstand '+data.asof+' · Ein gemeinsames Urteil zählt einmal'+(view==='actors'?' je Akteur':'')+'.','Kein erkannter Nachweis bedeutet keine festgestellte Nichtbeteiligung.']
 });
 for(const [id,fmt] of [['#bExportSvg','svg'],['#bExportPng','png']]){
  const btn=host.querySelector(id);
  btn.onclick=async()=>{
   const status=host.querySelector('#bExportStatus');
   btn.disabled=true;status.hidden=false;status.textContent='Grafik wird vorbereitet …';
   try{await LawDBChartExport.downloadBar(exportSpec(),fmt);status.textContent='Download vorbereitet · 270 mm Querformat'+(fmt==='png'?' · 300 dpi':' · Vektorgrafik');}
   catch(err){status.textContent='Export fehlgeschlagen: '+err.message;}
   finally{btn.disabled=false;}
  };
 }
 host.querySelector('#bReset').onclick=()=>change(Object.fromEntries(Participation.keys.map(k=>[k,''])));
 host.querySelector('#bPrev').onclick=()=>change({bPage:String(page-1)});host.querySelector('#bNext').onclick=()=>change({bPage:String(page+1)});
 host.querySelector('#bCsv').onclick=()=>{const blob=new Blob([Participation.csv([headers,...rows.map(r=>r.values)])],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='lawdb-beteiligungen-'+view+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 async function evidence(doc){
  const panel=host.querySelector('#bEvidence');panel.innerHTML='<h2>'+escape(doc.case_number||doc.ecli)+'</h2><p>Belege werden geladen …</p>';
  try{
   if(!/^observations\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+\.json$/.test(doc.detail||''))throw Error('Ungültiger Detailpfad');
   if(!participationDetails.has(doc.detail)){const r=await fetch('data/'+doc.detail);if(!r.ok)throw Error(r.status);participationDetails.set(doc.detail,await r.json());}
   if(token!==participationRender)return;
   const detail=participationDetails.get(doc.detail),url=/^https:\/\/(?:www\.)?lawdb\.eu\//i.test(doc.url||'')?doc.url:'';
   panel.innerHTML='<h2>'+escape(doc.case_number||doc.ecli)+'</h2><p>'+escape(doc.ecli)+' · '+escape(doc.date)+(url?' · <a href="'+escape(url)+'" target="_blank" rel="noopener">Urteil auf LawDB ↗</a>':'')+'</p>'+((detail.actors||[]).map(a=>'<h3>'+escape(a.label)+'</h3>'+a.evidence.map(e=>'<blockquote>'+escape(e.text)+'</blockquote><small>'+escape(e.rule)+' · Zeichen '+e.start+'–'+e.end+' im bereinigten Quelltext</small>').join('')).join('')||'<p>Kein positiver Nachweis erkannt.</p>')+(detail.source_issues?.length?'<p class="bIssue">Quellkonflikt: '+escape(detail.source_issues.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('; '))+'</p>':'')+(detail.warnings?.length?'<p>'+escape(detail.warnings.join('; '))+'</p>':'');
  }catch{panel.innerHTML='<p role="alert">Die Belege sind derzeit nicht abrufbar.</p>';}
 }
 function drill(documents,title,headerHtml=''){
  const panel=host.querySelector('#bEvidence');
  const pageSize=50,totalPages=Math.max(1,Math.ceil(documents.length/pageSize));
  let drillPage=1;
  const renderDrill=()=>{
   const start=(drillPage-1)*pageSize,slice=documents.slice(start,start+pageSize);
   const range=documents.length?n(start+1)+'–'+n(Math.min(start+pageSize,documents.length)):'0';
   const pager=totalPages>1?'<div class="bActions"><button type="button" id="bDrillPrev"'+(drillPage===1?' disabled':'')+'>Vorige Seite</button><span>Seite '+n(drillPage)+' von '+n(totalPages)+'</span><button type="button" id="bDrillNext"'+(drillPage===totalPages?' disabled':'')+'>Nächste Seite</button></div>':'';
   panel.innerHTML=headerHtml+'<h2>'+escape(title)+'</h2><p>'+n(documents.length)+' Urteile mit Nachweis'+(totalPages>1?' · Seite '+n(drillPage)+' von '+n(totalPages)+' ('+range+')':'')+'</p>'+slice.map((d,i)=>'<button class="bDoc" data-doc="'+i+'">'+escape(d.date+' · '+(d.case_number||d.ecli))+'</button>').join('')+pager;
   panel.querySelectorAll('[data-doc]').forEach(b=>b.onclick=()=>change({bDoc:String(slice[+b.dataset.doc].id)}));
   const prev=panel.querySelector('#bDrillPrev'),next=panel.querySelector('#bDrillNext');
   if(prev)prev.onclick=()=>{if(drillPage>1){drillPage--;renderDrill();}};
   if(next)next.onclick=()=>{if(drillPage<totalPages){drillPage++;renderDrill();}};
  };
  renderDrill();
 }
 const showActorDrill=a=>{const docs=m.usable.filter(d=>d.actors.includes(a.id)&&(a.kind!=='government'||state.bScope==='all'||Participation.member(a,d.date)));const years=new Map();docs.forEach(d=>years.set(d.date.slice(0,4),(years.get(d.date.slice(0,4))||0)+1));const yearsHtml='<p>Nach Urteilsjahr: '+[...years].sort().map(([y,c])=>escape(y)+': '+n(c)).join(' · ')+'</p>';drill(docs,a.label,yearsHtml);};
 const showGroupDrill=r=>{const key=r.group.key;drill(m.base.filter(d=>d.actors.includes(m.actor.id)&&(view==='subjects'?(key==='__unknown'?!d.subjects.length:d.subjects.includes(key)):(key==='__unknown'?!d.referring_countries.length:d.referring_countries.includes(key)))),r.label);};
 const showCountDrill=p=>{const scope=state.bScope!=='all';const docs=m.usable.filter(d=>[...new Set(d.actors||[])].filter(id=>{const a=m.registry.get(id);return Participation.inKind(a,m.actorKind)&&(a.kind!=='government'||!scope||Participation.member(a,d.date));}).length===p);drill(docs,'Verfahren mit '+p+' '+unitLabel(p));};
 host.querySelectorAll('[data-chart-item]').forEach(el=>el.onclick=()=>{const item=chartRows[+el.dataset.chartItem];if(view==='ranking')return showCountDrill(item.participants);if(view==='actors')return showActorDrill(item.actor);return showGroupDrill(item);});
 host.querySelectorAll('[data-row]').forEach(el=>el.onclick=()=>{const r=slice[+el.dataset.row];if(r.doc)return change({bDoc:String(r.doc.id)});if(r.actor)return showActorDrill(r.actor);return showGroupDrill(r);});
 if(state.bDoc){const doc=m.docs.find(d=>String(d.id)===state.bDoc);if(doc)evidence(doc);}
};
