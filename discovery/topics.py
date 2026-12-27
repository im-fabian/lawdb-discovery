"""Frozen topic models for monthly inference on the German judgment corpus.

==============================================================================
WICHTIGER HINWEIS ZUR DOKUMENTATION
==============================================================================
Wenn an diesem Skript etwas geändert wird (insbesondere am Themenmodell,
an `VERSION`, `ENCODER` oder den Filterregeln in `keep_labels()`), MUSS die
Methodik-Dokumentation in den Modalen „Wie werden diese Daten ermittelt" in
`public/jahre.js` und `public/discovery.js` (`breaksMethod()` für
„Wendepunkte im Zeitverlauf") entsprechend angepasst werden!
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile

import numpy as np
import pyarrow.parquet as pq

# Die Modellversion gehört zu den Dateinamen und zum E5-Cache. Bei geänderter
# Merkmalsbildung oder Fensteraufteilung erhöhen, damit frühere Ergebnisse
# nicht mit anders berechneten Vektoren kombiniert werden.
VERSION = "v3"
ENCODER = "intfloat/multilingual-e5-base"


def normalize(text):
    """Use identical German spelling for features, inference and cache keys."""
    return text.replace("ß", "ss").replace("ẞ", "ss")


# STOP greift bei der Wortauswahl für das Training bzw. die Benennung.
# Die folgenden Listen prüfen dagegen fertige Themenbezeichnungen. Sie
# ändern weder die gespeicherten Modellgewichte noch die Kartenpositionen.
STOP = """aber alle aller allgemeinen also auch aufgrund bereits dass dabei dann daher
dazu denen deren diese diesem diesen dieser dieses durch einem einen einer eines eigene
gegen gemäss gericht gerichtshof haben hierzu ihrer ihre kann können müssen nicht nach
oder sowie sind soweit unter über sich seine seiner seinen wird worden würde werden
zwischen artikel absatz richtlinie verordnung rechtssache rechtssachen urteil urteile
vorlagefrage frage kommission randnr randnummer verwiesen verfahren insbesondere
jedoch weil welche welcher welches zwar noch ohne wenn wurde beim damit sondern
ausgangsverfahren angefochtenen vorliegenden entscheidung klägerin kläger streitigen""".split()


_ARTIFACT = re.compile(
    r"(?:[a-zäöü]*nungnr|derkanzler[a-z]*|rechtssachen?[ctf]|"
    r"nachanhörung[a-zäöü]*|erstekammer|aufgrundderprozessakten|dergerichtshof[a-z]*|eurlex|nbsp|ampnbsp|cellar|doclang|docid|celex)"
)
_GENERIC = set("""älteren relative identischen vertreten gerichtshofes oben jahr vorbringen zurückzuweisen vorlegende auszulegen sinne nachzukommen verwaltungsvorschriften habe hätte hatten hatte hätten habe werde wäre seien könne könnten
    müsse müssten dürfe würde wurden könne falle fall fälle fällen keine kein keiner
    keinen einem immer dabei daher dann erst falls frage fragen vorlagefragen erste
    ersten zweite zweiten dritte dritten damals dieser bereits vorabentscheidung
    insoweit vielmehr somit jedoch damit solle könne hierfür einem diesen vorliegenden
    entsprechend ergibt folglich davon auch einen einer einem nicht kann gemacht
    geltend macht rechtsprechung randnummern randnummer richtlinien artikel absätze
    urteil urteile rechtssache rechtssachen gerichtshofs gerichts""".split())
_HEADER = {"juridique", "avis", "important"}
_FORMAL = {"vertrag", "vertrages", "vertrags", "luxemburg", "regierung", "regierungen",
           "kanzler", "präsident", "verkündet", "sitzung", "bevollmächtigte", "bevollmächtigten"}


def keep_labels(labels):
    """Filter after ranking so a rejected topic cannot promote a weaker match."""
    result = []
    for label in dict.fromkeys(labels):
        tokens = normalize(label.lower()).split(" · ")
        words = set(tokens)
        if any(_ARTIFACT.fullmatch(w) for w in words) or len(words & _HEADER) >= 2:
            continue
        # Einzelne Vertragsbegriffe können das Sachthema treffen. Erst typische
        # Kombinationen aus dem Urteilsrahmen rechtfertigen hier den Ausschluss.
        if len(words & _FORMAL) >= 2 and ("luxemburg" in words or words <= _FORMAL):
            continue
        if len(tokens) > 1 and sum(w in _GENERIC or len(w) < 3 or w.isdigit() for w in tokens) >= 2:
            continue
        result.append(label)
    return result


def batches(source):
    for batch in pq.ParquetFile(source).iter_batches(batch_size=64, columns=["id", "text"]):
        rows = [(str(r["id"]), normalize(r["text"])) for r in batch.to_pylist()
                if r["text"] and r["text"].strip()]
        if rows:
            yield rows


def sample(source):
    # Uniform deterministic selection independent of date and export order.
    keys = [key for rows in batches(source) for key, _ in rows]
    return set(sorted(keys, key=lambda k: hashlib.sha256(k.encode()).digest())[:5000])


# Die Häufigkeitsgrenzen beziehen sich auf Urteile der Trainingsstichprobe.
# In kleinen Beständen würden sie unter Umständen den Wortschatz leeren.
def vectorizer(size):
    from sklearn.feature_extraction.text import TfidfVectorizer
    return TfidfVectorizer(stop_words=STOP, token_pattern=r"(?u)\b[^\W\d_]{4,}\b",
                           max_features=20000, min_df=3 if size >= 100 else 1,
                           max_df=.65 if size >= 100 else 1., sublinear_tf=True,
                           dtype=np.float32)


def atomic_model(obj, path):
    import joblib
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        joblib.dump(obj, tmp)
    os.replace(tmp.name, path)


def project(ids, matrix):
    """Month-specific PCA view. Stored separately from the stable topic definitions."""
    from sklearn.decomposition import PCA
    if min(matrix.shape) < 2 or not np.any(matrix != matrix[0]):
        return {}
    xy = PCA(n_components=2, random_state=42, svd_solver='randomized').fit_transform(matrix)
    # Beide Achsen unabhängig auf den Bereich 0 bis 1 skalieren. Eine konstante
    # Achse bleibt bei null. Koordinaten verschiedener Monate sind daher auch
    # bei gleichem Themenmodell nicht unmittelbar vergleichbar.
    xy -= xy.min(axis=0)
    xy /= np.maximum(xy.max(axis=0), 1e-10)
    return {key: [round(float(x), 5), round(float(y), 5)] for key, (x,y) in zip(ids,xy)}


def nmf(source, folder, points=None):
    import joblib
    import sklearn
    from sklearn.decomposition import NMF
    from threadpoolctl import threadpool_limits
    path = folder / f"nmf-{VERSION}-{sklearn.__version__}.joblib"
    assignments = {}
    weights = {}
    with threadpool_limits(limits=1):
        # Wortschatz, Faktoren und Namen gemeinsam einfrieren. Beim nächsten
        # Monatslauf werden auch neu hinzugekommene Urteile im selben Raum bewertet.
        if not path.exists():
            keys = sample(source)
            if not keys:
                return {}
            tfidf = vectorizer(len(keys))
            try:
                x = tfidf.fit_transform(text for rows in batches(source)
                                        for key, text in rows if key in keys)
            except ValueError as exc:
                if "vocabulary" in str(exc) or "no terms" in str(exc):
                    return {}
                raise
            model = NMF(n_components=min(36, *x.shape),
                                 init="nndsvda", random_state=42, max_iter=350)
            model.fit(x)
            words = tfidf.get_feature_names_out()
            labels = [" · ".join(words[part.argsort()[::-1][:3]].tolist())
                      for part in model.components_]
            atomic_model((tfidf, model, labels), path)
            del x
        else:
            tfidf, model, labels = joblib.load(path)
        for batch in batches(source):
            vectors = model.transform(tfidf.transform(t for _, t in batch))
            for (key, _), row in zip(batch, vectors):
                first = row.max()
                if first > 0:
                    # Für die Karte bleiben alle relativen Gewichte erhalten. Für die
                    # Zeitreihen prüfen wir nur die beiden stärksten Kandidaten. Die Grenze
                    # von 45 % bezieht sich auf das Maximum dieses Urteils, nicht auf die Summe.
                    weights[key] = row / first
                    assignments[key] = keep_labels(
                        labels[i] for i in row.argsort()[::-1][:2] if row[i] >= .45 * first)
    if points is not None and weights:
        points.update(project(weights,np.stack(list(weights.values()))))
    return assignments


def _windows(text):
    # Short excerpts distributed across the judgment, bounded for CPU inference.
    # Die Menge entfernt gleiche Startpositionen. Ein kurzer Text wird
    # deshalb nur einmal verarbeitet und nicht dreifach gewichtet.
    end = max(0, len(text) - 1100)
    return ["passage: " + text[i:i + 1100] for i in sorted({0, end // 2, end})]


def cache_embeddings(source, folder):
    import torch
    from sentence_transformers import SentenceTransformer
    from .resources import detect
    torch.set_num_threads(detect().cpus)
    encoder = None
    db = sqlite3.connect(folder / "embeddings.sqlite")
    db.execute("CREATE TABLE IF NOT EXISTS vectors (digest BLOB PRIMARY KEY, vec BLOB)")
    db.execute("CREATE TABLE IF NOT EXISTS current (id TEXT PRIMARY KEY, digest BLOB)")
    # current ordnet nur die IDs des neuen Exports zu. vectors bleibt bis
    # zum Ende erhalten, damit auch eine neue ID mit unverändertem Text
    # den vorhandenen Vektor wiederverwenden kann.
    db.execute("DELETE FROM current")
    for batch in batches(source):
        for key, text in batch:
            digest = hashlib.sha256((ENCODER + VERSION + text).encode()).digest()
            if not db.execute("SELECT 1 FROM vectors WHERE digest=?", (digest,)).fetchone():
                if encoder is None:
                    encoder = SentenceTransformer(ENCODER, device="cpu")
                embedding = encoder.encode(_windows(text), normalize_embeddings=True,
                                           show_progress_bar=False, batch_size=3).mean(axis=0)
                embedding /= max(np.linalg.norm(embedding), 1e-8)
                db.execute("INSERT INTO vectors VALUES (?, ?)", (digest, embedding.astype("f").tobytes()))
            db.execute("INSERT INTO current VALUES (?, ?)", (key, digest))
        db.commit()
    # Keep vectors for the current snapshot only. SQLite reuses freed pages.
    db.execute("DELETE FROM vectors WHERE digest NOT IN (SELECT digest FROM current)")
    db.commit()
    db.close()


def semantic(source, folder, points=None):
    import joblib
    # Reclaim the encoder's memory before importing BERTopic and UMAP.
    subprocess.run([sys.executable, "-m", "discovery.topics", str(source),
                    str(folder), "-", "--encode"], check=True)
    db = sqlite3.connect(folder / "embeddings.sqlite")
    embeddings = {key: np.frombuffer(blob, dtype="f") for key, blob in db.execute(
        "SELECT id,vec FROM current JOIN vectors USING(digest)")}
    db.close()
    if not embeddings:
        return {}
    path = folder / f"bertopic-{VERSION}.joblib"
    if path.exists():
        centers, labels = joblib.load(path)
    else:
        from bertopic import BERTopic
        from sklearn.feature_extraction.text import CountVectorizer
        from umap import UMAP
        keys = sample(source)
        if len(keys) < 20:
            raise ValueError("BERTopic requires at least 20 usable judgments.")
        # Die ersten 4.000 Zeichen dienen BERTopic zur Benennung. Die Gruppierung
        # nutzt die separat berechneten E5-Vektoren aus allen Textfenstern.
        rows = [(key, text[:4000]) for batch in batches(source) for key, text in batch if key in keys]
        matrix = np.stack([embeddings[k] for k, _ in rows])
        model = BERTopic(umap_model=UMAP(metric="cosine", random_state=42, n_jobs=1,
                                          low_memory=True, init="random"),
                         vectorizer_model=CountVectorizer(stop_words=STOP, max_features=20000),
                         min_topic_size=10)
        clusters, _ = model.fit_transform([t for _, t in rows], embeddings=matrix)
        centers, labels = [], []
        # Ausreißer (-1) begründen kein eigenes Themenzentrum. Anschließend
        # werden alle Urteile einschließlich dieser Trainingsausreißer erneut
        # mit den gespeicherten Zentren verglichen.
        for cluster in sorted(set(clusters) - {-1}):
            center = matrix[np.asarray(clusters) == cluster].mean(axis=0)
            centers.append(center / max(np.linalg.norm(center), 1e-8))
            labels.append(" · ".join(w for w, _ in model.get_topic(cluster)[:3]))
        if not centers:
            raise ValueError("BERTopic did not find any non-outlier clusters.")
        centers = np.stack(centers)
        atomic_model((centers, labels), path)
    if points is not None:
        points.update(project(embeddings,np.stack(list(embeddings.values()))))
    # Zentren und Urteilsvektoren sind normiert. Das größte Skalarprodukt
    # liefert die höchste Kosinusähnlichkeit. Anders als bei Textstellen gibt
    # es hier keine Mindestähnlichkeit, der Namensfilter greift erst danach.
    return {key: keep_labels([labels[int((centers @ vector).argmax())]])
            for key, vector in embeddings.items()}


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path)
    cli.add_argument("folder", type=Path)
    cli.add_argument("output", type=Path)
    cli.add_argument("--semantic", action="store_true")
    cli.add_argument("--encode", action="store_true", help=argparse.SUPPRESS)
    args = cli.parse_args()
    args.folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    if args.encode:
        return cache_embeddings(args.source, args.folder)
    points = {}
    if args.semantic:
        topics = semantic(args.source, args.folder, points)
        label = "E5-Textausschnitte und BERTopic, Zuordnung zum nächsten Themenzentrum"
    else:
        topics = nmf(args.source, args.folder, points)
        label = "TF-IDF und NMF, bis zu 36 Themen und zwei Zuordnungen je Urteil"
    args.output.write_text(json.dumps({"model": f"{label} ({VERSION})", "topics": topics, "points": points},
                                      ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
