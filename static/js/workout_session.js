// Workout session logger: per-set entry with autosave.
// State lives in `state`; inputs write straight into it (no re-render, so focus
// and the mobile keyboard stay put); structural changes re-render the card.
(function () {
    const state = {
        name: WK_SESSION.name,
        date: WK_SESSION.date,
        notes: WK_SESSION.notes || '',
        completed: !!WK_SESSION.completed,
        bodyweight: WK_SESSION.bodyweight_lbs,
        exercises: WK_SESSION.exercises.map(ex => ({ ...ex, sets: ex.sets.map(s => ({ ...s })) })),
    };

    const $list = document.getElementById('wk-exercises');
    const $status = document.getElementById('wk-save-status');
    const esc = WK.escape;

    // ------------------------------------------------------------ totals

    const perArm = ex => WK_PER_ARM.includes(ex.equipment);
    // Mirrors workout_schema.counts_bodyweight: not on a machine or cable.
    const countsBw = ex => ex.is_bodyweight && !WK_NO_BODYWEIGHT.includes(ex.equipment);

    // Mirrors workout_schema.set_volume: dumbbell/cable weight is per arm and
    // counts twice; bodyweight counts once (and not on a machine or cable).
    function setVolume(ex, s) {
        let load = (Number(s.weight) || 0) * (perArm(ex) ? 2 : 1);
        if (countsBw(ex) && state.bodyweight) load += state.bodyweight * (ex.bodyweight_pct ?? 100) / 100;
        return load * (Number(s.reps) || 0);
    }

    function exerciseVolume(ex) {
        return ex.sets.reduce((sum, s) => sum + (s.done ? setVolume(ex, s) : 0), 0);
    }

    // "This workout vs last time" line for one exercise, updated in place.
    function updateVersus(ex, idx) {
        const el = $list.querySelector(`[data-ex="${idx}"] .wk-vs`);
        if (!el) return;
        const now = Math.round(exerciseVolume(ex));
        const last = ex.last && ex.last.volume ? ex.last.volume : 0;
        const pct = last ? Math.min(100, (now / last) * 100) : 0;
        let note = '';
        if (last) {
            const diff = now - last;
            note = diff >= 0 ? `<span class="wk-vs-beat">${diff ? '+' + diff.toLocaleString() + ' lb' : 'Matched'} vs last time</span>`
                             : `${(-diff).toLocaleString()} lb to beat last time`;
        }
        el.innerHTML = `
            <div class="flex justify-between gap-2 text-sm wk-num">
                <span><span class="wk-subtle">This workout</span> <b>${now.toLocaleString()} lb</b></span>
                ${last ? `<span><span class="wk-subtle">Last time</span> <b>${last.toLocaleString()} lb</b></span>` : ''}
            </div>
            ${last ? `<div class="wk-vs-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"
                         aria-label="This workout as a share of last time"><div class="wk-vs-fill ${now >= last ? 'is-beat' : ''}" style="width:${pct}%"></div></div>
                      <div class="wk-subtle text-xs mt-1">${note}</div>` : ''}`;
    }

    function updateTotals() {
        let volume = 0, sets = 0, cardio = 0;
        state.exercises.forEach((ex, idx) => {
            ex.sets.forEach(s => {
                if (!s.done) return;
                if (ex.kind === 'cardio') cardio += Number(s.duration_min) || 0;
                else { sets += 1; volume += setVolume(ex, s); }
            });
            if (ex.kind !== 'cardio') updateVersus(ex, idx);
        });
        document.getElementById('wk-total-volume').textContent = Math.round(volume).toLocaleString();
        document.getElementById('wk-total-sets').textContent = sets;
        document.getElementById('wk-total-cardio').textContent = Math.round(cardio);
        document.getElementById('wk-total-cardio-wrap').classList.toggle('hidden', !cardio);
        const needsBw = !state.bodyweight && state.exercises.some(countsBw);
        document.getElementById('wk-bw-note').classList.toggle('hidden', !needsBw);
        document.getElementById('wk-finish-label').textContent = state.completed ? 'Save and close' : 'Finish workout';
    }

    // ------------------------------------------------------------ rendering

    function numInput(field, value, attrs) {
        return `<input data-field="${field}" value="${value ?? ''}" ${attrs}>`;
    }

    // Last time's reps for this set number, shown as a placeholder hint.
    function lastReps(ex, i) {
        const reps = ex.last && ex.last.reps;
        if (!reps || !reps.length) return null;
        return reps[Math.min(i, reps.length - 1)];
    }

    function setRow(ex, s, i) {
        const cls = s.done ? 'is-done' : 'is-pending';
        const doneBtn = `<button type="button" class="wk-done-btn ${s.done ? 'is-done' : ''}" data-action="toggle-done"
                            aria-pressed="${s.done}" aria-label="Set ${i + 1} done">
                            <span class="material-symbols-outlined">check</span></button>`;
        const remove = `<button type="button" class="wk-icon-btn" data-action="remove-set" aria-label="Remove set ${i + 1}">
                            <span class="material-symbols-outlined">close</span></button>`;
        if (ex.kind === 'cardio') {
            return `<tr class="${cls}" data-set="${i}">
                <td>${numInput('duration_min', s.duration_min, 'inputmode="decimal" aria-label="Minutes" placeholder="min"')}</td>
                <td>${numInput('distance_mi', s.distance_mi, 'inputmode="decimal" aria-label="Miles" placeholder="mi"')}</td>
                <td>${numInput('intensity', s.intensity, 'inputmode="decimal" aria-label="Level" placeholder="lvl"')}</td>
                ${ex.tracks_rpm ? `<td>${numInput('rpm', s.rpm, 'inputmode="decimal" aria-label="RPM" placeholder="rpm"')}</td>` : ''}
                <td style="width:48px">${doneBtn}</td><td class="wk-set-remove">${remove}</td></tr>`;
        }
        return `<tr class="${cls}" data-set="${i}">
            <td class="wk-set-num">${i + 1}</td>
            <td>${numInput('weight', s.weight, `inputmode="decimal" aria-label="Set ${i + 1} weight" placeholder="${countsBw(ex) ? '0' : 'lb'}"`)}</td>
            <td>${numInput('reps', s.reps, `inputmode="numeric" pattern="[0-9]*" aria-label="Set ${i + 1} reps" placeholder="${lastReps(ex, i) ?? 'reps'}"`)}</td>
            <td style="width:48px">${doneBtn}</td><td class="wk-set-remove">${remove}</td></tr>`;
    }

    function exerciseCard(ex, idx) {
        const isCardio = ex.kind === 'cardio';
        const equipment = isCardio ? '' : `
            <select class="wk-chip-select" data-field="equipment" aria-label="Equipment for ${esc(ex.name)}">
                ${WK_EQUIPMENT.map(o => `<option ${o === ex.equipment ? 'selected' : ''}>${esc(o)}</option>`).join('')}
            </select>`;
        let hint = '';
        if (ex.last) {
            const eq = ex.last.equipment && ex.last.equipment !== ex.equipment && !isCardio ? ` (${esc(ex.last.equipment)})` : '';
            hint = `<div class="wk-last">Last time ${esc(ex.last.date)}: <b>${esc(ex.last.summary)}</b>${eq}</div>`;
        }
        if (!isCardio && perArm(ex)) {
            const what = ex.equipment === 'Cable' ? 'cable' : 'dumbbell';
            hint += `<div class="wk-last">Weight is per ${what}; both arms count toward volume (×2).</div>`;
        }
        if (countsBw(ex)) {
            hint += `<div class="wk-last">Weight column = added weight. ${state.bodyweight
                ? `Includes bodyweight ${WK.fmt(state.bodyweight)} lb${(ex.bodyweight_pct ?? 100) < 100 ? ` × ${WK.fmt(ex.bodyweight_pct)}%` : ''}.`
                : 'Bodyweight not logged.'}</div>`;
        }
        const head = isCardio
            ? `<tr><th>Min</th><th>Miles</th><th>Level</th>${ex.tracks_rpm ? '<th>RPM</th>' : ''}<th>Done</th><th></th></tr>`
            : `<tr><th>Set</th><th>${countsBw(ex) ? '+lb' : perArm(ex) ? 'lb each' : 'lb'}</th><th>Reps</th><th>Done</th><th></th></tr>`;
        return `<section class="wk-card wk-exercise" data-ex="${idx}">
            <div class="wk-exercise-head">
                <div class="min-w-0">
                    <div class="wk-exercise-name">${esc(ex.name)}</div>
                    <div class="flex items-center gap-2 mt-1 flex-wrap">
                        <span class="wk-tag">${esc(ex.muscle_group || '')}</span>${equipment}
                    </div>
                    ${hint}
                </div>
                <div class="flex shrink-0">
                    <button type="button" class="wk-icon-btn" data-action="move-up" aria-label="Move ${esc(ex.name)} up" ${idx === 0 ? 'disabled' : ''}><span class="material-symbols-outlined">arrow_upward</span></button>
                    <button type="button" class="wk-icon-btn" data-action="move-down" aria-label="Move ${esc(ex.name)} down" ${idx === state.exercises.length - 1 ? 'disabled' : ''}><span class="material-symbols-outlined">arrow_downward</span></button>
                    <button type="button" class="wk-icon-btn" data-action="remove-exercise" aria-label="Remove ${esc(ex.name)}"><span class="material-symbols-outlined">delete</span></button>
                </div>
            </div>
            <table class="wk-sets"><thead>${head}</thead>
                <tbody>${ex.sets.map((s, i) => setRow(ex, s, i)).join('')}</tbody></table>
            ${ex.sets.length ? '' : '<div class="wk-subtle text-center py-2">No sets yet</div>'}
            ${isCardio ? '' : '<div class="wk-vs"></div>'}
            <div class="wk-exercise-actions">
                ${isCardio
                    ? `<button type="button" class="wk-btn wk-btn-ghost wk-btn-sm" data-action="add-set"><span class="material-symbols-outlined">add</span>Add interval</button>`
                    : `<button type="button" class="wk-btn wk-btn-ghost wk-btn-sm" data-action="add-set"><span class="material-symbols-outlined">content_copy</span>${ex.sets.length ? 'Same as last set' : 'Add set'}</button>`}
            </div>
        </section>`;
    }

    function render() {
        if (!state.exercises.length) {
            $list.innerHTML = `<div class="wk-card wk-empty">Add your first exercise to start logging.</div>`;
        } else {
            $list.innerHTML = state.exercises.map(exerciseCard).join('');
        }
        updateTotals();
    }

    function rerenderCard(idx) {
        const card = $list.querySelector(`[data-ex="${idx}"]`);
        if (!card) return render();
        card.outerHTML = exerciseCard(state.exercises[idx], idx);
        updateTotals();
    }

    // ------------------------------------------------------------ saving

    let saveTimer = null, inflight = null, dirty = false;

    function payload(extra = {}) {
        return {
            name: state.name, date: state.date, notes: state.notes, completed: state.completed,
            exercises: state.exercises.map(ex => ({
                exercise_id: ex.exercise_id, equipment: ex.equipment, notes: ex.notes, sets: ex.sets,
            })),
            ...extra,
        };
    }

    function setStatus(text, isError) {
        $status.textContent = text;
        $status.classList.toggle('is-error', !!isError);
    }

    function scheduleSave() {
        dirty = true;
        setStatus('Unsaved');
        clearTimeout(saveTimer);
        saveTimer = setTimeout(save, 700);
    }

    // Autosaves are coalesced; a save with `extra` (finishing) waits for any
    // in-flight save so the final state is always the one that lands.
    async function save(extra) {
        clearTimeout(saveTimer);
        if (inflight) {
            if (!extra) { dirty = true; return; }
            await inflight.catch(() => {});
        }
        dirty = false;
        setStatus('Saving…');
        inflight = WK.postJSON(WK_URLS.save, payload(extra), { quiet: true });
        try {
            const data = await inflight;
            setStatus('Saved');
            return data;
        } catch (err) {
            dirty = true;
            setStatus('Not saved', true);
            showToast(err.message || 'Could not save', 'error');
            throw err;
        } finally {
            inflight = null;
            if (dirty && !extra) saveTimer = setTimeout(save, 700);
        }
    }

    // Don't lose the last few edits when the phone locks or the tab closes.
    window.addEventListener('pagehide', () => {
        if (!dirty) return;
        navigator.sendBeacon(WK_URLS.save, new Blob([JSON.stringify(payload())], { type: 'application/json' }));
    });

    // ------------------------------------------------------------ events

    $list.addEventListener('input', e => {
        const field = e.target.dataset.field;
        const card = e.target.closest('[data-ex]');
        if (!field || !card) return;
        const ex = state.exercises[Number(card.dataset.ex)];
        const row = e.target.closest('[data-set]');
        if (row) {
            ex.sets[Number(row.dataset.set)][field] = WK.numOrNull(e.target.value);
        } else if (field === 'equipment') {
            ex.equipment = e.target.value;
            rerenderCard(Number(card.dataset.ex));
        }
        updateTotals();
        scheduleSave();
    });

    $list.addEventListener('click', e => {
        const btn = e.target.closest('[data-action]');
        const card = e.target.closest('[data-ex]');
        if (!btn || !card) return;
        const idx = Number(card.dataset.ex);
        const ex = state.exercises[idx];
        const row = btn.closest('[data-set]');
        const setIdx = row ? Number(row.dataset.set) : null;

        switch (btn.dataset.action) {
            case 'toggle-done': {
                const set = ex.sets[setIdx];
                if (!set.done && ex.kind !== 'cardio' && !set.reps) {
                    showToast('Enter your reps for this set first', 'info', 2000);
                    row.querySelector('[data-field="reps"]').focus();
                    return;
                }
                set.done = !set.done;
                rerenderCard(idx);
                break;
            }
            case 'add-set': {
                // Copy the previous set: most sets repeat the same weight and reps.
                const last = ex.sets[ex.sets.length - 1];
                const copy = last ? { ...last } : { weight: null, reps: null, duration_min: null, distance_mi: null, intensity: null, rpm: null };
                copy.done = true;  // you add a set after doing it
                ex.sets.push(copy);
                rerenderCard(idx);
                break;
            }
            case 'remove-set':
                ex.sets.splice(setIdx, 1);
                rerenderCard(idx);
                break;
            case 'move-up':
            case 'move-down': {
                const to = btn.dataset.action === 'move-up' ? idx - 1 : idx + 1;
                if (to < 0 || to >= state.exercises.length) return;
                [state.exercises[idx], state.exercises[to]] = [state.exercises[to], state.exercises[idx]];
                render();
                break;
            }
            case 'remove-exercise':
                if (ex.sets.some(s => s.done) && !confirm(`Remove ${ex.name} and its sets?`)) return;
                state.exercises.splice(idx, 1);
                render();
                break;
            default:
                return;
        }
        scheduleSave();
    });

    document.getElementById('wk-add-exercise').addEventListener('click', () => {
        WK.openPicker(WK_LIBRARY, ex => {
            const isCardio = ex.kind === 'cardio';
            const first = { weight: null, reps: null, duration_min: null, distance_mi: null, intensity: null, rpm: null, done: true };
            state.exercises.push({
                exercise_id: ex.id, name: ex.name, kind: ex.kind, muscle_group: ex.muscle_group,
                is_bodyweight: ex.is_bodyweight, bodyweight_pct: ex.bodyweight_pct, tracks_rpm: ex.tracks_rpm,
                equipment: ex.default_equipment, notes: '', last: null,
                sets: isCardio ? [first] : [],
            });
            render();
            scheduleSave();
            const cards = $list.querySelectorAll('[data-ex]');
            cards[cards.length - 1].scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
    });

    document.getElementById('wk-name').addEventListener('input', e => { state.name = e.target.value; scheduleSave(); });
    document.getElementById('wk-notes').addEventListener('input', e => { state.notes = e.target.value; scheduleSave(); });
    document.getElementById('wk-date').addEventListener('change', e => {
        if (!e.target.value) return;
        state.date = e.target.value;
        scheduleSave();
    });

    // ------------------------------------------------------------ finishing

    const $finishSheet = document.getElementById('wk-finish-sheet');

    async function finish() {
        state.completed = true;
        try {
            await save({ finish: true });
            window.location.href = WK_URLS.done;
        } catch (err) {
            state.completed = !!WK_SESSION.completed;
        }
    }

    document.getElementById('wk-finish').addEventListener('click', () => {
        const pending = state.exercises.reduce((n, ex) => n + ex.sets.filter(s => !s.done).length, 0);
        if (!pending) return finish();
        document.getElementById('wk-pending-count').textContent = `${pending} set${pending === 1 ? '' : 's'}`;
        $finishSheet.classList.remove('hidden');
    });

    $finishSheet.addEventListener('click', e => {
        const choice = e.target.closest('[data-finish]')?.dataset.finish;
        if (e.target !== $finishSheet && !choice) return;
        $finishSheet.classList.add('hidden');
        if (choice === 'mark') {
            // Count unchecked sets that have reps (or cardio entries); drop empty ones.
            state.exercises.forEach(ex => {
                ex.sets = ex.sets.filter(s => s.done || ex.kind === 'cardio' || s.reps);
                ex.sets.forEach(s => { s.done = true; });
            });
        }
        else if (choice === 'drop') state.exercises.forEach(ex => { ex.sets = ex.sets.filter(s => s.done); });
        else return;
        render();
        finish();
    });

    render();
    setStatus(state.completed ? 'Finished' : '');
})();
