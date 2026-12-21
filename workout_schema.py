"""Schema, seed data and pure calculation helpers for the workout planner.

Kept in its own module so app.py (init_db), migrate_db.py (production
migration) and the test fixtures all create exactly the same tables.

Conventions:
- Lifting weights are stored in pounds (the app's bodyweight log stays in kg).
- Dumbbell and cable weights are entered per dumbbell / per cable (per arm),
  and count twice toward volume. Barbell, machine, kettlebell and other
  weights are a single total and count once.
- For bodyweight exercises, a set's `weight` is *added* weight (e.g. a belt
  for dips); the effective load adds bodyweight * bodyweight_pct / 100.
- Only sets marked done count toward stats.
"""
from datetime import date as date_cls

KG_TO_LBS = 2.20462

EQUIPMENT_OPTIONS = ['Dumbbell', 'Barbell', 'Machine', 'Cable', 'Bodyweight', 'Kettlebell', 'Other']
CARDIO_EQUIPMENT = 'Cardio'
# Equipment where the entered weight is per arm, so volume counts it twice.
PER_ARM_EQUIPMENT = {'Dumbbell', 'Cable'}

MUSCLE_GROUPS = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Traps',
                 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Core', 'Full Body', 'Cardio']

# name, kind, muscle_group, default_equipment, is_bodyweight, bodyweight_pct
SEED_EXERCISES = [
    ('Bicep Curl', 'strength', 'Biceps', 'Dumbbell', 0, 100),
    ('Hammer Curl', 'strength', 'Biceps', 'Dumbbell', 0, 100),
    ('Push-Up', 'strength', 'Chest', 'Bodyweight', 1, 64),
    ('Bench Press', 'strength', 'Chest', 'Barbell', 0, 100),
    ('Chest Fly', 'strength', 'Chest', 'Dumbbell', 0, 100),
    ('Romanian Deadlift', 'strength', 'Hamstrings', 'Dumbbell', 0, 100),
    ('Deadlift', 'strength', 'Hamstrings', 'Barbell', 0, 100),
    ('Squat', 'strength', 'Quads', 'Dumbbell', 0, 100),
    ('Lunge', 'strength', 'Quads', 'Dumbbell', 0, 100),
    ('Leg Press', 'strength', 'Quads', 'Machine', 0, 100),
    ('Leg Extension', 'strength', 'Quads', 'Machine', 0, 100),
    ('Leg Curl', 'strength', 'Hamstrings', 'Machine', 0, 100),
    ('Calf Raise', 'strength', 'Calves', 'Dumbbell', 0, 100),
    ('Shoulder Press', 'strength', 'Shoulders', 'Dumbbell', 0, 100),
    ('Front Raise', 'strength', 'Shoulders', 'Dumbbell', 0, 100),
    ('Lateral Raise', 'strength', 'Shoulders', 'Dumbbell', 0, 100),
    ('Front Lift', 'strength', 'Shoulders', 'Dumbbell', 0, 100),
    ('Bent-Over Row', 'strength', 'Back', 'Dumbbell', 0, 100),
    ('Seated Row', 'strength', 'Back', 'Machine', 0, 100),
    ('Lat Pulldown', 'strength', 'Back', 'Machine', 0, 100),
    ('Pull-Up', 'strength', 'Back', 'Bodyweight', 1, 100),
    ('Pull-Up Negative', 'strength', 'Back', 'Bodyweight', 1, 100),
    ('Dip', 'strength', 'Triceps', 'Bodyweight', 1, 100),
    ('Bench Dip', 'strength', 'Triceps', 'Bodyweight', 1, 100),
    ('Tricep Extension', 'strength', 'Triceps', 'Dumbbell', 0, 100),
    ('Shrug', 'strength', 'Traps', 'Dumbbell', 0, 100),
    ('Run', 'cardio', 'Cardio', CARDIO_EQUIPMENT, 0, 100),
    ('Treadmill Walk', 'cardio', 'Cardio', CARDIO_EQUIPMENT, 0, 100),
    ('Elliptical', 'cardio', 'Cardio', CARDIO_EQUIPMENT, 0, 100),
    ('Stationary Bike', 'cardio', 'Cardio', CARDIO_EQUIPMENT, 0, 100),
    ('Rowing Machine', 'cardio', 'Cardio', CARDIO_EQUIPMENT, 0, 100),
    ('Stair Climber', 'cardio', 'Cardio', CARDIO_EQUIPMENT, 0, 100),
]

