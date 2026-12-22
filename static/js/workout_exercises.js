// Exercise library: browse, add, edit, hide.
(function () {
    const esc = WK.escape;
    const library = WK_LIBRARY.slice();
    const $sheet = document.getElementById('ex-sheet');
    let editing = null;
    let kind = 'strength';

    function row(e) {
        const tags = [e.kind === 'cardio' ? 'Cardio' : e.default_equipment];
        if (e.tracks_rpm) tags.push('RPM');
        if (e.is_bodyweight) {
            const bw = `Bodyweight${e.bodyweight_pct < 100 ? ' ' + WK.fmt(e.bodyweight_pct) + '%' : ''}`;
            if (tags[0] === 'Bodyweight') tags[0] = bw; else tags.push(bw);
        }
        return `<button type="button" class="wk-pick" data-id="${e.id}">
            <span class="font-semibold">${esc(e.name)}</span>
            <span class="flex gap-1">${tags.map(t => `<span class="wk-tag">${esc(t)}</span>`).join('')}</span>
        </button>`;
    }

    function render() {
        const q = document.getElementById('ex-search').value.trim().toLowerCase();
        const visible = library.filter(e => !e.archived && (!q || e.name.toLowerCase().includes(q) || (e.muscle_group || '').toLowerCase().includes(q)));
        const groups = {};
        visible.forEach(e => { (groups[e.muscle_group || 'Other'] = groups[e.muscle_group || 'Other'] || []).push(e); });
        const names = Object.keys(groups).sort((a, b) => (a === 'Cardio') - (b === 'Cardio') || a.localeCompare(b));
        document.getElementById('ex-list').innerHTML = names.length
            ? names.map(g => `<div class="wk-card mb-3"><div class="wk-section-title">${esc(g)}</div>${groups[g]
                .sort((a, b) => a.name.localeCompare(b.name)).map(row).join('')}</div>`).join('')
            : '<div class="wk-card wk-empty">No matching exercises</div>';
        const archived = library.filter(e => e.archived);
        document.getElementById('ex-archived-wrap').classList.toggle('hidden', !archived.length);
        document.getElementById('ex-archived').innerHTML = archived.map(row).join('');
    }

    function setKind(k) {
        kind = k;
        document.querySelectorAll('[data-kind]').forEach(b => {
            b.classList.toggle('active', b.dataset.kind === k);
            b.setAttribute('aria-checked', b.dataset.kind === k);
        });
        document.getElementById('ex-strength-fields').classList.toggle('hidden', k === 'cardio');
        document.getElementById('ex-cardio-fields').classList.toggle('hidden', k !== 'cardio');
    }

    function syncPct() {
        document.getElementById('ex-pct-wrap').classList.toggle('hidden', !document.getElementById('ex-bodyweight').checked);
    }

    function open(e) {
        editing = e || null;
        document.getElementById('ex-sheet-title').textContent = e ? 'Edit exercise' : 'New exercise';
        document.getElementById('ex-name').value = e ? e.name : '';
        document.getElementById('ex-muscle').value = e && e.muscle_group && e.muscle_group !== 'Cardio' ? e.muscle_group : 'Chest';
        document.getElementById('ex-equipment').value = e && e.kind !== 'cardio' ? e.default_equipment : 'Dumbbell';
        document.getElementById('ex-bodyweight').checked = !!(e && e.is_bodyweight);
        document.getElementById('ex-pct').value = e ? e.bodyweight_pct : 100;
        document.getElementById('ex-rpm').checked = !!(e && e.tracks_rpm);
        document.getElementById('ex-archived-input').checked = !!(e && e.archived);
        document.getElementById('ex-archived-label').classList.toggle('hidden', !e);
        setKind(e ? e.kind : 'strength');
        syncPct();
        $sheet.classList.remove('hidden');
    }

    document.getElementById('ex-new').addEventListener('click', () => open());
    document.getElementById('ex-search').addEventListener('input', render);
    document.getElementById('ex-bodyweight').addEventListener('change', syncPct);
    document.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => setKind(b.dataset.kind)));
    document.querySelector('.wk-page').addEventListener('click', e => {
        const pick = e.target.closest('.wk-pick');
        if (pick) open(library.find(x => x.id === Number(pick.dataset.id)));
    });
    $sheet.addEventListener('click', e => {
        if (e.target === $sheet || e.target.closest('[data-close]')) $sheet.classList.add('hidden');
    });

    document.getElementById('ex-form').addEventListener('submit', async e => {
        e.preventDefault();
        try {
            const data = await WK.postJSON(WK_URLS.save, {
                id: editing ? editing.id : null,
                name: document.getElementById('ex-name').value,
                kind,
                muscle_group: document.getElementById('ex-muscle').value,
                default_equipment: document.getElementById('ex-equipment').value,
                is_bodyweight: document.getElementById('ex-bodyweight').checked,
                bodyweight_pct: document.getElementById('ex-pct').value,
                tracks_rpm: document.getElementById('ex-rpm').checked,
                archived: document.getElementById('ex-archived-input').checked,
            });
            const i = library.findIndex(x => x.id === data.exercise.id);
            if (i >= 0) library[i] = data.exercise; else library.push(data.exercise);
            $sheet.classList.add('hidden');
            render();
        } catch (err) { /* toast already shown */ }
    });

    render();
})();
