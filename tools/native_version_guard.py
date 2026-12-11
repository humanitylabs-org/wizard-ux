#!/usr/bin/env python3
"""Native app versions move only with native code (ux#2666).

Both phone apps are thin web views over the box's /wizard-os-home/, so shell changes reach phones through box
updates. A new Android versionName/versionCode starts a phone release (phone-release.yml, then Play internal
testing) and a new iOS MARKETING_VERSION starts a TestFlight upload (ios-testflight.yml), so a version may only
rise together with a change to the native app itself.

  check        --base <sha> --head <sha>  fails (exit 1) when the change bumps a native version without any
               other native change. Run on every pull request by native-version-guard.yml.
  ios-release  --base <sha> --head <sha>  prints `bumped=true|false` and `version=<MARKETING_VERSION>` for
               $GITHUB_OUTPUT: true only when MARKETING_VERSION changed together with a native iOS change.
"""
import argparse
import re
import subprocess
import sys

ANDROID_VERSION_FILE = 'android/app/build.gradle'
IOS_VERSION_FILE = 'ios/native/App/App.xcodeproj/project.pbxproj'
PLATFORMS = {
    'android': {
        'file': ANDROID_VERSION_FILE,
        'patterns': [r"(?m)^(\s*versionCode\s+)(\d+)", r"(?m)^(\s*versionName\s+')([^']*)'"],
        'native': ('android/',),
    },
    'ios': {
        'file': IOS_VERSION_FILE,
        'patterns': [r"(?m)^(\s*MARKETING_VERSION = )([^;]*);", r"(?m)^(\s*CURRENT_PROJECT_VERSION = )([^;]*);"],
        # What ends up inside the iOS binary: the Xcode project, its bundled fallback page and the Capacitor setup.
        'native': ('ios/native/', 'ios/www/', 'ios/capacitor.config.json', 'ios/package.json',
                   'ios/package-lock.json'),
    },
}


def git(*args):
    return subprocess.run(['git', *args], capture_output=True, text=True, check=True).stdout


def show(ref, path):
    try:
        return git('show', '%s:%s' % (ref, path))
    except subprocess.CalledProcessError:
        return ''


def versions(platform, text):
    return [m.group(2).strip() for p in PLATFORMS[platform]['patterns'] for m in re.finditer(p, text)]


def without_versions(platform, text):
    for p in PLATFORMS[platform]['patterns']:
        text = re.sub(p, lambda m: m.group(1) + '<version>', text)
    return text


def compare(platform, base, head, changed):
    """(bumped, other native change) for one platform between two refs."""
    spec = PLATFORMS[platform]
    old, new = show(base, spec['file']), show(head, spec['file'])
    bumped = versions(platform, old) != versions(platform, new)
    other = any(path.startswith(spec['native']) and path != spec['file'] and not path.endswith('.md')
                for path in changed)
    other = other or without_versions(platform, old) != without_versions(platform, new)
    return bumped, other


def changed_files(base, head):
    return [line for line in git('diff', '--name-only', base, head).splitlines() if line]


def merge_base(base, head):
    return git('merge-base', base, head).strip()


def check(base, head):
    base = merge_base(base, head)
    changed = changed_files(base, head)
    problems = []
    for platform, spec in PLATFORMS.items():
        bumped, other = compare(platform, base, head, changed)
        if bumped and not other:
            problems.append('%s: the version in %s changes, but nothing else in the native %s app does. '
                            'Web-only changes reach phones through box updates; bump the native version only '
                            'together with a native change (docs/phone-store-release.md).'
                            % (platform, spec['file'], platform))
        else:
            print('%s: %s.' % (platform, 'version bump with a native change' if bumped else 'no version bump'))
    for problem in problems:
        print('::error::' + problem)
    return 1 if problems else 0


def ios_release(base, head):
    version = (versions('ios', show(head, IOS_VERSION_FILE)) or [''])[0]
    try:
        changed = changed_files(base, head)
    except subprocess.CalledProcessError:
        changed = None  # a new branch or a force push: no earlier commit to compare with
    bumped = changed is not None and version != (versions('ios', show(base, IOS_VERSION_FILE)) or [''])[0]
    print('bumped=%s' % ('true' if bumped and version and compare('ios', base, head, changed)[1] else 'false'))
    print('version=%s' % version)
    return 0


def main(argv=None):
    p = argparse.ArgumentParser(description='Native app versions move only with native code (ux#2666).')
    p.add_argument('command', choices=['check', 'ios-release'])
    p.add_argument('--base', required=True)
    p.add_argument('--head', default='HEAD')
    args = p.parse_args(argv)
    return (check if args.command == 'check' else ios_release)(args.base, args.head)


if __name__ == '__main__':
    sys.exit(main())
