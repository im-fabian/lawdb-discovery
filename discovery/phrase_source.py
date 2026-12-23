"""Court reasoning and reproducible phrase catalogues in the monthly snapshot.

==============================================================================
WICHTIGER HINWEIS ZUR DOKUMENTATION
==============================================================================
Wenn an diesem Skript etwas geändert wird (insbesondere an den erlaubten
Segmenttypen in `reasons()`), MUSS die Methodik-Dokumentation in den Modalen
„Wie werden diese Daten ermittelt" in `public/discovery.js` (`phraseMethod()`
und `breaksMethod()`) entsprechend angepasst werden!
"""
import json
from pathlib import Path
from tempfile import NamedTemporaryFile

import pyarrow as pa
import pyarrow.parquet as pq

from .segments import segment


def reasons(text):
    # The exporter already found and stripped a heading. Restore its context
    # for the passage parser, then keep the original characters between chunks
    # of one passage. Never form an n-gram across an omitted section.
    source = "Entscheidungsgründe\n" + text
    spans = []
    for block in segment(source):
        if block["kind"] not in {"reasons", "admissibility", "jurisdiction"}:
            continue
        start, end = block["start"], block["end"]
        if spans and not source[spans[-1][1]:start].strip():
            spans[-1] = (spans[-1][0], end)
        else:
            spans.append((start, end))
    return "\n".join(source[a:b] for a, b in spans)


def with_catalog(source, destination, catalog, *, asof=None):
    """Copy the exact source rows, storing each court's JSON on its first row.

    The field is sparse so readers can select the non-null entries without
    loading judgment texts. Replace the destination only after a complete
    write, including when updating an existing snapshot in place.
    """
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=destination.parent, delete=False) as handle:
        temp = Path(handle.name)
    try:
        seen = set()
        field = pa.field("phrase_catalog", pa.string())
        with pq.ParquetFile(source) as reader:
            # Reprocessing a previously enriched file replaces its catalogue.
            schema = reader.schema_arrow
            if field.name in schema.names:
                schema = schema.remove(schema.get_field_index(field.name))
            columns = schema.names
            schema = schema.append(field)
            with pq.ParquetWriter(temp, schema, compression="zstd") as writer:
                for batch in reader.iter_batches(batch_size=32, columns=columns):
                    values = [None] * batch.num_rows
                    for index, court in enumerate(batch.column("court").to_pylist()):
                        if court in seen:
                            continue
                        values[index] = json.dumps(
                            {"version": catalog["version"],
                             **({"asof": asof.isoformat()} if asof else {}),
                             "reasons": catalog[court]["reasons"],
                             "all": catalog[court]["all"]},
                            ensure_ascii=False, sort_keys=True,
                        )
                        seen.add(court)
                    writer.write_batch(batch.append_column(field, pa.array(values, type=field.type)))
        temp.replace(destination)
    finally:
        temp.unlink(missing_ok=True)
