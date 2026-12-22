"""Tests for the workout planner: scheduling, plans, logging and stats."""
import sqlite3
from datetime import date, timedelta

import pytest
from werkzeug.security import generate_password_hash

import app as app_module
from workout_schema import (is_scheduled_on, describe_schedule, effective_load, estimated_1rm, set_volume,
                            SEED_EXERCISES, apply_data_updates)

AJAX = {'X-Requested-With': 'XMLHttpRequest'}


def today():
    return app_module.get_local_date()


def db(app):
    conn = sqlite3.connect(app.config['DB_PATH'])
    conn.row_factory = sqlite3.Row
    return conn


def exercise_id(app, name, user_id=1):
    with db(app) as conn:
        return conn.execute("SELECT id FROM exercises WHERE user_id = ? AND name = ?", (user_id, name)).fetchone()['id']


@pytest.fixture
def logged_in(client, auth):
    assert auth.login().get_json()['success']
    client.get('/workouts')  # seeds the exercise library
    return client


def make_plan(client, app, **overrides):
    body = {
        'name': 'Upper Body', 'schedule_type': 'interval', 'interval': 3, 'start': today().isoformat(),
        'exercises': [{'exercise_id': exercise_id(app, 'Bicep Curl'), 'equipment': 'Dumbbell',
                       'target_sets': 3, 'target_reps': 10, 'target_weight': 25}],
    }
    body.update(overrides)
    res = client.post('/workouts/plans/save', json=body, headers=AJAX)
    return res


def session_id_from(res):
    assert res.status_code == 302
    return int(res.headers['Location'].rstrip('/').split('/')[-1])


# ------------------------------------------------------------ pure helpers

def test_weekly_schedule():
    monday = date(2026, 12, 14)
    assert is_scheduled_on('weekly', '0,3', None, None, monday)
    assert is_scheduled_on('weekly', '0,3', None, None, monday + timedelta(days=3))
    assert not is_scheduled_on('weekly', '0,3', None, None, monday + timedelta(days=1))
    # nothing before the start date
    assert not is_scheduled_on('weekly', '0', None, '2026-12-20', monday)


def test_interval_schedule_alternating_plans():
    start = date(2026, 12, 1)
    upper = [d for d in range(10) if is_scheduled_on('interval', None, 3, '2026-12-01', start + timedelta(days=d))]
    lower = [d for d in range(10) if is_scheduled_on('interval', None, 3, '2026-12-02', start + timedelta(days=d))]
    assert upper == [0, 3, 6, 9]
    assert lower == [1, 4, 7]
    assert not is_scheduled_on('interval', None, 3, None, start)  # needs a start date
    assert not is_scheduled_on('none', None, None, None, start)


def test_describe_schedule():
    assert describe_schedule('weekly', '0,2,4', None, None) == 'Every Mon, Wed, Fri'
    assert describe_schedule('interval', None, 3, '2026-12-01') == 'Every 3 days from Dec 1'
    assert describe_schedule('none', None, None, None) == 'Not scheduled'


def test_set_volume_counts_both_arms_for_dumbbells_and_cables():
    assert set_volume(30, 10, 'Dumbbell', 0, 100, None) == 600    # 30 x 2 x 10
    assert set_volume(20, 12, 'Cable', 0, 100, None) == 480       # two-cable chest fly
    assert set_volume(135, 5, 'Barbell', 0, 100, None) == 675
    assert set_volume(100, 10, 'Machine', 0, 100, None) == 1000
    assert set_volume(0, 5, 'Bodyweight', 1, 100, 180) == 900     # bodyweight counted once
    assert set_volume(30, 0, 'Dumbbell', 0, 100, None) == 0


def test_bodyweight_factors_and_squat_equipment():
    bw = 200
    assert set_volume(0, 10, 'Bodyweight', 1, 95, bw) == 1900      # pull-up / dip at 95%
    assert set_volume(0, 10, 'Bodyweight', 1, 64, bw) == 1280      # push-up at 64%
    assert set_volume(0, 10, 'Bodyweight', 1, 80, bw) == 1600      # bodyweight squat at 80%
    assert set_volume(20, 10, 'Dumbbell', 1, 80, bw) == 2000       # (20 x 2 + 160) x 10
    assert set_volume(100, 10, 'Machine', 1, 80, bw) == 1000       # machine squat: added weight only
    assert set_volume(30, 10, 'Cable', 1, 80, bw) == 600           # cable squat: added weight only (per arm)
    assert effective_load(100, 1, 80, bw, 'Machine') == 100
    assert effective_load(20, 1, 80, bw, 'Dumbbell') == 180


