"""Audit the Google Play bundle (AAB) before it leaves CI (Jan, 10 Dec 2026: WizardOS ships through Google Play).

The Play build is the same app as the sideload build minus the self-updater and the APK installer, because Play's
Device and Network Abuse policy forbids an app updating itself any other way. This reads the bundle's own bytes:

- the manifest has none of the install/update permissions (REQUEST_INSTALL_PACKAGES and friends);
- no DEX carries the sideload updater/installer components or the update feed path;
- exactly one BuildConfig, encoded in the DEX (tools/apk_build_config.py): app ai.wizards.os, build type play,
  not debuggable, no owner address (ORIGIN, HOME_URL, PHOTOS_SERVER empty) and a versionCode above 1,000,000
  (Play numbers are 1,000,000 + the sideload versionCode; Play already holds 1000069).

Usage: python3 tools/play_bundle_audit.py <app-play.aab> [--version-name 0.10.114]
Prints {"app", "versionCode", "versionName"} as JSON; exits non-zero with the reason when the bundle is wrong.
"""
import argparse
import json
import re
import sys
import zipfile

from apk_build_config import dex_build_config, require

APP = 'ai.wizards.os'
PLAY_BASE = 1_000_000
MANIFEST = 'base/manifest/AndroidManifest.xml'
FORBIDDEN_PERMISSIONS = (
    'android.permission.REQUEST_INSTALL_PACKAGES',
    'android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION',
    'android.permission.ENFORCE_UPDATE_OWNERSHIP',
)
# Classes only the sideload build has (the Play build keeps same-named stubs of Updater, UpdateJob, AppsInstaller and
# AppsUpdateJob, so those names prove nothing), plus the sideload update feed's path.
FORBIDDEN_IN_DEX = (
    'Lai/wizards/os/update/InstallReceiver;',
    'Lai/wizards/os/update/ApkProvider;',
    'Lai/wizards/os/apps/AppsInstallReceiver;',
    '/reports/wizard-os/latest.json',
)


def audit(aab, version_name=None):
    with zipfile.ZipFile(aab) as z:
        names = z.namelist()
        require(MANIFEST in names, 'Not an app bundle: no ' + MANIFEST)
        manifest = z.read(MANIFEST)
        require(APP.encode() in manifest, 'The bundle manifest is not ' + APP)
        for perm in FORBIDDEN_PERMISSIONS:
            require(perm.encode() not in manifest, perm + ' is in the Play bundle')
        dexes = sorted(n for n in names if re.fullmatch(r'base/dex/classes\d*\.dex', n))
        require(dexes, 'No base/dex/classes*.dex in the bundle')
        configs = []
        for name in dexes:
            data = z.read(name)
            for needle in FORBIDDEN_IN_DEX:
                require(needle.encode() not in data, needle + ' is in the Play bundle (' + name + ')')
            fields = dex_build_config(data)
            if fields is not None:
                configs.append(fields)
    require(len(configs) == 1, 'Expected exactly one BuildConfig in the Play bundle')
    f = configs[0]
    require(f.get('APPLICATION_ID') == APP, 'BuildConfig APPLICATION_ID is not ' + APP)
    require(f.get('BUILD_TYPE') == 'play', 'BuildConfig BUILD_TYPE is not play')
    require(f.get('DEBUG') is False, 'The Play bundle is debuggable')
    for key in ('ORIGIN', 'HOME_URL', 'PHOTOS_SERVER'):
        require(f.get(key) == '', key + ' must be empty in the Play bundle (no owner address is built in)')
    code = f.get('VERSION_CODE')
    require(isinstance(code, int) and not isinstance(code, bool) and code > PLAY_BASE,
            'Play versionCode must be above 1,000,000 (1,000,000 + the sideload versionCode)')
    name = f.get('VERSION_NAME')
    require(isinstance(name, str) and re.fullmatch(r'\d+\.\d+\.\d+', name or ''), 'BuildConfig VERSION_NAME is not x.y.z')
    if version_name is not None:
        require(name == version_name, 'Play bundle is ' + str(name) + ', expected ' + version_name)
    return dict(app=APP, versionCode=code, versionName=name)


def main(argv=None):
    p = argparse.ArgumentParser(description='Audit the Google Play bundle (AAB) before it leaves CI.')
    p.add_argument('aab')
    p.add_argument('--version-name')
    args = p.parse_args(argv)
    try:
        result = audit(args.aab, args.version_name)
    except (ValueError, zipfile.BadZipFile, KeyError) as e:
        print('Play bundle audit failed: ' + str(e), file=sys.stderr)
        return 1
    print(json.dumps(result))
    return 0


if __name__ == '__main__':
    sys.exit(main())
