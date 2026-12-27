'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = n => n.toLocaleString('de-DE');
const decimal = n => n.toLocaleString('de-DE', {maximumFractionDigits:1});
const pct = (n,d) => d ? decimal(n/d*100)+' %' : '–';
const delta = ({before:[a,b], after:[c,d]}) => (c/d-a/b)*100;
const diff = s => (delta(s)>0?'+':'') + decimal(delta(s)) + ' Pp.';
const sum = rows => rows.reduce(([n,a,h],[x,y,z=0])=>[n+x,a+y,h+z],[0,0,0]);
const searchText = value => String(value??'').trim().toLowerCase().replaceAll('ß','ss');
const participationKeys=Participation.keys;
const passageKeys=['pCourt','pSubject','pTopic','pSub','pKind','pBreadth','pIssue','pQuery','pDoc','pYear','pHit','pVersion'];
let showPassages=false;
function navigation(){
  $('nav').innerHTML=Object.entries(pages).filter(([k])=>k!=='passagen'||showPassages)
    .sort(([a,[al]],[b,[bl]])=>a==='bericht'?-1:b==='bericht'?1:a==='korpus'?1:b==='korpus'?-1:al.localeCompare(bl,'de'))
    .map(([k,[label]])=>'<a href="'+esc(path({page:k,topic:'',key:'',q:'',subject:''}))+'" '+(k===state.page?'aria-current="page"':'')+'>'+label+'</a>').join('');
}
// Perma.cc übernimmt skriptübergreifende async-Funktionen als const ins Replay.
const loadPassageIndex = async () => {
  let file=null;
  try{
    const result=await fetch('data/passages.json',{cache:'no-cache'});
    // Für Archive vollständig laden, aber erst in der Textstellenansicht parsen.
    if(result.ok&&!result.headers.get('content-type')?.includes('text/html'))file=await result.blob();
  }catch{file=null}
  showPassages=!!file;
  if(state)navigation();
  return file;
};
const pages = {
  personen:['Personen und Gerichte','Personen und Gerichte','Erkunde Vorlageherkunft, Spruchkörper, Berichterstatter und Generalanwälte sowie ihre amtlichen Rechtsgebiete.'],
  beteiligung:['Beteiligungen','Regierungen und Institutionen vor Gericht','Erkunde ausdrücklich belegte Erklärungen in Urteilen: nach Regierung, Rechtsgebiet und Herkunft der Vorlage.'],
  bericht:['Überblick','Was verändert sich in Europas Rechtsprechung?','Die aktuelle Auswertung zeigt frühe Signale und historische Strukturbrüche. Die neuesten Zeitpunkte stehen oben. Ein statistischer Befund allein belegt keinen juristischen Kurswechsel.'],
  themen:['Themen','Themen und Rechtsgebiete','Erkunde automatisch gefundene Themen und die von CURIA vergebenen Rechtsgebiete. Ein Urteil kann mehreren Rechtsgebieten zugeordnet sein.'],
  passagen:['Textstellen','Themen in einzelnen Textstellen','Erkunde die Argumentation innerhalb der Urteile. Jede Textstelle wird einzeln untersucht. Der Bereich „Themen“ zeigt die Einordnung ganzer Urteile.'],
  brueche:['Strukturbrüche','Wendepunkte im Zeitverlauf','Vergleiche Zeiträume vor und nach einem statistischen Bruch. Auch Änderungen des Fallmixes oder der Übersetzungspraxis können eine Verschiebung erklären.'],
  sprache:['Sprache','Welche Formulierungen finden sich in den Urteilen?','Verfolge, in wie vielen Urteilen eine Wortfolge vorkommt. Mehrfache Nennungen im selben Urteil zählen einmal.'],
  jahre:['Jahresvergleich','Entwicklung nach Jahren','Vergleiche die Zahl der Urteile von EuGH und EuG insgesamt, nach Rechtsgebiet oder nach automatisch erkanntem Thema.'],
  korpus:['Korpus & Methodik','Welche Urteile fließen ein?','Die Auswertung umfasst deutschsprachige Urteile von EuGH und EuG. Die Tabellen zeigen, für wie viele Urteile ein auswertbarer Themenauszug vorliegt.']
};
let db, state, rows=[], selected;
const path = options => {
  const p=new URLSearchParams();
  const params={...state,...options};
  if(params.page!=='sprache')delete params.scope;
  if(params.page!=='personen')for(const key of Persons.keys)delete params[key];
  if(params.page!=='beteiligung')for(const key of participationKeys)delete params[key];
  if(params.page!=='passagen'){
    for(const key of passageKeys) delete params[key];
  }
  if(params.page!=='jahre'){
    for(const key of ['ykind','ylabel','ycourt','yfrom','yto','ylines','yscale']) delete params[key];
  }
  if(!['bericht','brueche'].includes(params.page)){
    for(const key of ['kind','direction','from']) delete params[key];
  }
  for(const [k,v] of Object.entries(params)) if(v) p.set(k,v);
  return '#'+p;
};
function change(options) {
  history.replaceState(null,'',path(options));
  render();
}
const signals = r => r.signals.filter(s=>{
  if(!['bericht','brueche'].includes(state.page)) return true;
  if(state.page==='brueche' && s.kind!=='break') return false;
  if(state.from && Number(db.quarters[s.index].slice(0,4))<Number(state.from)) return false;
  if(state.direction==='up') return delta(s)>0;
  if(state.direction==='down') return delta(s)<0;
  return true;
}).sort((a,b)=>b.index-a.index);
const last = r => signals(r)[0];
function table(headers,body) {
  return '<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+body.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
// Die Beschreibungen im Dialog und in „Korpus & Methodik“ stammen aus derselben
// Quelle. Während eines Deployments kann noch der alte Monatsstand geladen sein.
const allLabel=()=>db.phraseCatalog?.fullText===false?'Alle Auszüge':'Volltext';
const scopeLabel=r=>r.scope==='reasons'?'Erkannte Gründe':r.scope==='all'?allLabel():'';
const selectionLabels={
  general:'Häufig im Gesamtzeitraum', curated:'Redaktionelle Auswahl',
  recent:'Häufig in jüngeren Jahren', historic:'Häufig in früheren Jahren',
  retained:'Aus früherem Katalog übernommen'
};
function phraseMethod(){
  if(!db.phraseCatalog)return '<h3>Auswahl der Formulierungen</h3><p>Dieser ältere Datenstand verwendet einen gemeinsamen Katalog für beide Gerichte. Aus bis zu 1.200 Urteilen wurden anhand der ersten 30.000 Zeichen bis zu 160 Wortfolgen ausgewählt. Die Zählung umfasst alle verfügbaren Auszüge des jeweiligen Gerichts, auch Sachverhalt und Parteivorbringen.</p>';
  const year=Number(db.asof.slice(0,4));
  const full=db.phraseCatalog.fullText!==false;
  return '<h3>Welche Texte werden verglichen?</h3>'+
    '<p>Grundlage sind die deutschsprachigen Urteile in LawDB bis zum '+esc(db.asof)+'. Für EuGH und EuG entstehen eigene Kataloge und Zeitreihen. Auch die beiden Textgrundlagen werden getrennt ausgewertet. Eine fehlende Wortfolge im Katalog bedeutet daher nicht, dass sie im Urteilskorpus fehlt.</p>'+
    '<p><strong>Erkannte Gründe</strong> umfasst nur Urteile, bei denen eine Überschrift den Beginn der Entscheidungsgründe kennzeichnet. '+(full?'Zusätzlich entfernen wir erkennbare Abschnitte zu Parteivorbringen, Sachverhalt, Rechtsrahmen, Kosten und Tenor. ':'')+'Auch dort können Zitate und Parteivorbringen stehen. '+
    (full?'<strong>Volltext</strong> umfasst den gesamten verfügbaren deutschen Urteilstext einschließlich Rubrum, Kosten und Tenor.':'<strong>Alle Auszüge</strong> umfasst auch teilweise oder nicht gegliederte Auszüge und Tenortexte. Für diesen Datenstand fehlt die separate Volltextspalte.')+'</p>'+
    (full?'<p>Im Korpusexport stehen die Entscheidungsgründe in <code>reasons_text</code>, der Volltext in <code>full_text</code> und der Themenauszug in <code>text</code>. Der Eintrag <code>phrase_catalog</code> dokumentiert die Wortauswahl.</p>':'')+
    '<h3>Wie gelangen Formulierungen in den Katalog?</h3>'+
    '<p>Für die Auswahl zählen alle verfügbaren Texte der gewählten Gruppe in voller Länge. Wir erfassen Folgen von drei bis acht Wörtern. Führende Randnummern entfallen. Das Zeichen <strong>#</strong> steht für eine Zahl, etwa in „art # abs #“. Bei Abkürzungen wie Art., Abs. und Rn. bleibt der Zusammenhang erhalten. Wir filtern bestimmte unvollständige Endungen und reine Funktionswort- oder Zitierfolgen aus. Groß- und Kleinschreibung sowie ß, ẞ und ss zählen gleich. Belege behalten die Schreibweise der Quelle.</p>'+
    '<p>Zum Katalog gehören bis zu acht redaktionell ausgewählte Wendungen und bis zu 150 häufige Formulierungen des gesamten Zeitraums. Hinzu kommen jeweils bis zu 50 aus den Jahren ab '+(year-4)+' und aus den Jahren davor. Voraussetzung sind mindestens fünf Urteile im jeweiligen Zeitraum. Bei gleicher Trefferzahl kommt die längere Folge zuerst, danach entscheidet die alphabetische Reihenfolge. Enthält eine Folge die andere vollständig, genügt bei mindestens 90 % gemeinsamen Trefferurteilen eine der beiden.</p>'+
    '<p>Der Katalog (Version '+esc(db.phraseCatalog.version)+') behält frühere Einträge. Ausschließlich aus früheren Katalogen oder einzelnen Zeitfenstern ausgewählte Reihen zeigen wir ohne Signaltest, da bereits die Auswahl von der zeitlichen Verteilung abhängen kann.</p>'+
    '<h3>Was bedeutet der Anteil?</h3>'+
    '<p>Je Quartal teilen wir die Zahl der Urteile mit mindestens einem Treffer durch alle auswertbaren Urteile für das gewählte Gericht, die Textgrundlage und gegebenenfalls das Rechtsgebiet. Die Abdeckung bezieht sich auf alle Urteile derselben Gruppe einschließlich fehlender Texte. Eine Reihe erfordert mindestens fünf Trefferurteile. Für Rechtsgebiete ab 150 Urteilen erscheinen bis zu zwölf Formulierungen.</p>';
}
// Older reports used 100 local refits. Use the same version distinction
// for the inline explanation and the methodology, including archived links.
function stabilityHint(signal, index){
  const rate=pct(signal.stability,1);
  const runs=db.phraseCatalog?500:100;
  const id='stability-tip-'+index;
  const text='In '+rate+' von '+runs+' statistischen Simulationen wurde der Strukturbruch erneut zum angegebenen Zeitpunkt oder bis zu zwei Quartale davor oder danach erkannt. Je höher dieser Wert ist, desto robuster ist die zeitliche Einordnung unter den Modellannahmen.';
  return '<div class="stability">Zeitliche Stabilität des Strukturbruchs '+
    '<span class="stabilityValue">'+rate+' <button type="button" class="stabilityInfo" aria-label="Zeitliche Stabilität erläutern" aria-describedby="'+id+'">i</button></span>'+
    '<span role="tooltip" id="'+id+'" hidden>'+text+'</span></div>';
}

// Hover, keyboard focus and touch all reveal the same contextual help.
// Bind after each detail render because selecting a series replaces the DOM.
function bindStabilityHints(){
  for(const button of $('detail').querySelectorAll('.stabilityInfo')){
    const tip=$(button.getAttribute('aria-describedby'));
    const group=button.closest('.stability');
    const hide=()=>{tip.hidden=true};
    const show=()=>{tip.hidden=false};
    button.onmouseenter=show;
    button.onfocus=show;
    button.onclick=show;
    button.onblur=hide;
    group.onmouseleave=()=>{if(!button.matches(':focus-visible'))hide()};
    button.onkeydown=e=>{if(e.key==='Escape')hide()};
  }
}

function signalMethod(){
  return '<h3>Wie entstehen die Hinweise?</h3>'+
    '<p>Nur abgeschlossene Quartale gehen in die Signalprüfung ein. Unter 80 % Abdeckung unterbrechen wir die Reihe. PELT sucht mit der binomialen Log-Likelihood nach Brüchen. Auf jeder Seite müssen mindestens vier Quartale mit Daten und 30 Beobachtungen vorliegen.</p>'+
    '<p>Der exakte Fisher-Test vergleicht benachbarte Segmente. Bonferroni berücksichtigt die möglichen Trennpunkte und bei mehreren Brüchen auch die beiden variablen Außengrenzen. Für einen Strukturbruch verlangen wir q ≤ 0,05 und eine zeitliche Stabilität von mindestens 80 %.</p>'+
    '<p><strong>Zeitliche Stabilität des Strukturbruchs</strong></p><p>In 500 parametrischen Bootstrap-Läufen simulieren wir für den gesamten zusammenhängenden Block neue Trefferzahlen aus den geschätzten Segmentanteilen bei festen Quartalsumfängen. PELT bestimmt die Grenzen jedes Mal neu. Wir zählen, wie oft sich der Bruch zum angegebenen Zeitpunkt oder bis zu zwei Quartale davor oder danach wiederfindet. Für beide angrenzenden Abschnitte gelten wieder die Mindestzahlen für Quartale und Beobachtungen. Bei 470 von 500 Läufen ergibt sich eine zeitliche Stabilität von 94 %. Der Wert beschreibt, wie robust die zeitliche Einordnung unter den Modellannahmen ist. Er sagt nichts darüber aus, wie wahrscheinlich ein Wandel der Rechtsprechung ist. Signifikanztests werden dabei nicht wiederholt.</p>'+
    '<p>Frühe Signale vergleichen die letzten vier mit den zwölf vorherigen abgeschlossenen Quartalen bei q ≤ 0,10 ohne Bootstrap. Bei einem bereits erkannten jüngeren Strukturbruch kann das frühe Signal entfallen. Die Korrektur nach Benjamini und Hochberg (BH) verwendet pro Reihe den kleinsten p-Wert und erfolgt je Gericht getrennt für beide Signalarten. Formulierungen bilden je Textgrundlage eigene Testgruppen. Das zusätzliche q nach Benjamini und Yekutieli (BY) zeigt, wie sich eine strengere Korrektur bei abhängigen Reihen auswirkt.</p>'+
    '<p>Die absolute Änderung in Prozentpunkten (Pp.) ist der spätere Anteil abzüglich des früheren. Die relative Änderung bezieht sich auf den früheren Anteil und entfällt, wenn er null war. Das 95-%-Konfidenzintervall nach Newcombe mit Wilson-Grenzen beschreibt die Differenz bei festen Zeiträumen. Es berücksichtigt die nachträgliche Auswahl der Zeiträume nicht. Alle Hinweise sind explorativ.</p>';
}
function breaksMethod(){
  /* DOKU-SYNC: Inhalte müssen bei Änderungen in discovery/signals.py,
     discovery/build.py, discovery/export.py, discovery/phrases.py,
     discovery/phrase_source.py oder discovery/topics.py hier aktualisiert werden. */
  const asof=esc(db.asof||'–');
  const startYear=esc(db.start??'–');
  const endYear=esc((db.asof||'').slice(0,4)||'–');
  const modelLine=db.model?' · Themenmodell: <strong>'+esc(db.model)+'</strong>':'';
  return '<p class="bModalLead">Die Ansicht „Wendepunkte im Zeitverlauf“ zeigt ausschließlich statistisch bestätigte <strong>historische Strukturbrüche</strong> (<code>kind === &quot;break&quot;</code>) in den Quartalszeitreihen von EuGH und EuG. Frühe Signale ohne Bootstrap-Prüfung erscheinen hier nicht. Datenstand: <strong>'+asof+'</strong> · Zeitraum: <strong>'+startYear+'–'+endYear+'</strong>'+modelLine+'.</p>'+ 
    '<h3>1. Daten direkt aus InfoCuria / LawDB (<code>discovery/export.py</code>)</h3>'+ 
    '<p>Alle Rohdaten stammen aus einer konsistenten Read-Only-Snapshot-Transaktion (<code>REPEATABLE READ</code>):</p>'+ 
    '<ul>'+ 
      '<li><strong>Gericht:</strong> <code>courts.slug IN (&#39;eugh&#39;, &#39;eug&#39;)</code> → angezeigt als EuGH bzw. EuG.</li>'+ 
      '<li><strong>Entscheidungstyp:</strong> <code>decision_type IN (&#39;ARRET&#39;, &#39;ARRET_DR&#39;, &#39;ARRET_NP&#39;, &#39;ARRET_EXT&#39;, &#39;JUDG&#39;, &#39;JUDGMENT&#39;)</code>. Verweise (z.&nbsp;B. <code>ARRET_REF</code>) und Beschlüsse sind ausgeschlossen.</li>'+ 
      '<li><strong>Stichtag:</strong> <code>decision_date &lt;= Stichtag</code> (<code>--through</code>). In die Signalerkennung gehen nur <strong>vollständig abgeschlossene Quartale</strong> ein.</li>'+ 
      '<li><strong>Rechtsgebiete:</strong> Amtliche Codes aus <code>subject_matter_codes</code> und deutsche Bezeichnungen aus <code>subject_matter_labels</code> (Rückfallwert: Code).</li>'+ 
      '<li><strong>Deutscher Volltext:</strong> <code>decision_expressions</code> mit <code>language=&#39;de&#39;</code> und <code>variant=&#39;full_text&#39;</code> (verknüpft über <code>document_contents</code>).</li>'+ 
    '</ul>'+ 
    '<h3>2. Textsegmentierung &amp; eingesetzte RegEx-Filter</h3>'+ 
    '<p>Aus dem deutschen Volltext werden die relevanten Abschnitte abgetrennt und Störartefakte herausgefiltert. Folgende reguläre Ausdrücke und Wortfilter kommen dabei direkt zum Einsatz:</p>'+ 
    '<h4>Abschnittserkennung in <code>discovery/export.py</code></h4>'+
    '<pre>'+esc(String.raw`REASONS   = (?im)^\s*(?:[IVX]+[. –-]+)?(?:Würdigung (?:durch |seitens )?(?:den |des )?Gericht(?:s|shof(?:s|es)?)|rechtliche Würdigung|Entscheidungsgründe|zur Begründetheit|zur Sache)\s*:?\s*$
QUESTION  = (?im)^\s*(?:zu den (?:Vorlage)?fragen|zur (?:ersten |zweiten |dritten )?(?:Vorlage)?frage|zur Klage|zum Rechtsmittel)\s*:?\s*$
COSTS     = (?im)^\s*(?:Kosten(?:entscheidung)?|Zu den Kosten)\s*:?\s*$
OPERATIVE = (?i)aus diesen Gründen (?:hat|entscheidet|erkennt|wird)\b
REFERENZ  = ^Der vollständige Wortlaut eines für die .Stahlträger  (oder Text ∈ {"auszug", "tenor", "urteil"})
TENOR     = (?im)^tenor\s*:?$`) +'</pre>'+
    '<p>Einträge ohne Text (<code>missing</code>) oder reine Verweise (<code>reference</code>) werden nicht in die Textanalyse aufgenommen. Für den Bereich „Erkannte Gründe“ (<code>reasons_text</code>) übernimmt <code>discovery/phrase_source.py</code> nur Segmente der Typen <code>reasons</code>, <code>admissibility</code> und <code>jurisdiction</code>.</p>'+
    '<h4>Formulierungs-Tokenisierung in <code>discovery/phrases.py</code></h4>'+
    '<pre>'+esc(String.raw`_TOKEN  = [^\W\d_]+|\d+|[.!?;:\r\n]
_MARGIN = (?m)^[ \t]*(?:\(\d+\)|\d+[.)]?)[ \t]+`) +'</pre>'+
    '<p>Randnummern werden durch gleich lange Leerzeichen ersetzt, damit Fundstellen-Offsets unverändert bleiben. Zahlen werden als <code>#</code> normiert. Abkürzungen (<code>art, abs, rn, randnr, randnrn, nr, nrn, s, vgl, bzw, buchst, lit, dr, prof</code>) unterbrechen keinen Satz. Reine Funktionswortfolgen und offene Endungen (<code>_OPEN_END</code>, <code>_FUNCTION</code>) werden verworfen.</p>'+
    '<h4>Themen-Filter &amp; Belegsuche in <code>discovery/topics.py</code> / <code>discovery/build.py</code></h4>'+
    '<pre>'+esc(String.raw`_ARTIFACT     = (?:[a-zäöü]*nungnr|derkanzler[a-z]*|rechtssachen?[ctf]|nachanhörung[a-zäöü]*|erstekammer|aufgrundderprozessakten|dergerichtshof[a-z]*|eurlex|nbsp|ampnbsp|cellar|doclang|docid|celex)
token_pattern = (?u)\b[^\W\d_]{4,}\b   (TfidfVectorizer)
WORD          = [^\W\d_]+              (Belegposition in build.py, ss ↔ ß)`) +'</pre>'+
    '<p>Groß-/Kleinschreibung sowie <code>ß</code>, <code>ẞ</code> und <code>ss</code> werden vereinheitlicht. Kopfzeilen-Artefakte (<code>{&quot;juridique&quot;, &quot;avis&quot;, &quot;important&quot;}</code>), rein formale Label-Kombinationen (<code>_FORMAL</code>) und zu allgemeine Themenlabels (<code>_GENERIC</code>) werden in <code>keep_labels()</code> ausgefiltert.</p>'+ 
    '<h3>3. Berechnete Zeitreihen (<code>discovery/build.py</code>)</h3>'+ 
    '<p>Auf Basis der Rohdaten und Textauszüge erzeugt <code>build.py</code> Quartalszeitreihen <code>[Gesamt, Bezugsgröße, Treffer]</code> getrennt für EuGH und EuG:</p>'+ 
    '<div class="bModalScroll"><table><thead><tr><th>Reihenart</th><th>Quelle</th><th>Bezugsgröße (Nenner)</th><th>Aufnahme- &amp; Testregeln</th></tr></thead><tbody>'+ 
      '<tr><td><strong>Rechtsgebiet</strong></td><td>Direkt aus InfoCuria (<code>subject_matter_labels</code>)</td><td>Urteile mit mind. einer Rechtsgebietsangabe</td><td>Mind. 5 Urteile. Testfamilie je Gericht.</td></tr>'+ 
      '<tr><td><strong>Thema</strong></td><td>Berechnet per Themenmodell (<code>topics.py</code>)</td><td>Auswertbare deutsche Texte (<code>text</code>)</td><td>Mind. 5 Urteile; pro Rechtsgebiet (≥ 150 Urteile) Top 8.</td></tr>'+ 
      '<tr><td><strong>Formulierung</strong></td><td>Berechnet als 3–8-Wort-Folge (<code>phrases.py</code>)</td><td>Auswertbare Texte in <code>reasons_text</code> bzw. <code>full_text</code></td><td>Mind. 5 Urteile; pro Rechtsgebiet (≥ 150 Urteile) Top 12. Reihen aus <code>recent</code>, <code>historic</code> oder <code>retained</code> ohne Signaltest.</td></tr>'+ 
    '</tbody></table></div>'+ 
    '<h3>4. Statistische Brucherkennung (<code>discovery/signals.py</code>)</h3>'+ 
    '<ol>'+ 
      '<li><strong>Abdeckungsgrenze:</strong> Quartale mit weniger als 80&nbsp;% Textabdeckung (<code>5 * available &gt;= 4 * total</code>) unterbrechen die Reihe strikt — über Datenlücken hinweg werden keine Brüche gesucht.</li>'+ 
      '<li><strong>Blockbildung:</strong> Betrachtet werden nur zusammenhängende Blöcke mit mindestens 8 aktiven Quartalen, mindestens 60 Beobachtungen (<code>n &gt;= 60</code>) und echter Variation (<code>0 &lt; h &lt; n</code>).</li>'+ 
      '<li><strong>Bruchpunktsuche (PELT):</strong> Der PELT-Algorithmus (<code>min_size=4, jump=1</code>) minimiert die negative binomiale Log-Likelihood mit BIC-Strafe <code>log(n)</code>.</li>'+ 
      '<li><strong>Segmentvergleich &amp; Bonferroni:</strong> Jedes Segment benötigt mind. 4 aktive Quartale und 30 Beobachtungen. Der zweiseitige exakte Fisher-Test wird mit <code>2 * len(runs) * trials</code> multipliziert (<code>length - 7</code> bei einem Bruch bzw. <code>C(length - 5, 3)</code> bei mehreren Brüchen).</li>'+ 
      '<li><strong>Rand-Schutz:</strong> Liegt der Bruch genau 4 Quartale vom Blockrand entfernt und ist ein anderer Schnitt um mehr als <code>log(n + m)</code> besser, wird er als Randartefakt verworfen.</li>'+ 
      '<li><strong>Bootstrap-Stabilität:</strong> 500 parametrische Bootstrap-Läufe (fester Seed <code>202612</code>) simulieren Treffer bei festen Quartalsumfängen aus den geschätzten Segmentraten. Ein Bruch wird nur behalten, wenn er in mindestens <strong>80&nbsp;%</strong> der Läufe innerhalb von ±2 Quartalen erneut gefunden wird.</li>'+ 
      '<li><strong>Multiples Testen (FDR):</strong> Getrennt je Testfamilie und Signalart erfolgt die Korrektur nach Benjamini-Hochberg (<strong>q&nbsp;≤&nbsp;0,05</strong> für die Anzeige) sowie zusätzlich nach Benjamini-Yekutieli (<code>by_q</code>) als strengere Sensitivitätskennzahl.</li>'+ 
      '<li><strong>Effektgröße:</strong> Die Änderung in Prozentpunkten (Pp.) wird mit einem beschreibenden Newcombe-95-%-Konfidenzintervall auf Basis von Wilson-Grenzen ausgegeben.</li>'+ 
    '</ol>'+ 
    '<h3>5. Grenzen &amp; Pflegehinweis</h3>'+ 
    '<ul>'+ 
      '<li>Alle Strukturbrüche sind <strong>explorativ</strong>. Auch Änderungen des Fallmixes, neue Verfahrensarten oder eine veränderte Übersetzungspraxis können einen Bruch auslösen.</li>'+ 
      '<li>Bei Änderungen an <code>discovery/signals.py</code>, <code>discovery/build.py</code>, <code>discovery/export.py</code>, <code>discovery/phrases.py</code>, <code>discovery/phrase_source.py</code> oder <code>discovery/topics.py</code> muss diese Dokumentation synchron angepasst werden.</li>'+ 
    '</ul>';
}
function topicsMethod(){
  // Ältere Exporte können die Modellangabe auslassen. Dann nur gemeinsame Merkmale erklären.
  const model=db.model||'';
  const assignment=model.includes('NMF')
    ? 'Das Programm sucht Wörter, die oft zusammen vorkommen und für eine Gruppe besonders typisch sind. Es vergibt bis zu zwei Themen je Urteil, wenn auch das zweite gut passt.'
    : model.includes('E5')
    ? 'Das Programm vergleicht die Bedeutung von Textausschnitten mit den typischen Inhalten jeder Gruppe. Es wählt das ähnlichste Thema aus.'
    : 'Das Programm vergleicht die verfügbaren Texte und fasst ähnliche Inhalte zu Themen zusammen.';
  return `
    <p class="bModalLead">Hier zählt das <strong>Urteil</strong>. Steht etwa in fünf Absätzen etwas über Fluggastrechte, zählt das Urteil für dieses Thema höchstens einmal. Unter „Textstellen“ kannst du die einzelnen Abschnitte untersuchen.</p>
    <h3>Wer legt die Kategorien fest?</h3>
    <p><strong>Rechtsgebiete</strong> übernimmt LawDB aus den Angaben der EU-Gerichte bei CURIA. Ein Urteil kann zu mehreren Rechtsgebieten gehören.</p>
    <p><strong>Themen</strong> ermittelt LawDB automatisch aus den verfügbaren deutschen Urteilstexten, möglichst aus den Entscheidungsgründen. ${assignment} Typische Wörter bilden den Namen der Gruppe. Auch ähnliche Formulierungen in ganz unterschiedlichen Fällen können zu einer gemeinsamen Zuordnung führen.</p>
    <h3>Wie lese ich die Prozentwerte?</h3>
    <p>Für ein Thema zählen wir, wie viele Urteile des Gerichts im jeweiligen Zeitraum zum Thema gehören. Wir teilen diese Zahl durch die Zahl der Urteile mit auswertbarem Text. Wenn du ein Rechtsgebiet auswählst, zählen nur Urteile aus diesem Gebiet.</p>
    <p>Bei einer Reihe zu einem Rechtsgebiet bilden alle Urteile mit mindestens einer Rechtsgebietsangabe die Grundlage. Von beispielsweise 100 Urteilen haben 80 eine solche Angabe. Gehören 20 zum Verkehrsrecht, zeigt die Grafik 20 von 80, also <strong>25 %</strong>. Wegen Mehrfachzuordnungen können sich die Anteile auf über 100 % summieren.</p>
    <h3>Was bedeutet die Nähe auf der Karte?</h3>
    <p>Jeder Punkt steht für ein Urteil. Die Karte verdichtet viele Textmerkmale auf zwei Richtungen. Nahe Punkte können auf ähnliche Texte hindeuten, auch wenn die Gerichte unterschiedlich entschieden haben. Durch die Vereinfachung können Abstände täuschen.</p>
    <p>Die Karte zeigt pro Urteil nur das erste zugeordnete Thema. In den Zeitreihen zählen alle Zuordnungen. Der Filter „Thema auf der Karte“ verändert nur die Karte.</p>
    <details><summary>Welche Reihen werden angezeigt?</summary><p>Ein Thema erscheint ab fünf Treffern. Für einzelne Rechtsgebiete mit mindestens 150 Urteilen zeigen wir bis zu acht der häufigsten Themen. Ein fehlender Eintrag kann also auch ein seltenes Thema sein.</p>
    ${model?'<p>Verwendetes Modell: '+esc(model)+'</p>':''}</details>`;
}

function passagesMethod(){
  // Die Textstellen haben einen eigenen Datenstand und sind auch ohne latest.json nutzbar.
  return `
    <p class="bModalLead">Ein Urteil kann mehrere Fragen behandeln. Geht es etwa zuerst darum, ob eine Klage zulässig ist, und später um eine Entschädigung, kannst du beide Abschnitte getrennt finden.</p>
    <h3>Wie entsteht eine Textstelle?</h3>
    <p>LawDB teilt die deutschen Urteilstexte anhand von Überschriften, Randnummern und Absätzen in Abschnitte von meist 150 bis 400 Wörtern. Ein Abschnitt kann mehrere Randnummern umfassen. Erkannte Kostenabschnitte und der abschließende Entscheidungssatz (Tenor) bleiben bei der Themenbildung außen vor. Die Zuordnung von Überschriften und Randnummern kann fehlerhaft sein.</p>
    <h3>Wie bekommt ein Abschnitt sein Thema?</h3>
    <p>Ein Programm vergleicht den Inhalt von bis zu 16.000 unterschiedlichen Textstellen und gruppiert ähnliche Stellen. Für eine weitere Stelle schaut es sich die fünf ähnlichsten Beispiele an. Mindestens drei müssen zum gleichen Thema gehören und mindestens eines davon muss der neuen Stelle ausreichend ähnlich sein. Sonst bleibt sie „Ohne Zuordnung“.</p>
    <p>Innerhalb großer Themen bilden Abschnitte mit ähnlicher Wortwahl aus mindestens drei Urteilen ein Unterthema. Die „Themenbreite“ zeigt, in wie vielen verschiedenen Urteilen der gesamten Auswertung ein Thema vorkommt. Themen und Nummern können sich bei einer neuen Auswertung ändern.</p>
    <h3>Warum gibt es mehr Fundstellen als Urteile?</h3>
    <p>Angenommen, in einem Jahr passen zwei von 100 untersuchten Urteilen zu deiner Suche. Das erste enthält drei passende Abschnitte, das zweite einen. Das ergibt <strong>vier Fundstellen in zwei Urteilen</strong>. Die Jahresgrafik zeigt deshalb <strong>2 %</strong>. Gericht und Rechtsgebiet bestimmen, welche Urteile mit Textstellen als Vergleichsgruppe zählen.</p>
    <h3>Was findet die Suche?</h3>
    <p>Das Suchfeld prüft Angaben wie Aktenzeichen, Rechtsgebiet und Themenbezeichnung. Den Wortlaut der Abschnitte durchsucht es nicht.</p>
    <p class="bModalNote">Der Filter „Prozessuale Frage“ beruht auf typischen Wendungen im Text oder in Überschriften. Auch wenn nur eine Partei die Zulässigkeit bestreitet, kann die Stelle als Treffer erscheinen. Prüfe im Original, wer sich äußert und was das Gericht entschieden hat.</p>`;
}

// Ein gemeinsamer Dialog für diese Seiten. Erst beim Öffnen den aktuellen Datenstand lesen.
const pageMethods={
  sprache:()=>phraseMethod()+signalDescription(),
  brueche:breaksMethod,
  themen:topicsMethod,
  passagen:passagesMethod
};
$('phraseOpen').onclick=()=>{
  $('phraseBody').innerHTML=pageMethods[state.page]();
  $('phraseModal').showModal();
  $('phraseBody').scrollTop=0;
};
$('phraseClose').onclick=()=>$('phraseModal').close();
$('phraseModal').onclick=e=>{if(e.target===$('phraseModal'))e.target.close()};

function signalDescription(){
  if(db.phraseCatalog)return signalMethod();
  return '<h3>Wie entstehen die Hinweise?</h3><p>PELT sucht anhand der binomialen Log-Likelihood nach Veränderungen. Wir verlangen mindestens vier Quartale und 30 Beobachtungen je Seite. Bei weniger als 80 % Abdeckung unterbrechen wir die betrachtete Zeitreihe. Der exakte Fisher-Test wird für die Bruchpunktsuche nach Bonferroni und über die Reihen nach Benjamini und Hochberg korrigiert. Wir zeigen Strukturbrüche bis q = 0,05, deren Zeitpunkt in mindestens 80 von 100 parametrischen Bootstrap-Wiederholungen um höchstens zwei Quartale abweicht. Die zeitliche Stabilität des Strukturbruchs gibt den Anteil dieser Wiederholungen an. Sie beschreibt, wie robust die zeitliche Einordnung unter den Modellannahmen ist. Frühe Signale vergleichen die letzten vier mit den vorherigen zwölf abgeschlossenen Quartalen bei q ≤ 0,10, ohne Stabilitätstest. Pp. steht für Prozentpunkte.</p>';
}
function method() {
  const years={};
  const summary=[];
  for(const [court,data] of Object.entries(db.coverage)) {
    const [n,a]=sum(data);
    summary.push([court,num(n),num(a),pct(a,n)]);
    data.forEach(([x,y],i)=>{
      const year=db.quarters[i].slice(0,4);
      const row=years[year]??={};
      const t=row[court]??=[0,0];
      t[0]+=x;t[1]+=y;
    });
  }
  $('method').innerHTML=table(['Gericht','Urteile','Auswertbar','Abdeckung'],summary)+
    '<h3>Abdeckung nach Entscheidungsjahr</h3>'+table(['Jahr','EuGH','EuG'],Object.keys(years).reverse().map(y=>[y,...['EuGH','EuG'].map(c=>{
      const [n,a]=years[y][c]||[0,0];
      return n?num(a)+' / '+num(n)+' · '+pct(a,n):'–';
    })]))+
    (db.sections?'<h3>Textgrundlage</h3><p>Bei '+num(db.sections.reasons||0)+' Urteilen kennzeichnet eine Überschrift den Beginn der Gründe. Bei '+num(db.sections.partial||0)+' weiteren Texten beginnt der Auszug beispielsweise mit den Vorlagefragen. Bei '+num(db.sections.unsegmented||0)+' Urteilen war der Beginn nicht zuverlässig erkennbar. Diese Texte können auch Sachverhalt und Parteivorbringen enthalten. Bei '+num(db.sections.operative||0)+' Urteilen ist der Tenor vorhanden, die Gründe sind nicht eindeutig erkennbar. Auch diese Urteile fließen in die Textanalyse ein.</p><p>Für '+num(db.sections.missing||0)+' Urteile fehlt der deutsche Text. Bei '+num(db.sections.reference||0)+' weiteren Einträgen liegt nur ein Verweis ohne Urteilstext vor. Es gilt keine Mindestlänge für einen Urteilstext.</p><p>Suche und Auswertung behandeln „ß“, „ẞ“ und „ss“ gleich. Die Belege zeigen die Originalschreibweise.</p>':'')+
    '<h3>Wie lese ich die Zeitreihen?</h3><p>Bei Themen und Formulierungen teilen wir die Zahl der Urteile mit einem Treffer durch die Zahl der auswertbaren Texte in der Gruppe. Bei CURIA-Rechtsgebieten ist die Bezugsgröße die Zahl der Urteile mit mindestens einer Rechtsgebietsangabe. Das letzte Quartal kann unvollständig sein. Nur abgeschlossene Quartale gehen in die Signalprüfung ein. Zeiträume ohne auswertbare Texte bleiben leer. Die Reihen für beide Gerichte sind getrennt. Bei einem Rechtsgebietsfilter wird die Auswahl auf die dafür berechneten Reihen beschränkt.</p>'+
    phraseMethod()+signalDescription()+
    (db.model?'<h3>Themenmodell</h3><p>'+esc(db.model)+'</p>':'')+
    '<h3>Grenzen der Interpretation</h3><p>Fehlende Texte, nachträgliche Ergänzungen und veränderte Fallzahlen beeinflussen die Zeitreihen. Die Ausschnitte dienen der Orientierung. Prüfe die Argumentation im vollständigen Urteil auf LawDB. Der Zeitpunkt eines Signals gibt den Zeitraum der Veränderung an.</p>';
}
function render() {
  const filters=new URLSearchParams(location.hash.slice(1));
  const keys=[...Persons.keys,...participationKeys,...passageKeys,'page','key','q','scope','court','subject','topic','kind','direction','from','ykind','ylabel','ycourt','yfrom','yto','ylines','yscale'];
  const previousPage=state?.page;
  state=Object.fromEntries(keys.filter(key=>filters.has(key)).map(key=>[key,filters.get(key)]));
  if(!Object.hasOwn(pages,state.page)) state.page='bericht';
  if(previousPage!==state.page&&$('phraseModal').open)$('phraseModal').close();
  const [title,heading,description]=pages[state.page];
  document.title=title+' · LawDB Discovery';
  navigation();
  const persons=state.page==='personen';
  $('personen').hidden=!persons;
  const participation=state.page==='beteiligung';
  $('beteiligung').hidden=!participation;
  const passages=state.page==='passagen';
  $('passagen').hidden=!passages;
  if(!db&&!passages&&!participation&&!persons){
    $('content').hidden=true;
    $('status').hidden=false;
    return;
  }
  $('content').hidden=false;
  $('status').hidden=true;
  const stamp=(passages||participation||persons)?'':('<span class="tag">Datenstand '+esc(db.asof)+'</span>');
  $('intro').innerHTML=stamp+'<h1>'+heading+'</h1><p>'+description+'</p>';
  const corpus=state.page==='korpus', annual=state.page==='jahre';
  const language=state.page==='sprache';
  $('phraseInfo').hidden=!Object.hasOwn(pageMethods,state.page);
  $('controls').hidden=$('grid').hidden=corpus||annual||passages||participation||persons;
  $('method').hidden=!corpus;
  $('jahre').hidden=!annual;
  $('atlas').hidden=persons||participation||passages||!db;
  if(persons)return renderPersons(state,change);
  if(participation)return renderParticipation(state,change);
  if(db)atlas();
  if(passages) return renderPassages(state);
  if(corpus) return method();
  if(annual) return renderYears(db,state,change);
  const changes=['bericht','brueche'].includes(state.page);
  $('signalControls').hidden=!changes;
  if(changes){
    const years=[...new Set(db.quarters.map(q=>q.slice(0,4)))].reverse();
    $('from').innerHTML='<option value="">Alle Jahre</option>'+years.map(y=>'<option>'+esc(y)+'</option>').join('');
    for(const id of ['kind','direction','from']) $(id).value=state[id]||'';
  }
  // Eine alte Direktverknüpfung kann nur den Reihenschlüssel enthalten.
  // Explizite Filter haben Vorrang, auch wenn der Schlüssel veraltet ist.
  $('scopeControl').hidden=!language||!db.phraseCatalog;
  $('court').options[0].hidden=$('court').options[0].disabled=language;
  if(language){
    const linked=state.key&&db.series.find(r=>r.type==='Formulierung'&&r.key===state.key);
    if(!['EuGH','EuG'].includes(state.court))state.court=linked?.court||'EuGH';
    if(!['reasons','all'].includes(state.scope))state.scope=linked?.scope||'reasons';
    $('scope').options[1].textContent=allLabel();
    $('scope').value=state.scope;
  }
  $('court').value=state.court||'';
  if($('search').value!==(state.q||'')) $('search').value=state.q||'';
  const pool=db.series.filter(r=>(!state.court||r.court===state.court) && (
    state.page==='themen'?r.type!=='Formulierung':language?r.type==='Formulierung'&&(!db.phraseCatalog||r.scope===state.scope):
    r.signals.some(s=>state.page==='bericht'||s.kind==='break')));
  const subjects=[...new Set(pool.map(r=>r.subject).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de'));
  $('subject').innerHTML='<option value="">Gesamtkorpus</option>'+subjects.map(s=>'<option>'+esc(s)+'</option>').join('');
  $('subject').value=state.subject||'';
  const query=searchText(state.q);
  rows=pool.filter(r=>(r.subject||'')===(state.subject||'') && searchText(r.label).includes(query)
    && (!changes||((!state.kind||r.type===state.kind)&&last(r))));
  rows.sort((a,b)=>changes?last(b).index-last(a).index||Math.abs(delta(last(b)))-Math.abs(delta(last(a))):b.stats[2]-a.stats[2]);
  selected=rows.find(r=>r.key===state.key)||rows[0];
  $('count').textContent=num(rows.length)+(rows.length===1?' Zeitreihe · ':' Zeitreihen · ')+(changes?'Nach Zeitpunkt':'Nach Trefferzahl');
  $('list').innerHTML=rows.map((r,i)=>{
    const s=last(r);
    return '<button class="item" data-i="'+i+'" aria-pressed="'+(r===selected)+'"><span class="tag">'+esc([r.court,r.type,scopeLabel(r)].filter(Boolean).join(' · '))+'</span><strong>'+esc(r.label)+'</strong><small>'+(s?esc(db.quarters[s.index])+' · '+(s.kind==='break'?'Bruch':'Frühes Signal')+' · <span class="delta">'+diff(s)+'</span>':num(r.stats[2])+' Urteile')+'</small></button>';
  }).join('');
  $('list').scrollTop=0;
  const active=$('list').querySelector('[aria-pressed=true]');
  if(active) $('list').scrollTop=active.getBoundingClientRect().top-$('list').getBoundingClientRect().top-60;
  detail();
}
let quarterResize;
function chart(r) {
  const host=$('chart');

  const data=r.quarters, start=data.findIndex(([n])=>n>0);
  if(start<0) return;
  const end=data.length-1;
  let index=Math.max(start,Math.min(end,last(r)?.index??end));
  host.innerHTML='<div class="quarterBar">'+
    '<button type="button" id="prevQuarter" aria-label="Voriges Quartal">←</button>'+
    '<div id="quarterReading" aria-live="polite" aria-atomic="true"></div>'+
    '<button type="button" id="nextQuarter" aria-label="Nächstes Quartal">→</button></div>'+
    '<div id="quarterSlider" tabindex="0" role="slider" aria-label="Quartal auswählen" aria-valuemin="'+start+'" aria-valuemax="'+end+'"></div>'+
    '<small class="legend">Anteil je Quartal · Gestrichelt: Signal · Beige: unter 80 % Abdeckung</small>';
  const slider=$('quarterSlider');
  let w=0,step=0;
  const h=216, x=i=>52+step*(i-start+.5);
  const peak=Math.min(100,Math.max(1,Math.ceil(Math.max(...data.map(([,a,b])=>a?100*b/a:0)))));
  const y=v=>h-190*v/peak;
  function paint(){
    const width=Math.max(270,Math.round(host.clientWidth));
    if(width===w)return;
    w=width;
    step=(w-68)/(data.length-start);
    const svg=['<svg aria-hidden="true" class="chart" viewBox="0 0 '+w+' 248">'];
    for(let i=0;i<=4;i++){
      const v=peak*i/4;
      svg.push('<path d="M52 '+y(v)+'H'+(w-16)+'" stroke="#d4dad7"/><text x="46" text-anchor="end" y="'+(y(v)+4)+'">'+decimal(v)+' %</text>');
    }
    let line='',connected=false;
    const interval=Math.max(1,Math.ceil((data.length-start)/Math.max(3,Math.floor((w-68)/64))/4));
    data.forEach(([n,a,b],i)=>{
      if(i<start) return;
      if((i-start)%(interval*4)===0&&x(i)<w-18) svg.push('<text x="'+x(i)+'" y="237" text-anchor="middle">'+esc(db.quarters[i].slice(0,4))+'</text>');
      if(n&&a/n<.8) svg.push('<rect x="'+(x(i)-step/2)+'" y="26" width="'+step+'" height="190" fill="#f9e5cf"/>');
      if(a) {
        line+=(connected?'L':'M')+x(i)+' '+y(100*b/a);
        svg.push('<circle cx="'+x(i)+'" cy="'+y(100*b/a)+'" r="1.8" fill="#006b60"/>');
      }
      connected=!!a;
    });
    svg.push('<path d="'+line+'" fill="none" stroke="#006b60" stroke-width="1.7"/>');
    for(const s of signals(r)) svg.push('<path d="M'+x(s.index)+' 22V216" stroke="#a74320" stroke-width="2" stroke-dasharray="4 3"/>');
    slider.innerHTML=svg.join('')+
      '<g id="quarterGuide"><path d="M0 20V222" stroke="currentColor" stroke-width="2"/>'+
      '<circle id="quarterPoint" r="6" stroke="white" stroke-width="2.5" fill="currentColor"/></g></svg>';
    select(index);
  }
  function select(next){
    index=Math.min(end,Math.max(start,next));
    const [,a,b]=data[index];
    const period=db.quarters[index], fraction=pct(b,a);
    const counts=a?num(b)+' von '+num(a)+(a===1?' Urteil':' Urteilen'):'Keine auswertbaren Urteile';
    $('quarterGuide').setAttribute('transform','translate('+x(index)+' 0)');
    $('quarterPoint').setAttribute('cy',a?y(100*b/a):0);
    $('quarterPoint').setAttribute('visibility',a?'visible':'hidden');
    $('quarterReading').innerHTML='<strong>'+esc(period)+'</strong> <b>'+fraction+'</b><span>'+counts+'</span>';
    slider.setAttribute('aria-valuenow',index);
    slider.setAttribute('aria-valuetext',period+' · '+counts+(a?' · '+fraction:''));
    $('prevQuarter').disabled=index===start;
    $('nextQuarter').disabled=index===end;
  }
  function atPointer(event){
    const bounds=slider.getBoundingClientRect();
    if(!bounds.width) return;
    const position=(event.clientX-bounds.left)*w/bounds.width;
    const next=Math.max(start,Math.min(end,start+Math.floor((position-52)/step)));
    if(next!==index) select(next);
  }
  slider.onpointerdown=event=>{
    if(event.isPrimary===false) return;
    if(event.pointerType==='touch') slider.setPointerCapture(event.pointerId);
    atPointer(event);
  };
  slider.onpointermove=event=>{
    if(event.isPrimary!==false) atPointer(event);
  };
  slider.onkeydown=event=>{
    const moves={ArrowLeft:index-1,ArrowDown:index-1,ArrowRight:index+1,ArrowUp:index+1,
      PageUp:index+4,PageDown:index-4,Home:start,End:end};
    if(!Object.hasOwn(moves,event.key))return;
    event.preventDefault();
    select(moves[event.key]);
  };
  $('prevQuarter').onclick=()=>select(index-1);
  $('nextQuarter').onclick=()=>select(index+1);
  quarterResize=paint;
  paint();
}
function example(e) {
  const label=esc(e.case_number||e.ecli||e.date);
  const ref=/^https:\/\/(?:www\.)?lawdb\.eu\//i.test(e.url)?'<a href="'+esc(e.url)+'" target="_blank" rel="noopener">'+label+' ↗</a>':label;
  return '<blockquote>'+ref+' <small>'+esc(e.date)+' · '+esc(e.ecli)+'</small><p>'+esc(e.snippet)+'</p></blockquote>';
}
const headers=['Quartal','Gesamt','Bezugsgröße','Treffer','Anteil'];
function detail() {
  quarterResize=null;
  const r=selected;
  if(!r) {
    $('detail').innerHTML='<h2>Keine passenden Reihen</h2><p>Ändere die Filter oder wähle einen anderen Bereich. Bei kleinen Fallzahlen können statistische Hinweise fehlen.</p>';
    return;
  }
  const [n,a,b]=r.stats;
  const metadata=r.type==='Rechtsgebiet';
  $('detail').innerHTML='<div class="topline"><span class="tag">'+esc([r.court,r.type,scopeLabel(r),r.subject].filter(Boolean).join(' · '))+'</span><div class="export-actions"><button id="exportSvg" title="Vektorgrafik, 180 mm breit">SVG ↓</button><button id="exportPng" title="180 mm breit, 300 dpi">PNG ↓</button><button id="csv">CSV ↓</button></div></div><p id="exportStatus" class="note" role="status" hidden></p><h2>'+esc(r.label)+'</h2>'+
    (r.selection?'<p class="note">'+esc(selectionLabels[r.selection])+
      (['recent','historic','retained'].includes(r.selection)?' · nur beschreibend, ohne Signaltest':'')+'</p>':'')+
    '<dl><div><dt>Treffer</dt><dd>'+num(b)+'</dd></div><div><dt>'+(metadata?'Urteile mit Rechtsgebiet':'Auswertbare Texte')+'</dt><dd>'+num(a)+'</dd></div><div><dt>Anteil</dt><dd>'+pct(b,a)+'</dd></div></dl>'+
    '<div id="chart"></div>'+
    signals(r).map((s,index)=>{
      const [h1,n1]=s.before,[h2,n2]=s.after;
      const relative=h1?(delta(s)>0?'+':'')+decimal(delta(s)*n1/h1)+' %':'nicht definiert (Ausgangswert 0 %)';
      const qText=q=>q<.001?'&lt; 0,001':q.toFixed(3).replace('.',',');
      return '<div class="signal"><b>'+(s.kind==='break'?'Strukturbruch':'Frühes Signal')+' · '+esc(db.quarters[s.index])+' · '+diff(s)+'</b><p>'+esc(db.quarters[s.start])+' – '+esc(db.quarters[s.index-1])+' im Vergleich zu '+esc(db.quarters[s.index])+' – '+esc(db.quarters[s.end-1])+'</p><p>'+pct(h1,n1)+' ('+h1+'/'+n1+') → '+pct(h2,n2)+' ('+h2+'/'+n2+')</p>'+
        '<p>Relative Änderung '+relative+'</p>'+
        (s.ci?'<p>95-%-Konfidenzintervall der Differenz bei festen Zeiträumen<br>'+decimal(s.ci[0])+' bis '+decimal(s.ci[1])+' Pp.</p>':'')+
        '<small>q (BH) '+qText(s.q)+(s.by_q!=null?' · q (BY) '+qText(s.by_q):'')+'</small>'+
        (s.kind==='break'?stabilityHint(s,index):'')+
        (s.examples?.length?'<details><summary>Belege zum Signal</summary>'+s.examples.map(example).join('')+'</details>':'')+'</div>';
    }).join('')+
    '<details><summary>Quartalswerte anzeigen</summary>'+table(headers,r.quarters.map(([n,a,h],i)=>[db.quarters[i],num(n),num(a),num(h),pct(h,a)]).reverse())+'</details>'+
    (r.examples?.length?'<h3>Aus den Urteilen</h3>'+r.examples.map(example).join(''):'');
  bindStabilityHints();
  chart(r);
  for(const format of ['svg','png']) {
    const button=$('export'+(format==='svg'?'Svg':'Png'));
    button.onclick=async()=>{
      const status=$('exportStatus');
      button.disabled=true; status.hidden=false; status.textContent='Grafik wird vorbereitet …';
      try { await LawDBChartExport.download(r,db,signals(r),format); status.textContent='Download vorbereitet · 180 mm'+(format==='png'?' · 300 dpi':' · Vektorgrafik'); }
      catch(error) { status.textContent='Export fehlgeschlagen: '+error.message; }
      finally { button.disabled=false; }
    };
  }
  $('csv').onclick=()=>{
    const csv=[headers.slice(0,4),...r.quarters.map((v,i)=>[db.quarters[i],...v])].map(row=>row.join(';')).join('\r\n');
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));
    link.download='lawdb-'+r.court+'-'+(r.scope?r.scope+'-':'')+r.label.replace(/[^\p{L}\d]+/gu,'-').slice(0,65)+'.csv';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
}
$('list').onclick=e=>{
  const button=e.target.closest('[data-i]');
  if(!button) return;
  $('list').querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
  selected=rows[Number(button.dataset.i)];
  button.setAttribute('aria-pressed','true');
  state.key=selected.key;
  history.replaceState(null,'',path({}));
  detail();
  if(window.innerWidth<=800) $('detail').scrollIntoView({block:'start'});
};
$('scope').onchange=e=>change({scope:e.target.value,key:'',subject:''});
$('court').onchange=e=>change({court:e.target.value,key:'',subject:''});
$('subject').onchange=e=>change({subject:e.target.value,key:'',kind:state.kind==='Rechtsgebiet'?'':state.kind});
for(const id of ['kind','direction','from']){
  $(id).onchange=e=>change({[id]:e.target.value,key:'',subject:id==='kind'&&e.target.value==='Rechtsgebiet'?'':state.subject});
}
$('search').oninput=e=>change({q:e.target.value,key:''});
$('clear').onclick=()=>change({topic:'',court:'',scope:'',subject:'',q:'',key:'',kind:'',direction:'',from:''});
window.addEventListener('resize',()=>{if(!$('grid').hidden) quarterResize?.()});
async function getLatest(){
  if(typeof DecompressionStream!=='undefined'){
    try{
      const gz=await fetch('data/latest.json.gz',{cache:'no-cache'});
      if(gz.ok) {
        const blob=await gz.blob();
        const stream=new Uint8Array(await blob.slice(0,2).arrayBuffer())[0]===31 ?
          blob.stream().pipeThrough(new DecompressionStream('gzip')) : blob.stream();
        return await new Response(stream).json();
      }
    }catch{ /* Load the plain JSON if compression is unavailable. */ }
  }
  const response=await fetch('data/latest.json',{cache:'no-cache'});
  if(!response.ok) throw new Error(response.status);
  return response.json();
}
async function load(){
  // Auch bei einem Archivabruf ohne URL-Fragment die Beteiligungsdaten erfassen.
  loadParticipationData();
  $('content').hidden=true;
  $('status').hidden=false;
  $('status').textContent='Daten werden geladen …';
  render();
  try {
    const data=await getLatest();
    data.series.forEach(r=>{
      r.stats=sum(r.quarters);
      r.signals??=[];
    });
    db=data;
    if(['passagen','beteiligung','personen'].includes(state.page)) return;
    $('content').hidden=false;
    render();
    $('status').hidden=true;
  }catch(error){
    db=null;
    $('content').hidden=!['passagen','beteiligung','personen'].includes(state.page);
    $('status').hidden=['passagen','beteiligung','personen'].includes(state.page);
    $('status').innerHTML='Derzeit sind keine Daten abrufbar. <a href="">Erneut laden</a>';
    console.error(error);
  }
}
let passageIndex=loadPassageIndex();
window.addEventListener('hashchange',render);
load();

function atlas(){
  const visible=state.page==='themen' && db.map?.length;
  $('atlas').hidden=!visible;
  if(!visible) return;
  const query=searchText(state.q);
  const matches=db.map.filter(([,,court,,,,label,subjects])=>
    (!state.court||state.court===court) && (!state.subject||subjects.includes(state.subject)) &&
    (!query||[label,...subjects].some(t=>searchText(t).includes(query))));
  const options=[...new Set(matches.map(p=>p[6]))].sort((a,b)=>a.localeCompare(b,'de'));
  const select=$('mapTopic');
  select.innerHTML='<option value="">Alle Themen</option>'+options.map(t=>'<option>'+esc(t)+'</option>').join('');
  if(options.includes(state.topic)) select.value=state.topic;
  select.onchange=()=>change({topic:select.value});
  const points=matches.filter(p=>!select.value||p[6]===select.value);
  $('mapCount').textContent=num(points.length)+(points.length===1?' Urteil':' Urteile');
  const canvas=$('plot'), marker=$('marker'), tip=$('tip'), panel=$('mapLink');
  const w=canvas.clientWidth,h=canvas.clientHeight,dpi=Math.min(window.devicePixelRatio||1,2);
  canvas.width=w*dpi; canvas.height=h*dpi;
  const ctx=canvas.getContext('2d');
  ctx.scale(dpi,dpi);
  ctx.globalAlpha=points.length>2000 ? .5 : .8;
  const coords=points.map(([x,y,court])=>{
    x=10+x*(w-20);y=10+y*(h-20);
    ctx.fillStyle=court==='EuGH'?'#006b60':'#a74320';
    ctx.beginPath();
    ctx.arc(x,y,points.length>2000?1.7:3,0,2*Math.PI);
    ctx.fill();
    return [x,y];
  });
  let chosen=-1;
  marker.hidden=tip.hidden=true;
  panel.textContent=points.length?'Wähle einen Punkt für Details.':'Keine Urteile für diese Filter.';
  function show(i,pin){
    marker.hidden=tip.hidden=i<0;
    if(i<0) return;
    const [x,y]=coords[i];
    const [,,court,date,number,url,topic]=points[i];
    const name=[court,number,date].filter(Boolean).join(' · ');
    marker.style.left=x+'px';
    marker.style.top=y+'px';
    tip.textContent=name+' — '+topic;
    tip.style.left=Math.max(0,Math.min(x+12,w-tip.offsetWidth))+'px';
    tip.style.top=(y>h/2?Math.max(0,y-tip.offsetHeight-12):y+12)+'px';
    if(pin) {
      chosen=i;
      const link=/^https:\/\/(?:www\.)?lawdb\.eu\//i.test(url)?'<a target="_blank" rel="noopener" href="'+esc(url)+'">'+esc(name)+' ↗</a>':esc(name);
      panel.innerHTML=link+' · '+esc(topic);
    }
  }
  function nearest(e){
    let best=-1, distance=225;
    for(let i=0;i<coords.length;i++){
      const d=(coords[i][0]-e.offsetX)**2+(coords[i][1]-e.offsetY)**2;
      if(d<distance){best=i;distance=d}
    }
    return best;
  }
  canvas.onpointermove=e=>{
    const i=nearest(e);
    canvas.style.cursor=i<0?'default':'pointer';
    show(i,false);
  };
  canvas.onpointerleave=()=>{show(chosen,false);tip.hidden=true};
  canvas.onclick=e=>show(nearest(e),true);
  canvas.onkeydown=e=>{
    if(e.key==='Enter') panel.querySelector('a')?.click();
    if(!points.length||!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const direction=['ArrowRight','ArrowDown'].includes(e.key)?1:-1;
    show(chosen<0?0:(chosen+direction+points.length)%points.length,true);
  };
}
let resizeAtlas;
window.addEventListener('resize',()=>{
  clearTimeout(resizeAtlas);
  if(!$('atlas').hidden) resizeAtlas=setTimeout(()=>{if(db) atlas()},150);
});