def test_seed_factors():
    seeds = {row[0]: row for row in SEED_EXERCISES}
    for name in ['Pull-Up', 'Pull-Up Negative', 'Dip']:
        assert seeds[name][4:] == (1, 95)
    assert seeds['Bench Dip'][4:] == (1, 50)
    assert seeds['Push-Up'][4:] == (1, 64)
    assert seeds['Squat'][4:] == (1, 80)


def test_data_update_moves_old_defaults_once(app):
    with db(app) as conn:
        conn.executemany(
            """INSERT INTO exercises (user_id, name, kind, is_bodyweight, bodyweight_pct)
               VALUES (?, ?, 'strength', ?, ?)""",
            [(7, 'Pull-Up', 1, 100), (7, 'Dip', 1, 90), (7, 'Bench Dip', 1, 100),
             (7, 'Push-Up', 1, 100), (7, 'Squat', 0, 100)])
        conn.execute("DELETE FROM workout_data_updates")
        apply_data_updates(conn)
        rows = {r[0]: (r[1], r[2]) for r in conn.execute(
            "SELECT name, is_bodyweight, bodyweight_pct FROM exercises WHERE user_id = 7")}
        assert rows == {'Pull-Up': (1, 95), 'Dip': (1, 90),   # a custom 90% is kept
                        'Bench Dip': (1, 50),
                        'Push-Up': (1, 64), 'Squat': (1, 80)}
        # runs once: a later edit back to 100% sticks
        conn.execute("UPDATE exercises SET bodyweight_pct = 100 WHERE user_id = 7 AND name = 'Pull-Up'")
        apply_data_updates(conn)
        assert conn.execute("SELECT bodyweight_pct FROM exercises WHERE user_id = 7 AND name = 'Pull-Up'").fetchone()[0] == 100


def test_load_and_1rm():
    assert effective_load(25, 0, 100, 180) == 25
    assert effective_load(0, 1, 100, 180) == 180          # pull-up
    assert effective_load(10, 1, 100, 180) == 190         # weighted dip
    assert effective_load(0, 1, 64, 200) == 128           # push-up
    assert effective_load(0, 1, 100, None) == 0           # no bodyweight logged
    assert estimated_1rm(100, 1) == 100
    assert estimated_1rm(100, 10) == pytest.approx(133.33, 0.01)
    assert estimated_1rm(100, 15) is None


# ------------------------------------------------------------ pages and access

def test_workout_pages_require_login(client):
    for url in ['/workouts', '/workouts/plans', '/workouts/progress', '/workouts/exercises', '/api/workouts/summary']:
        assert client.get(url).status_code == 302


def test_library_is_seeded_once(logged_in, app):
    logged_in.get('/workouts/exercises')
    with db(app) as conn:
        count = conn.execute("SELECT COUNT(*) FROM exercises WHERE user_id = 1").fetchone()[0]
    assert count == len(SEED_EXERCISES)
    for url in ['/workouts', '/workouts/plans', '/workouts/plans/new', '/workouts/progress',
                '/workouts/exercises', '/workouts/history']:
        assert logged_in.get(url).status_code == 200, url


def test_add_exercise_and_reject_duplicate(logged_in):
    body = {'name': 'Cable Fly', 'kind': 'strength', 'muscle_group': 'Chest', 'default_equipment': 'Cable'}
    res = logged_in.post('/workouts/exercises/save', json=body, headers=AJAX)
    assert res.get_json()['exercise']['default_equipment'] == 'Cable'
    res = logged_in.post('/workouts/exercises/save', json=body, headers=AJAX)
    assert res.status_code == 400
    assert 'already have' in res.get_json()['toast']['message']


# ------------------------------------------------------------ plans

def test_plans_do_not_store_reps(logged_in, app):
    make_plan(logged_in, app)
    with db(app) as conn:
        row = conn.execute("SELECT target_sets, target_reps, target_weight FROM workout_template_exercises").fetchone()
    assert (row['target_sets'], row['target_reps'], row['target_weight']) == (3, None, 25)


def test_plan_validation(logged_in, app):
    assert make_plan(logged_in, app, name='').status_code == 400
    assert make_plan(logged_in, app, schedule_type='weekly', weekdays=[]).status_code == 400
    assert make_plan(logged_in, app, start='').status_code == 400
    assert make_plan(logged_in, app, interval=0).status_code == 400


