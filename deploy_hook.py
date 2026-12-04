"""Push-to-deploy endpoint for PythonAnywhere.

Flow: you push to GitHub -> GitHub Actions runs the tests -> if they pass, the
workflow sends a signed POST to /deploy -> this code runs `git pull`, installs
requirements if requirements.txt changed, and touches the WSGI file so
PythonAnywhere reloads the site.

The endpoint stays switched off (returns 404) unless the DEPLOY_SECRET
environment variable is set, so it does nothing on your laptop.

Environment variables (set them in the .env file on PythonAnywhere):
    DEPLOY_SECRET     required; the same long random string you store as a
                      GitHub Actions secret. Requests not signed with it get 403.
    DEPLOY_BRANCH     optional; branch to deploy (default: main)
    DEPLOY_WSGI_PATH  optional; full path of your WSGI file, if the automatic
                      guess (/var/www/<username>_pythonanywhere_com_wsgi.py) is wrong
"""
import getpass
import hashlib
import hmac
import logging
import os
import subprocess
import sys
from pathlib import Path

from flask import Blueprint, abort, jsonify, request

logger = logging.getLogger(__name__)

deploy_bp = Blueprint('deploy', __name__)

REPO_DIR = Path(__file__).resolve().parent
OUTPUT_LIMIT = 2000  # characters of command output to send back to the caller


def signature_is_valid(secret, body, header):
    """Check a GitHub-style 'sha256=<hex>' HMAC signature of the raw request body."""
    if not secret or not header or not header.startswith('sha256='):
        return False
    expected = 'sha256=' + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, header)


def wsgi_file_path():
    """Find the WSGI file that PythonAnywhere watches; touching it reloads the site."""
    override = os.getenv('DEPLOY_WSGI_PATH')
    if override:
        return Path(override)
    domain = os.getenv('PYTHONANYWHERE_DOMAIN', 'pythonanywhere.com')
    host = f"{getpass.getuser()}.{domain}".lower().replace('.', '_')
    guess = Path('/var/www') / f"{host}_wsgi.py"
    if guess.exists():
        return guess
    candidates = sorted(Path('/var/www').glob('*_wsgi.py'))
    if len(candidates) == 1:
        return candidates[0]
    return guess


def _run(args, timeout=120):
    return subprocess.run(args, cwd=REPO_DIR, capture_output=True, text=True, timeout=timeout)


def _git(*args):
    return _run(['git', *args])


def _failure(step, result):
    output = (result.stdout + result.stderr)[-OUTPUT_LIMIT:]
    logger.error("Deploy failed during %s: %s", step, output)
    return jsonify(status='error', step=step, output=output), 500


def _install_requirements():
    # In a uWSGI worker sys.executable is not Python, so build the path from the
    # active environment instead.
    python = Path(sys.prefix) / 'bin' / 'python'
    args = [str(python), '-m', 'pip', 'install', '-r', 'requirements.txt']
    if sys.prefix == sys.base_prefix:  # no virtualenv: install into the user site
        args.append('--user')
    return _run(args, timeout=240)


@deploy_bp.route('/deploy', methods=['POST'])
def deploy():
    secret = os.getenv('DEPLOY_SECRET')
    if not secret:
        abort(404)

    body = request.get_data()
    if not signature_is_valid(secret, body, request.headers.get('X-Hub-Signature-256')):
        logger.warning("Rejected deploy request with a missing or bad signature")
        abort(403)

    if request.headers.get('X-GitHub-Event') == 'ping':
        return jsonify(status='pong')

    branch = os.getenv('DEPLOY_BRANCH', 'main')
    payload = request.get_json(silent=True) or {}
    if payload.get('ref') != f'refs/heads/{branch}':
        return jsonify(status='ignored', reason=f"not a push to {branch}")

    before = _git('rev-parse', 'HEAD')
    if before.returncode != 0:
        return _failure('git rev-parse', before)

    pull = _git('pull', '--ff-only', 'origin', branch)
    if pull.returncode != 0:
        return _failure('git pull', pull)

    after = _git('rev-parse', 'HEAD')
    old_sha, new_sha = before.stdout.strip(), after.stdout.strip()
    if old_sha == new_sha:
        return jsonify(status='up-to-date', commit=new_sha)

    changed = _git('diff', '--name-only', old_sha, new_sha).stdout.split()
    if 'requirements.txt' in changed:
        install = _install_requirements()
        if install.returncode != 0:
            return _failure('pip install', install)

    wsgi = wsgi_file_path()
    try:
        wsgi.touch()
    except OSError as exc:
        logger.error("Pulled %s but could not touch %s: %s", new_sha, wsgi, exc)
        return jsonify(status='error', step='reload',
                       output=f"Code updated to {new_sha}, but reloading failed: {exc}. "
                              "Set DEPLOY_WSGI_PATH or press Reload on the Web tab."), 500

    logger.info("Deployed %s -> %s", old_sha, new_sha)
    return jsonify(status='deployed', previous=old_sha, commit=new_sha, changed_files=changed)
