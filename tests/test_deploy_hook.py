"""Tests for the push-to-deploy endpoint in deploy_hook.py.

These use a bare Flask app with only the deploy blueprint, and fake out every
git/pip call, so nothing on disk changes when they run.
"""
import hashlib
import hmac
import json
import os
import subprocess

import pytest
from flask import Flask

import deploy_hook

SECRET = 'test-secret'


def sign(body, secret=SECRET):
    return 'sha256=' + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


class FakeRunner:
    """Stands in for subprocess.run and records each command."""

    def __init__(self, shas=('aaa', 'bbb'), changed='app.py\n', fail_on=None):
        self.shas = list(shas)
        self.changed = changed
        self.fail_on = fail_on
        self.calls = []

    def __call__(self, args, **kwargs):
        self.calls.append(args)
        name = args[1] if args[0] == 'git' else 'pip'
        if self.fail_on == name:
            return subprocess.CompletedProcess(args, 1, '', f'{name} broke')
        out = ''
        if name == 'rev-parse':
            out = self.shas.pop(0) + '\n'
        elif name == 'diff':
            out = self.changed
        return subprocess.CompletedProcess(args, 0, out, '')


@pytest.fixture
def deploy_client(monkeypatch, tmp_path):
    wsgi = tmp_path / 'site_wsgi.py'
    wsgi.write_text('# wsgi')
    monkeypatch.setenv('DEPLOY_SECRET', SECRET)
    monkeypatch.setenv('DEPLOY_WSGI_PATH', str(wsgi))
    monkeypatch.delenv('DEPLOY_BRANCH', raising=False)
    test_app = Flask(__name__)
    test_app.register_blueprint(deploy_hook.deploy_bp)
    client = test_app.test_client()
    client.wsgi_file = wsgi
    return client


def post(client, payload, signature=None, event='push'):
    body = json.dumps(payload).encode()
    headers = {'Content-Type': 'application/json', 'X-GitHub-Event': event}
    headers['X-Hub-Signature-256'] = signature if signature is not None else sign(body)
    return client.post('/deploy', data=body, headers=headers)


def test_disabled_without_secret(deploy_client, monkeypatch):
    monkeypatch.delenv('DEPLOY_SECRET')
    assert post(deploy_client, {'ref': 'refs/heads/main'}).status_code == 404


def test_rejects_bad_signature(deploy_client, monkeypatch):
    runner = FakeRunner()
    monkeypatch.setattr(deploy_hook.subprocess, 'run', runner)
    resp = post(deploy_client, {'ref': 'refs/heads/main'}, signature=sign(b'other body'))
    assert resp.status_code == 403
    assert runner.calls == []


def test_rejects_missing_signature(deploy_client):
    resp = deploy_client.post('/deploy', json={'ref': 'refs/heads/main'})
    assert resp.status_code == 403


def test_ping(deploy_client):
    resp = post(deploy_client, {'zen': 'hi'}, event='ping')
    assert resp.get_json()['status'] == 'pong'


def test_ignores_other_branches(deploy_client, monkeypatch):
    runner = FakeRunner()
    monkeypatch.setattr(deploy_hook.subprocess, 'run', runner)
    resp = post(deploy_client, {'ref': 'refs/heads/feature'})
    assert resp.get_json()['status'] == 'ignored'
    assert runner.calls == []


def test_deploys_and_reloads(deploy_client, monkeypatch):
    runner = FakeRunner()
    monkeypatch.setattr(deploy_hook.subprocess, 'run', runner)
    old_time = 1_000_000_000
    os.utime(deploy_client.wsgi_file, (old_time, old_time))

    resp = post(deploy_client, {'ref': 'refs/heads/main'})

    data = resp.get_json()
    assert resp.status_code == 200, data
    assert data['status'] == 'deployed'
    assert data['commit'] == 'bbb'
    assert ['git', 'pull', '--ff-only', 'origin', 'main'] in runner.calls
    assert not any('pip' in call for call in runner.calls)
    assert deploy_client.wsgi_file.stat().st_mtime > old_time  # touched -> reload


def test_installs_requirements_when_changed(deploy_client, monkeypatch):
    runner = FakeRunner(changed='app.py\nrequirements.txt\n')
    monkeypatch.setattr(deploy_hook.subprocess, 'run', runner)
    resp = post(deploy_client, {'ref': 'refs/heads/main'})
    assert resp.get_json()['status'] == 'deployed'
    assert any(call[1:4] == ['-m', 'pip', 'install'] for call in runner.calls)


def test_up_to_date_skips_reload(deploy_client, monkeypatch):
    runner = FakeRunner(shas=('aaa', 'aaa'))
    monkeypatch.setattr(deploy_hook.subprocess, 'run', runner)
    resp = post(deploy_client, {'ref': 'refs/heads/main'})
    assert resp.get_json()['status'] == 'up-to-date'


def test_reports_failed_pull(deploy_client, monkeypatch):
    runner = FakeRunner(fail_on='pull')
    monkeypatch.setattr(deploy_hook.subprocess, 'run', runner)
    resp = post(deploy_client, {'ref': 'refs/heads/main'})
    assert resp.status_code == 500
    assert resp.get_json()['step'] == 'git pull'