WORKOUT_TABLES_SQL = '''
CREATE TABLE IF NOT EXISTS exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'strength',
    muscle_group TEXT,
    default_equipment TEXT,
    is_bodyweight INTEGER DEFAULT 0,
    bodyweight_pct REAL DEFAULT 100,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id),
    UNIQUE(user_id, name)
);
CREATE TABLE IF NOT EXISTS workout_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    notes TEXT,
    schedule_type TEXT DEFAULT 'none',
    schedule_weekdays TEXT,
    schedule_interval INTEGER,
    schedule_start TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS workout_template_exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    template_id INTEGER NOT NULL,
    exercise_id INTEGER NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    equipment TEXT,
    target_sets INTEGER,
    target_reps INTEGER,
    target_weight REAL,
    target_duration REAL,
    target_distance REAL,
    target_intensity REAL,
    FOREIGN KEY (template_id) REFERENCES workout_templates(id),
    FOREIGN KEY (exercise_id) REFERENCES exercises(id)
);
CREATE TABLE IF NOT EXISTS workout_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    template_id INTEGER,
    name TEXT NOT NULL,
    date TEXT NOT NULL,
    notes TEXT,
    bodyweight_lbs REAL,
    completed INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (template_id) REFERENCES workout_templates(id)
);
CREATE INDEX IF NOT EXISTS idx_workout_sessions_user_date ON workout_sessions(user_id, date);
CREATE TABLE IF NOT EXISTS workout_session_exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL,
    exercise_id INTEGER NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    equipment TEXT,
    notes TEXT,
    FOREIGN KEY (session_id) REFERENCES workout_sessions(id),
    FOREIGN KEY (exercise_id) REFERENCES exercises(id)
);
CREATE INDEX IF NOT EXISTS idx_wse_session ON workout_session_exercises(session_id);
CREATE INDEX IF NOT EXISTS idx_wse_exercise ON workout_session_exercises(exercise_id);
CREATE TABLE IF NOT EXISTS workout_sets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_exercise_id INTEGER NOT NULL,
    set_number INTEGER NOT NULL,
    weight REAL,
    reps INTEGER,
    duration_min REAL,
    distance_mi REAL,
    intensity REAL,
    done INTEGER DEFAULT 1,
    FOREIGN KEY (session_exercise_id) REFERENCES workout_session_exercises(id)
);
CREATE INDEX IF NOT EXISTS idx_workout_sets_wse ON workout_sets(session_exercise_id);
'''


def create_workout_tables(conn):
    """Create all workout tables (idempotent)."""
    conn.executescript(WORKOUT_TABLES_SQL)


def seed_exercises(conn, user_id, created_at=None):
    """Give a user the starter exercise library. Skips names they already have."""
    conn.executemany(
        '''INSERT OR IGNORE INTO exercises
           (user_id, name, kind, muscle_group, default_equipment, is_bodyweight, bodyweight_pct, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)''',
        [(user_id, *row, created_at) for row in SEED_EXERCISES])


# ---------------------------------------------------------------- scheduling

def parse_weekdays(value):
    """'0,3,5' -> {0, 3, 5} (Monday = 0)."""
    if not value:
        return set()
    return {int(d) for d in str(value).split(',') if d.strip().isdigit() and 0 <= int(d) <= 6}


def is_scheduled_on(schedule_type, weekdays, interval, start, day):
    """Does a template's schedule land on `day` (a date)?

    weekly:   any of the chosen weekdays, on or after the start date (if set)
    interval: every `interval` days counting from the start date
    """
    start_date = date_cls.fromisoformat(start) if start else None
    if start_date and day < start_date:
        return False
    if schedule_type == 'weekly':
        return day.weekday() in parse_weekdays(weekdays)
    if schedule_type == 'interval':
        if not start_date or not interval or interval < 1:
            return False
        return (day - start_date).days % interval == 0
    return False


WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']


def describe_schedule(schedule_type, weekdays, interval, start):
    if schedule_type == 'weekly':
        days = sorted(parse_weekdays(weekdays))
        if not days:
            return 'Weekly (no days picked)'
        if days == list(range(7)):
            return 'Every day'
        return 'Every ' + ', '.join(WEEKDAY_SHORT[d] for d in days)
    if schedule_type == 'interval' and interval:
        when = ''
        if start:
            d = date_cls.fromisoformat(start)
            when = f' from {d:%b} {d.day}'
        return 'Every day' + when if interval == 1 else f'Every {interval} days{when}'
    return 'Not scheduled'


# ---------------------------------------------------------------- set math

def effective_load(weight, is_bodyweight, bodyweight_pct, bodyweight_lbs):
    """Pounds actually moved per rep."""
    load = weight or 0
    if is_bodyweight and bodyweight_lbs:
        load += bodyweight_lbs * (bodyweight_pct if bodyweight_pct is not None else 100) / 100
    return load


def weight_multiplier(equipment):
    """2 for per-arm equipment (dumbbells, cables), otherwise 1."""
    return 2 if equipment in PER_ARM_EQUIPMENT else 1


def set_volume(weight, reps, equipment, is_bodyweight, bodyweight_pct, bodyweight_lbs):
    """Pounds moved in one set: (weight x arms + bodyweight share) x reps.

    e.g. 30 lb dumbbell curls x 10 reps = 30 x 2 x 10 = 600 lb.
    Bodyweight is counted once, whatever the equipment.
    """
    if not reps:
        return 0
    load = (weight or 0) * weight_multiplier(equipment)
    load = effective_load(load, is_bodyweight, bodyweight_pct, bodyweight_lbs)
    return load * reps


def estimated_1rm(load, reps):
    """Epley estimate. Not meaningful past ~12 reps, so those return None."""
    if not load or not reps or reps < 1 or reps > 12:
        return None
    return load if reps == 1 else load * (1 + reps / 30)