def test_scheduled_plan_shows_on_today_and_dashboard(logged_in, app):
    assert make_plan(logged_in, app).get_json()['success']
    page = logged_in.get('/workouts').data
    assert b'Upper Body' in page and b'Scheduled' in page
    dash = logged_in.get('/dashboard').data
    assert b"Today&#39;s workout" in dash and b'Upper Body' in dash
    assert b'tab-badge' in dash  # nav badge for the pending workout


def test_plan_not_due_today_is_not_reminded(logged_in, app):
    tomorrow = (today() + timedelta(days=1)).isoformat()
    make_plan(logged_in, app, start=tomorrow)
    assert b'Rest day' in logged_in.get('/workouts').data
    assert b'wk-banner' not in logged_in.get('/dashboard').data


# ------------------------------------------------------------ logging

def test_start_from_plan_prefills_targets_then_last_time(logged_in, app):
    plan_id = make_plan(logged_in, app).get_json()['id']
    first = session_id_from(logged_in.post('/workouts/start', data={'template_id': plan_id}))

    # Starting the same plan again today resumes instead of duplicating
    assert session_id_from(logged_in.post('/workouts/start', data={'template_id': plan_id})) == first

    with db(app) as conn:
        sets = conn.execute("""SELECT weight, reps, done FROM workout_sets s
                               JOIN workout_session_exercises wse ON s.session_exercise_id = wse.id
                               WHERE wse.session_id = ?""", (first,)).fetchall()
    # Starting weight from the plan; reps are left for you to pick on the day
    assert [(s['weight'], s['reps'], s['done']) for s in sets] == [(25, None, 0)] * 3

    curl = exercise_id(app, 'Bicep Curl')
    yesterday = (today() - timedelta(days=1)).isoformat()
    logged_in.post(f'/workouts/session/{first}/save', json={
        'name': 'Upper Body', 'date': yesterday, 'completed': True,
        'exercises': [{'exercise_id': curl, 'equipment': 'Dumbbell',
                       'sets': [{'weight': 30, 'reps': 8, 'done': True}] * 2}]})

    # The next session pre-fills from what was done last time, not the target
    second = session_id_from(logged_in.post('/workouts/start', data={'template_id': plan_id}))
    assert second != first
    with db(app) as conn:
        sets = conn.execute("""SELECT weight, reps FROM workout_sets s
                               JOIN workout_session_exercises wse ON s.session_exercise_id = wse.id
                               WHERE wse.session_id = ?""", (second,)).fetchall()
    assert [(s['weight'], s['reps']) for s in sets] == [(30, None)] * 3
    page = logged_in.get(f'/workouts/session/{second}').get_data(as_text=True)
    # "Last time" hint (tojson writes × as \u00d7), last time's volume and reps for placeholders
    assert '2\\u00d78 @ 30 lb each' in page
    assert '"volume": 960' in page          # 30 x 2 arms x 8 reps x 2 sets
    assert '"reps": [8, 8]' in page


def test_save_session_totals_include_bodyweight(logged_in, app):
    with db(app) as conn:
        conn.execute("INSERT INTO weight_logs (date, weight, user_id) VALUES (?, ?, 1)",
                     ((today() - timedelta(days=5)).isoformat(), 80))  # kg -> 176.4 lb
    sid = session_id_from(logged_in.post('/workouts/start', data={'date': today().isoformat()}))
    res = logged_in.post(f'/workouts/session/{sid}/save', json={
        'name': 'Pull day', 'date': today().isoformat(),
        'exercises': [
            {'exercise_id': exercise_id(app, 'Pull-Up'), 'equipment': 'Bodyweight',
             'sets': [{'weight': 0, 'reps': 5, 'done': True}, {'weight': 0, 'reps': 5, 'done': False}]},
            {'exercise_id': exercise_id(app, 'Lat Pulldown'), 'equipment': 'Machine',
             'sets': [{'weight': 100, 'reps': 10, 'done': True}]},
            {'exercise_id': exercise_id(app, 'Bicep Curl'), 'equipment': 'Dumbbell',
             'sets': [{'weight': 30, 'reps': 10, 'done': True}]},
            {'exercise_id': exercise_id(app, 'Elliptical'),
             'sets': [{'duration_min': 20, 'distance_mi': 2, 'intensity': 8, 'done': True}]},
        ]})
    totals = res.get_json()['totals']
    assert totals['sets'] == 3                       # unchecked set not counted
    assert totals['volume'] == round(176.4 * 0.95 * 5 + 1000 + 30 * 2 * 10)  # pull-ups at 95%
    assert totals['cardio_min'] == 20


