"""Read site configuration as data, never execute it as shell input."""
import os
from pathlib import Path


def load_env():
    home = Path(os.environ.get('DISCOVERY_HOME', Path.home()/'www'/'.discovery'))
    path = home/'.env'
    if not path.exists():
        return
    for line in path.read_text(encoding='utf-8').splitlines():
        key, sep, value = line.strip().partition('=')
        key = key.strip()
        if not sep or key not in {'LAWDB_HOST','LAWDB_USER','LAWDB_DATABASE','LAWDB_PASSWORD'}:
            continue
        value = value.strip()
        if len(value)>=2 and value[0] in ("'",'"') and value[0]==value[-1]:
            value = value[1:-1]
        os.environ.setdefault(key,value)
