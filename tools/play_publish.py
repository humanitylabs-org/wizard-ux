#!/usr/bin/env python3
"""Google Play for the WizardOS phone app (ux#2666): upload to internal testing, promote to production.

Standard library plus the `openssl` CLI (to sign the service-account token), so it runs on any runner with no
installs. The Play service-account JSON comes only from the PLAY_SERVICE_ACCOUNT_JSON environment variable (a
GitHub environment secret, docs/phone-store-release.md); it is never written to the repo or printed.

  upload   one signed AAB -> the internal testing track (.github/workflows/play-internal.yml, every new
           android-v<version> tester build). A versionCode Play already has is a clean no-op, so reruns are safe.
  promote  the internal-track release named <version> -> production (.github/workflows/phone-store-release.yml,
           a person's button after the device checklist). The same bytes, no rebuild.
"""
import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

PACKAGE = 'ai.wizards.os'
API = 'https://androidpublisher.googleapis.com'
SCOPE = 'https://www.googleapis.com/auth/androidpublisher'


class PlayError(Exception):
    pass


def b64url(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode()


def service_account():
    raw = os.environ.get('PLAY_SERVICE_ACCOUNT_JSON', '').strip()
    if not raw:
        raise PlayError('PLAY_SERVICE_ACCOUNT_JSON is empty')
    try:
        account = json.loads(raw)
    except ValueError:
        raise PlayError('PLAY_SERVICE_ACCOUNT_JSON is not JSON (paste the whole key file)') from None
    for key in ('client_email', 'private_key', 'token_uri'):
        if not account.get(key):
            raise PlayError('PLAY_SERVICE_ACCOUNT_JSON has no ' + key)
    return account


def signed_assertion(account, now=None):
    now = int(now or time.time())
    head = b64url(json.dumps({'alg': 'RS256', 'typ': 'JWT'}).encode())
    claims = b64url(json.dumps({'iss': account['client_email'], 'scope': SCOPE, 'aud': account['token_uri'],
                                'iat': now, 'exp': now + 3600}).encode())
    message = (head + '.' + claims).encode()
    with tempfile.TemporaryDirectory() as tmp:
        key = Path(tmp) / 'key.pem'
        key.touch(mode=0o600)
        key.write_text(account['private_key'])
        signature = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', str(key)], input=message,
                                   capture_output=True, check=True).stdout
    return head + '.' + claims + '.' + b64url(signature)


def request(method, url, token=None, body=None, data=None, content_type=None):
    headers = {}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if body is not None:
        data = json.dumps(body).encode()
        content_type = 'application/json'
    if content_type:
        headers['Content-Type'] = content_type
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=600) as res:
            text = res.read().decode()
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors='replace')[:2000]
        e.close()
        raise PlayError('%s %s -> HTTP %s: %s' % (method, url.split('?')[0], e.code, detail)) from None
    return json.loads(text) if text.strip() else {}


def access_token(account):
    form = urllib.parse.urlencode({'grant_type': 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                                   'assertion': signed_assertion(account)}).encode()
    token = request('POST', account['token_uri'], data=form,
                    content_type='application/x-www-form-urlencoded').get('access_token')
    if not token:
        raise PlayError('The token endpoint returned no access_token')
    return token


class Edit:
    """One Play edit: changes nothing until commit(); deleted again when anything fails."""

    def __init__(self, token, package=PACKAGE):
        self.token = token
        self.base = '%s/androidpublisher/v3/applications/%s/edits' % (API, package)
        self.upload_base = '%s/upload/androidpublisher/v3/applications/%s/edits' % (API, package)
        self.id = None

    def __enter__(self):
        self.id = request('POST', self.base, self.token, body={})['id']
        return self

    def __exit__(self, kind, value, tb):
        if kind is not None and self.id:
            try:
                request('DELETE', '%s/%s' % (self.base, self.id), self.token)
            except PlayError:
                pass
        return False

    def tracks(self):
        return request('GET', '%s/%s/tracks' % (self.base, self.id), self.token).get('tracks', [])

    def track(self, name):
        return request('GET', '%s/%s/tracks/%s' % (self.base, self.id, name), self.token)

    def set_track(self, name, releases):
        return request('PUT', '%s/%s/tracks/%s' % (self.base, self.id, name), self.token,
                       body={'track': name, 'releases': releases})

    def upload_bundle(self, aab):
        url = '%s/%s/bundles?uploadType=media' % (self.upload_base, self.id)
        return request('POST', url, self.token, data=Path(aab).read_bytes(), content_type='application/octet-stream')

    def commit(self):
        return request('POST', '%s/%s:commit' % (self.base, self.id), self.token)


def has_version_code(tracks, code):
    return any(str(code) in [str(c) for c in rel.get('versionCodes', [])]
               for track in tracks for rel in track.get('releases', []))


def notes(text):
    return [{'language': 'en-US', 'text': text[:500]}] if text else []


def upload(args, token):
    with Edit(token, args.package) as edit:
        if has_version_code(edit.tracks(), args.version_code):
            print('Play already has versionCode %s: nothing to upload.' % args.version_code)
            return 'exists'
        code = edit.upload_bundle(args.aab).get('versionCode')
        if str(code) != str(args.version_code):
            raise PlayError('Play read versionCode %s from the bundle, expected %s' % (code, args.version_code))
        release = {'name': args.version, 'versionCodes': [str(code)], 'status': 'completed',
                   'releaseNotes': notes(args.notes)}
        try:
            edit.set_track(args.track, [release])
        except PlayError as e:
            # A Play app that was never published accepts only draft releases; testers still get it once a
            # person rolls the draft out in Play Console (docs/phone-store-release.md).
            if 'draft app' not in str(e).lower():
                raise
            release['status'] = 'draft'
            edit.set_track(args.track, [release])
        edit.commit()
    print('Uploaded %s (versionCode %s) to the %s track as %s.' % (args.version, code, args.track, release['status']))
    return release['status']


def promote(args, token):
    with Edit(token, args.package) as edit:
        found = [r for r in edit.track(args.source).get('releases', []) if r.get('name') == args.version]
        if not found:
            raise PlayError('No %s release named %s on Play' % (args.source, args.version))
        source = found[0]
        release = {'name': args.version, 'versionCodes': source['versionCodes'], 'status': 'completed',
                   'releaseNotes': source.get('releaseNotes') or notes(args.notes)}
        edit.set_track(args.to, [release])
        edit.commit()
    print('Promoted %s (versionCode %s) from %s to %s.' % (args.version, ', '.join(source['versionCodes']),
                                                          args.source, args.to))
    return release


def main(argv=None):
    p = argparse.ArgumentParser(description='Google Play for the WizardOS phone app: internal upload, production promote.')
    p.add_argument('--package', default=PACKAGE)
    sub = p.add_subparsers(dest='command', required=True)
    u = sub.add_parser('upload', help='upload a signed AAB to a testing track')
    u.add_argument('--aab', required=True)
    u.add_argument('--version', required=True, help='versionName; also the Play release name')
    u.add_argument('--version-code', required=True)
    u.add_argument('--track', default='internal')
    u.add_argument('--notes', default='')
    pr = sub.add_parser('promote', help='move a testing-track release to production')
    pr.add_argument('--version', required=True, help='the Play release name (versionName) to promote')
    pr.add_argument('--source', default='internal')
    pr.add_argument('--to', default='production')
    pr.add_argument('--notes', default='')
    args = p.parse_args(argv)
    try:
        token = access_token(service_account())
        (upload if args.command == 'upload' else promote)(args, token)
    except PlayError as e:
        print('::error::' + str(e), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