def test_cannot_log_in_the_future(logged_in, app):
    future = (today() + timedelta(days=1)).isoformat()
    res = logged_in.post('/workouts/start', data={'date': future})
    assert res.status_code == 302
    with db(app) as conn:
        assert conn.execute("SELECT COUNT(*) FROM workout_sessions").fetchone()[0] == 0
    sid = session_id_from(logged_in.post('/workouts/start', data={'date': today().isoformat()}))
    res = logged_in.post(f'/workouts/session/{sid}/save', json={'name': 'x', 'date': future, 'exercises': []})
    assert res.status_code == 400


def test_other_users_cannot_touch_my_workouts(logged_in, app, client, auth):
    sid = session_id_from(logged_in.post('/workouts/start', data={'date': today().isoformat()}))
    with db(app) as conn:
        conn.execute("INSERT INTO users (username, password) VALUES ('other', ?)", (generate_password_hash('password'),))
    auth.logout()
    auth.login(username='other')
    assert client.get(f'/workouts/session/{sid}').status_code == 302
    assert client.post(f'/workouts/session/{sid}/save', json={'name': 'hijack'}, headers=AJAX).status_code == 404
    client.post(f'/workouts/session/{sid}/delete')
    with db(app) as conn:
        assert conn.execute("SELECT name FROM workout_sessions WHERE id = ?", (sid,)).fetchone()['name'] == 'Workout'


def test_delete_session(logged_in, app):
    sid = session_id_from(logged_in.post('/workouts/start', data={'date': today().isoformat()}))
    logged_in.post(f'/workouts/session/{sid}/delete')
    with db(app) as conn:
        assert conn.execute("SELECT COUNT(*) FROM workout_sessions").fetchone()[0] == 0


# ------------------------------------------------------------ stats

def test_progress_apis(logged_in, app):
    squat = exercise_id(app, 'Squat')
    for days_ago, weight in [(14, 40), (7, 45), (0, 50)]:
        d = (today() - timedelta(days=days_ago)).isoformat()
        sid = session_id_from(logged_in.post('/workouts/start', data={'date': d}))
        logged_in.post(f'/workouts/session/{sid}/save', json={
            'name': 'Legs', 'date': d, 'completed': True,
            'exercises': [{'exercise_id': squat, 'equipment': 'Dumbbell',
                           'sets': [{'weight': weight, 'reps': 10, 'done': True}] * 3}]})

    summary = logged_in.get('/api/workouts/summary').get_json()
    assert len(summary['weeks']) == 12
    # dumbbell squats: weight x 2 arms x 10 reps x 3 sets
    assert summary['weeks'][-1]['volume'] == 3000
    assert sum(w['volume'] for w in summary['weeks']) == 2400 + 2700 + 3000
    assert summary['muscle_groups'][0] == {'muscle_group': 'Quads', 'sets': 9, 'volume': 8100}

    points = logged_in.get(f'/api/workouts/exercise/{squat}').get_json()['points']
    assert [p['top_load'] for p in points] == [40, 45, 50]          # per dumbbell
    assert points[-1]['e1rm'] == pytest.approx(66.7, 0.01)
    assert points[-1]['volume'] == 3000
    assert b'Squat' in logged_in.get('/workouts/progress').data


# ------------------------------------------------------------ cardio RPM

def test_elliptical_logs_rpm(logged_in, app):
    ell = exercise_id(app, 'Elliptical')
    with db(app) as conn:
        flags = dict(conn.execute("SELECT name, tracks_rpm FROM exercises WHERE kind = 'cardio'").fetchall())
    assert flags['Elliptical'] == 1 and flags['Run'] == 0

    res = make_plan(logged_in, app, exercises=[{'exercise_id': ell, 'target_duration': 30, 'target_rpm': 140}])
    plan_id = res.get_json()['id']
    sid = session_id_from(logged_in.post('/workouts/start', data={'date': today().isoformat(),
                                                                   'template_id': plan_id}))
    with db(app) as conn:
        row = conn.execute("SELECT duration_min, distance_mi, rpm FROM workout_sets").fetchone()
    assert (row['duration_min'], row['distance_mi'], row['rpm']) == (30, None, 140)  # distance stays optional

    logged_in.post(f'/workouts/session/{sid}/save', json={
        'name': 'Cardio', 'date': today().isoformat(),
        'exercises': [{'exercise_id': ell, 'sets': [{'duration_min': 20, 'rpm': 150, 'done': True},
                                                    {'duration_min': 10, 'rpm': 130, 'done': True}]}]})
    points = logged_in.get(f'/api/workouts/exercise/{ell}').get_json()['points']
    assert points[-1]['rpm'] == 140 and points[-1]['duration_min'] == 30
    assert points[-1]['distance_mi'] == 0


