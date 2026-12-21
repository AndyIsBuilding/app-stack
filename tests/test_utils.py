import pytest
from datetime import datetime, date
import pytz
import sys
import os

# Add the parent directory to sys.path to import app
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from app import get_local_date

def test_get_local_date(app):
    """get_local_date returns today's date in the configured TIMEZONE."""
    with app.app_context():
        expected = datetime.now(pytz.timezone(os.environ['TIMEZONE'])).date()
        assert get_local_date() == expected


def test_get_local_date_follows_timezone(monkeypatch):
    """The date comes from TIMEZONE, not the machine clock.

    UTC+14 and UTC-11 are 25 hours apart, so their dates always differ.
    """
    dates = {}
    for tz in ('Pacific/Kiritimati', 'Pacific/Pago_Pago'):
        monkeypatch.setenv('TIMEZONE', tz)
        dates[tz] = get_local_date()
        assert dates[tz] == datetime.now(pytz.timezone(tz)).date()
    assert dates['Pacific/Kiritimati'] > dates['Pacific/Pago_Pago']


def test_get_local_date_defaults_to_utc(monkeypatch):
    monkeypatch.delenv('TIMEZONE', raising=False)
    assert get_local_date() == datetime.now(pytz.utc).date()
