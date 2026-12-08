#!/usr/bin/python3
"""Root-owned forced SSH command; accepts a code archive, never database data."""
import fcntl
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
import uuid

RELEASES = Path('/opt/payidarcrm-releases')
CURRENT = Path('/opt/payidarcrm-current')
PREVIOUS = Path('/opt/payidarcrm-previous')
MAX_BYTES = 100 * 1024 * 1024
TOP_FILES = {'package.json', 'package-lock.json', '.env.example', 'README.md', 'YAPILACAKLAR.md'}
TOP_DIRS = {'server', 'public', 'scripts', 'deploy'}


def unpack(archive, target):
    with tarfile.open(archive, 'r:gz') as package:
        members = package.getmembers()
        if len(members) > 10000 or sum(item.size for item in members) > MAX_BYTES:
            raise ValueError('Release archive exceeds limits.')
        names = set()
        for item in members:
            name = PurePosixPath(item.name)
            if name.is_absolute() or '..' in name.parts or '\\' in item.name or not name.parts:
                raise ValueError('Unsafe archive path.')
            if not (item.isdir() or item.isreg()):
                raise ValueError('Links and special files are forbidden.')
            allowed = (name.parts[0] in TOP_DIRS or
                       (len(name.parts) == 1 and str(name) in TOP_FILES) or
                       str(name) == 'data/locations.json')
            if not allowed:
                raise ValueError('Archive includes data or a non-release file: ' + str(name))
            if str(name) in names:
                raise ValueError('Duplicate archive path.')
            names.add(str(name))
        for required in ['package.json', 'package-lock.json', 'server/index.js', 'public/index.html', 'scripts/backup-local.js']:
            if required not in names:
                raise ValueError('Incomplete release: ' + required)
        # Extract only already-validated regular files and directories, no tar metadata.
        for item in members:
            destination = target / item.name
            if item.isdir():
                destination.mkdir(parents=True, exist_ok=True)
            else:
                destination.parent.mkdir(parents=True, exist_ok=True)
                with package.extractfile(item) as source, destination.open('xb') as output:
                    shutil.copyfileobj(source, output)


def point(link, destination):
    pending = link.with_name(link.name + '.next-' + uuid.uuid4().hex)
    try:
        pending.symlink_to(destination, target_is_directory=True)
        os.replace(pending, link)
    finally:
        pending.unlink(missing_ok=True)


def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def health():
    for _ in range(30):
        try:
            with urllib.request.urlopen('http://127.0.0.1:3000/api/health', timeout=2) as response:
                if response.status == 200 and json.load(response).get('status') == 'ok':
                    return
        except (OSError, ValueError):
            pass
        time.sleep(1)
    raise RuntimeError('Application health check failed.')


def activate(release, current=CURRENT, previous=PREVIOUS, command=run, check=health):
    if not current.is_symlink():
        raise RuntimeError('Current release link must be installed first.')
    old = current.resolve(strict=True)
    # Stop if backup fails, before touching the running application.
    command('/usr/bin/systemctl', 'start', 'payidarcrm-backup.service')
    try:
        command('/usr/bin/systemctl', 'stop', 'payidarcrm.service')
        point(current, release)
        command('/usr/bin/systemctl', 'start', 'payidarcrm.service')
        check()
        point(previous, old)
    except BaseException:
        point(current, old)
        command('/usr/bin/systemctl', 'restart', 'payidarcrm.service')
        check()
        print('Previous code release restored; database and uploads untouched.', flush=True)
        raise


def interrupt(signum, frame):
    raise RuntimeError('Deployment interrupted by signal ' + str(signum))


def main():
    match = re.fullmatch(r'deploy ([0-9a-f]{40})', os.environ.get('SSH_ORIGINAL_COMMAND', ''))
    if not match or os.geteuid() != 0:
        raise RuntimeError('Only a valid deployment command is accepted.')
    revision = match[1]
    for sig in [signal.SIGTERM, signal.SIGHUP, signal.SIGINT]:
        signal.signal(sig, interrupt)
    os.umask(0o022)
    with open('/run/lock/payidarcrm-deploy.lock', 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        RELEASES.mkdir(mode=0o755, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix='payidar-deploy-') as scratch:
            archive = Path(scratch) / 'release.tar.gz'
            received = 0
            with archive.open('wb') as output:
                while chunk := sys.stdin.buffer.read(1024 * 1024):
                    received += len(chunk)
                    if received > MAX_BYTES:
                        raise ValueError('Upload exceeds limits.')
                    output.write(chunk)
            release = RELEASES / (revision + '-' + uuid.uuid4().hex[:8])
            release.mkdir(mode=0o755)
            unpack(archive, release)
            run('/usr/bin/chown', '-R', 'payidarbuild:payidarbuild', str(release))
            # No lifecycle scripts or production credentials during dependency installation.
            run('/usr/sbin/runuser', '-u', 'payidarbuild', '--',
                '/usr/bin/node', '/opt/nodejs/lib/node_modules/npm/bin/npm-cli.js',
                'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund',
                '--cache=/var/cache/payidarcrm-build', cwd=release, timeout=300)
            run('/usr/bin/node', '--check', str(release / 'server/index.js'))
            run('/usr/bin/chown', '-hR', 'root:root', str(release))
            run('/usr/bin/chmod', '-R', 'u=rwX,go=rX', str(release))
            (release / '.release-id').write_text(revision + '\n')
            activate(release)
            print('DEPLOYED ' + revision, flush=True)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('Deployment failed: ' + str(error), file=sys.stderr)
        sys.exit(1)
