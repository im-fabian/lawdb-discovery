import json
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
import unittest

from discovery.review import write_review


def sample():
    block = dict(text="Straße </script><script>alert(1)</script>", heading="Prüfung",
                 kind="reasons", rn_start=15, rn_end=17, start=0, end=42, topic=0)
    return dict(stats={"Urteile": 2}, topics={"0": "Markt", "-1": "Ohne Zuordnung"},
                documents=[dict(id=i, case_number=f"C-{i}/24", court="EuGH", date="2026-03-19",
                                subjects=["Handel"], ecli="ECLI:EU:C:2026:216", text_origin="html",
                                url="https://lawdb.eu/de_EU/rechtsprechung/123",
                                blocks=[dict(block), dict(block, topic=-1, kind="law"),
                                        dict(block, topic=None, kind="unknown", rn_start=None)])
                           for i in [1, 2]])


class TestReview(unittest.TestCase):
    def test_private_embedded_report(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "private" / "review.html"
            write_review(sample(), path)
            content = path.read_text(encoding="utf-8")
            self.assertEqual(path.stat().st_mode & 0o077, 0)
            self.assertNotIn("<script>alert", content)
            self.assertNotIn("<script src=", content)
            embedded = content.split('id="report">')[1].split('</script>')[0]
            self.assertEqual(json.loads(embedded), sample())
            with self.assertRaises(ValueError):
                write_review({"stats": {"bad": float("nan")}}, path)
            self.assertEqual(content, path.read_text(encoding="utf-8"))

    def run_browser_script(self, report, assertions):
        if not shutil.which("node"):
            self.skipTest("Requires Node.js for offline smoke test")
        with TemporaryDirectory() as folder:
            path = Path(folder) / "review.html"
            write_review(report, path)
            content = path.read_text(encoding="utf-8")
        script = content.split("<script>")[1].split("</script>")[0]
        harness = r"""
const assert=require('node:assert/strict');
class Element{
  constructor(text='',value=''){this.value=value;this.textContent=text;this.children=[]}
  append(x){this.children.push(x)} add(x){this.append(x)}
  setAttribute(){} remove(){} querySelector(){return null}
  replaceChildren(){this.children=[];this.value=''}
}
const Option=Element,elements={};
const document={getElementById:id=>elements[id]??=new Element(),createElement:()=>new Element()};
document.getElementById('report').textContent=JSON.stringify(REPORT);
""".replace("REPORT", json.dumps(report))
        subprocess.run(["node"], input=harness + script + assertions, text=True, check=True)

    def test_filter_and_annotation(self):
        assertions = """
assert.equal(hits.length,6);
$('topic').value='0';$('q').value='STRASSE';filter();
assert.equal(hits.length,2);
assert.equal(rn(hits[0].b),'Rn. 15–17');
$('doc').value='2';choose();assert.equal(hits.length,1);
$('note').value='Beleg prüfen';annotate();assert.equal(notes.get('2:0').id,2);
$('reset').onclick();assert.equal(hits.length,6);
$('topic').value='null';filter();assert.equal(hits.length,2);
$('kind').value='law';filter();assert.equal(hits.length,0);
$('topic').value='-1';filter();assert.equal(hits.length,2);
"""
        self.run_browser_script(sample(), assertions)

    def test_subtopics_issues_and_distinct_judgments(self):
        report = sample()
        report["topics"].update({"1": "Handel", "2": "Wettbewerb"})
        report["subtopics"] = {"0.1": "Preise", "1.1": "Zoll"}
        first, second = report["documents"]
        base = first["blocks"][0]
        first["blocks"].append(dict(base, topic=1, subtopic="1.1"))
        first["blocks"].append(dict(base, topic=1, subtopic="1.1"))
        for i in range(1, 4):
            report["documents"].append(dict(second, id=2+i, blocks=[dict(base, topic=2)]))
        base.update(subtopic="0.1", issues=["Zulässigkeit", "Frist"],
                    issue_evidence={"Frist": "Zwei Monate", "Zulässigkeit": "Antrag unzulässig"})
        self.run_browser_script(report, """
assert.equal($('subFilter').hidden,false);
assert.equal($('issueFilter').hidden,false);
$('issue').value='Frist';$('issue').onchange();
assert.equal(hits.length,1);
assert(JSON.stringify($('block')).includes('Zwei Monate'));
$('grade').value='Prozessuale Frage prüfen';annotate();
assert.equal(notes.get('1:0').subtopic_label,'Preise');
assert.deepEqual(notes.get('1:0').issues,['Zulässigkeit','Frist']);
assert.equal(notes.get('1:0').issue_evidence.Frist,'Zwei Monate');
$('reset').onclick();
$('topic').value='1';$('topic').onchange();
assert.deepEqual($('subtopic').children.map(el=>el.value),['','1.1']);
$('subtopic').value='1.1';$('subtopic').onchange();assert.equal(hits.length,2);
$('topic').value='0';$('topic').onchange();assert.equal($('subtopic').value,'');
assert.equal(hits.length,2);
$('subtopic').value='0.1';$('subtopic').onchange();assert.equal(hits.length,1);
$('reset').onclick();
for(const [breadth,topic,n] of [['1',1,2],['2',0,2],['3',2,3]]){
  $('breadth').value=breadth;$('breadth').onchange();
  assert.equal(hits.length,n);
  assert(hits.every(e=>e.b.topic===topic));
}
$('reset').onclick();assert.equal(hits.length,11);
""")
