#!/usr/bin/env python3
"""Refresh index.html asset URLs, or verify them with --check before deployment."""
import argparse
from hashlib import sha256
from pathlib import Path
import re
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

ATTRIBUTE = re.compile(r'''(?P<before>\b(?:src|href)\s*=\s*["'])(?P<url>[^"']+)(?P<after>["'])''', re.I)


def versioned_index(public):
    public = Path(public).resolve()
    original = (public / 'index.html').read_text(encoding='utf-8')

    def replace(match):
        url = urlsplit(match['url'])
        if url.scheme or url.netloc or not url.path.lower().endswith(('.js', '.css')):
            return match[0]
        target = (public / url.path).resolve()
        if public not in target.parents:
            raise ValueError(f'Asset außerhalb des öffentlichen Verzeichnisses: {url.path}')
        digest = sha256(target.read_bytes()).hexdigest()[:12]
        query = [(key, value) for key, value in parse_qsl(url.query, keep_blank_values=True) if key != 'v']
        query.append(('v', digest))
        updated = urlunsplit((url.scheme, url.netloc, url.path, urlencode(query), url.fragment))
        return match['before'] + updated + match['after']

    return original, ATTRIBUTE.sub(replace, original)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--public', type=Path, default=Path(__file__).resolve().parents[1] / 'public')
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    original, updated = versioned_index(args.public)
    if original == updated:
        print('Asset-Versionen aktuell.')
        return
    if args.check:
        parser.exit(1, 'Asset-Versionen veraltet: python3 scripts/version-assets.py ausführen.\n')
    (args.public / 'index.html').write_text(updated, encoding='utf-8')
    print('Asset-Versionen aktualisiert.')


if __name__ == '__main__':
    main()
