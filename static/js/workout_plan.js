// Plan editor: name, schedule (weekly days or every N days) and target exercises.
(function () {
    const esc = WK.escape;
    const byId = Object.fromEntries(WK_LIBRARY.map(e => [e.id, e]));
    const plan = {
        id: WK_PLAN.id,
        schedule_type: WK_PLAN.schedule_type || 'none',
        weekdays: new Set(WK_PLAN.weekdays || []),
        exercises: (WK_PLAN.exercises || []).filter(e => byId[e.exercise_id]).map(e => ({ ...e })),
    };

    // ------------------------------------------------------------ schedule

    function parseDate(iso) {
        const [y, m, d] = (iso || '').split('-').map(Number);
        return y ? new Date(y, m - 1, d) : null;
    }

    // Mirrors workout_schema.is_scheduled_on (Monday = 0).
    function scheduledOn(day) {
        const start = parseDate(document.getElementById('sched-start').value);
        const every = Number(document.getElementById('sched-every').value);
        if (plan.schedule_type === 'weekly') return plan.weekdays.has((day.getDay() + 6) % 7);
        if (plan.schedule_type === 'interval') {
            if (!start || !every || every < 1 || day < start) return false;
            return Math.round((day - start) / 86400000) % every === 0;
        }
        return false;
    }

    function renderSchedule() {
        document.querySelectorAll('[data-schedule]').forEach(b => {
            const on = b.dataset.schedule === plan.schedule_type;
            b.classList.toggle('active', on);
            b.setAttribute('aria-checked', on);
        });
        document.getElementById('sched-weekly').classList.toggle('hidden', plan.schedule_type !== 'weekly');
        document.getElementById('sched-interval').classList.toggle('hidden', plan.schedule_type !== 'interval');
        document.querySelectorAll('[data-dow]').forEach(b => {
            const on = plan.weekdays.has(Number(b.dataset.dow));
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', on);
        });

        const preview = document.getElementById('sched-preview');
        if (plan.schedule_type === 'none') {
            preview.innerHTML = '<span class="wk-subtle">Start this plan whenever you like. It won\'t show up as a reminder.</span>';
            return;
        }
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const dates = [];
        for (let i = 0; i < 90 && dates.length < 5; i++) {
            const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
            if (scheduledOn(d)) dates.push(i === 0 ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }));
        }
        preview.innerHTML = dates.length
            ? '<span class="wk-subtle">Next:</span> ' + dates.map(d => `<span class="wk-tag">${esc(d)}</span>`).join(' ')
            : '<span class="wk-subtle">Pick days to see the upcoming dates.</span>';
    }

    document.querySelectorAll('[data-schedule]').forEach(b => b.addEventListener('click', () => {
        plan.schedule_type = b.dataset.schedule;
        renderSchedule();
    }));
    document.querySelectorAll('[data-dow]').forEach(b => b.addEventListener('click', () => {
        const d = Number(b.dataset.dow);
        plan.weekdays.has(d) ? plan.weekdays.delete(d) : plan.weekdays.add(d);
        renderSchedule();
    }));
    ['sched-every', 'sched-start'].forEach(id => document.getElementById(id).addEventListener('input', renderSchedule));

    // ------------------------------------------------------------ exercises

    const $list = document.getElementById('plan-exercises');

    function field(name, value, label, mode = 'decimal') {
        return `<div><label class="wk-label text-center">${label}</label>
            <input class="wk-input" data-field="${name}" inputmode="${mode}" value="${value ?? ''}" aria-label="${label}"></div>`;
    }

    // Dumbbells and cables are entered per arm.
    function weightLabel(ex, equipment) {
        if (ex.is_bodyweight && !WK_NO_BODYWEIGHT.includes(equipment)) return 'Added lb';
        return WK_PER_ARM.includes(equipment) ? 'Starting lb each' : 'Starting lb';
    }

    function card(item, idx) {
        const ex = byId[item.exercise_id];
        const isCardio = ex.kind === 'cardio';
        const targets = isCardio
            ? field('target_duration', item.target_duration, 'Minutes') + field('target_distance', item.target_distance, 'Miles') + field('target_intensity', item.target_intensity, 'Level') + (ex.tracks_rpm ? field('target_rpm', item.target_rpm, 'RPM') : '')
            : field('target_sets', item.target_sets, 'Sets', 'numeric') + field('target_weight', item.target_weight, weightLabel(ex, item.equipment));
        const equipment = isCardio ? '' : `<select class="wk-chip-select" data-field="equipment" aria-label="Equipment">
            ${WK_EQUIPMENT.map(o => `<option ${o === item.equipment ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
        return `<div class="wk-card wk-exercise" data-ex="${idx}">
            <div class="wk-exercise-head">
                <div class="min-w-0">
                    <div class="wk-exercise-name">${esc(ex.name)}</div>
                    <div class="flex items-center gap-2 mt-1"><span class="wk-tag">${esc(ex.muscle_group || '')}</span>${equipment}</div>
                </div>
                <div class="flex shrink-0">
                    <button type="button" class="wk-icon-btn" data-action="up" aria-label="Move up" ${idx === 0 ? 'disabled' : ''}><span class="material-symbols-outlined">arrow_upward</span></button>
                    <button type="button" class="wk-icon-btn" data-action="down" aria-label="Move down" ${idx === plan.exercises.length - 1 ? 'disabled' : ''}><span class="material-symbols-outlined">arrow_downward</span></button>
                    <button type="button" class="wk-icon-btn" data-action="remove" aria-label="Remove"><span class="material-symbols-outlined">delete</span></button>
                </div>
            </div>
            <div class="wk-target-grid" style="grid-template-columns:repeat(${isCardio ? 3 : 2}, 1fr)">${targets}</div>
            ${isCardio ? '' : '<p class="wk-subtle mt-2">Reps are up to you on the day.</p>'}
        </div>`;
    }

    function render() {
        $list.innerHTML = plan.exercises.length
            ? plan.exercises.map(card).join('')
            : '<div class="wk-card wk-empty">No exercises yet. When you start the workout, last time\'s weights are filled in (or the starting weight here the first time), and last time\'s reps show as hints.</div>';
    }

    $list.addEventListener('input', e => {
        const f = e.target.dataset.field;
        const c = e.target.closest('[data-ex]');
        if (!f || !c) return;
        const i = Number(c.dataset.ex);
        if (f === 'equipment') {
            plan.exercises[i].equipment = e.target.value;
            render();  // weight label depends on equipment
        } else {
            plan.exercises[i][f] = WK.numOrNull(e.target.value);
        }
    });

    $list.addEventListener('click', e => {
        const btn = e.target.closest('[data-action]');
        const c = e.target.closest('[data-ex]');
        if (!btn || !c) return;
        const i = Number(c.dataset.ex);
        if (btn.dataset.action === 'remove') plan.exercises.splice(i, 1);
        else {
            const j = btn.dataset.action === 'up' ? i - 1 : i + 1;
            if (j < 0 || j >= plan.exercises.length) return;
            [plan.exercises[i], plan.exercises[j]] = [plan.exercises[j], plan.exercises[i]];
        }
        render();
    });

    document.getElementById('plan-add-exercise').addEventListener('click', () => {
        WK.openPicker(WK_LIBRARY, ex => {
            plan.exercises.push(ex.kind === 'cardio'
                ? { exercise_id: ex.id, equipment: ex.default_equipment, target_duration: 30 }
                : { exercise_id: ex.id, equipment: ex.default_equipment, target_sets: 3, target_weight: null });
            render();
        });
    });

    // ------------------------------------------------------------ save

    document.getElementById('plan-save').addEventListener('click', async e => {
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
            const data = await WK.postJSON(WK_URLS.save, {
                id: plan.id,
                name: document.getElementById('plan-name').value,
                notes: document.getElementById('plan-notes').value,
                schedule_type: plan.schedule_type,
                weekdays: [...plan.weekdays],
                interval: document.getElementById('sched-every').value,
                start: document.getElementById('sched-start').value,
                exercises: plan.exercises,
            });
            window.location.href = data.redirect;
        } catch (err) {
            btn.disabled = false;
        }
    });

    renderSchedule();
    render();
})();