def test_exercise_rpm_flag_is_saved(logged_in, app):
    res = logged_in.post('/workouts/exercises/save', json={'name': 'Spin Bike', 'kind': 'cardio', 'tracks_rpm': True},
                         headers=AJAX)
    assert res.get_json()['exercise']['tracks_rpm'] is True
    res = logged_in.post('/workouts/exercises/save', json={'name': 'Curl 2', 'kind': 'strength', 'tracks_rpm': True},
                         headers=AJAX)
    assert res.get_json()['exercise']['tracks_rpm'] is False  # strength exercises don't log RPM


def test_old_database_gets_rpm_columns(tmp_path):
    from workout_schema import create_workout_tables, WORKOUT_TABLES_SQL
    conn = sqlite3.connect(tmp_path / 'old.db')
    old_sql = (WORKOUT_TABLES_SQL.replace('    tracks_rpm INTEGER DEFAULT 0,\n', '')
               .replace('    target_rpm REAL,\n', '').replace('    rpm REAL,\n', ''))
    conn.executescript(old_sql)
    conn.execute("INSERT INTO exercises (user_id, name, kind) VALUES (1, 'Elliptical', 'cardio')")
    create_workout_tables(conn)
    apply_data_updates(conn)
    for table, col in [('exercises', 'tracks_rpm'), ('workout_template_exercises', 'target_rpm'),
                       ('workout_sets', 'rpm')]:
        assert col in {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
    assert conn.execute("SELECT tracks_rpm FROM exercises WHERE name = 'Elliptical'").fetchone()[0] == 1


# ------------------------------------------------------------ cardio summaries

def test_cardio_summary_shows_only_what_was_logged():
    from workout_schema import cardio_stats, describe_cardio, format_pace
    run = cardio_stats([{'duration_min': 28.5, 'distance_mi': 3, 'intensity': None, 'rpm': None}])
    assert run['pace'] == 9.5 and format_pace(run['pace']) == '9:30'
    assert describe_cardio(run) == '28.5 min · 3 mi · 9:30/mi'
    ell = cardio_stats([{'duration_min': 20, 'distance_mi': None, 'intensity': 8, 'rpm': 150},
                        {'duration_min': 10, 'distance_mi': None, 'intensity': 6, 'rpm': 130}])
    assert describe_cardio(ell) == '30 min · level 8 · 140 rpm'
    # an interval without miles doesn't count toward pace
    mixed = cardio_stats([{'duration_min': 20, 'distance_mi': 2}, {'duration_min': 10, 'distance_mi': None}])
    assert mixed['pace'] == 10


def test_history_lists_cardio_details(logged_in, app):
    d = today().isoformat()
    sid = session_id_from(logged_in.post('/workouts/start', data={'date': d}))
    logged_in.post(f'/workouts/session/{sid}/save', json={
        'name': 'Cardio', 'date': d, 'completed': True,
        'exercises': [{'exercise_id': exercise_id(app, 'Run'),
                       'sets': [{'duration_min': 30, 'distance_mi': 3, 'done': True}]},
                      {'exercise_id': exercise_id(app, 'Elliptical'),
                       'sets': [{'duration_min': 20, 'rpm': 145, 'done': True}]}]})
    for url in ['/workouts/history', '/workouts']:
        page = logged_in.get(url).get_data(as_text=True)
        assert 'Run: 30 min · 3 mi · 10:00/mi' in page
        assert 'Elliptical: 20 min · 145 rpm' in page
        assert '0 sets' not in page                     # cardio-only workout
    points = logged_in.get(f"/api/workouts/exercise/{exercise_id(app, 'Run')}").get_json()['points']
    assert points[-1]['pace'] == 10 and points[-1]['rpm'] is None
