// Shared helpers for the workout planner pages (session logger, plan editor,
// exercise library, progress). Exposed as window.WK.
(function () {
    const WK = {};

    WK.escape = function (value) {
        return String(value ?? '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    };

    WK.fmt = function (n, digits = 1) {
        if (n === null || n === undefined || n === '' || isNaN(n)) return '';
        const v = Number(n);
        return Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: digits });
    };

    // 9.5 minutes per mile -> '9:30'. Mirrors workout_schema.format_pace.
    WK.pace = function (minutes) {
        if (!minutes) return '';
        const total = Math.round(minutes * 60);
        return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
    };

    // POST JSON and surface server toasts. Resolves with the parsed body;
    // rejects (after showing a toast) when the server reports failure.
    WK.postJSON = async function (url, body, { quiet = false } = {}) {
        let res, data = {};
        try {
            res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                credentials: 'same-origin',
                body: JSON.stringify(body),
            });
            data = await res.json().catch(() => ({}));
        } catch (err) {
            if (!quiet) showToast('Network error. Your changes are kept on this page.', 'error');
            throw err;
        }
        if (!res.ok || data.success === false) {
            const msg = (data.toast && data.toast.message) || 'Something went wrong';
            if (!quiet) showToast(msg, 'error');
            throw new Error(msg);
        }
        if (data.toast && !quiet) showToast(data.toast.message, data.toast.category);
        return data;
    };

    WK.numOrNull = function (value) {
        if (value === '' || value === null || value === undefined) return null;
        const n = Number(value);
        return isNaN(n) || n < 0 ? null : n;
    };

    // ---- Exercise picker (bottom sheet in templates/workouts/_picker.html)
    let pickerCallback = null;
    let pickerLibrary = [];

    function renderPicker(query) {
        const list = document.getElementById('wk-picker-list');
        const q = (query || '').trim().toLowerCase();
        const matches = pickerLibrary.filter(e => !e.archived && (!q ||
            e.name.toLowerCase().includes(q) || (e.muscle_group || '').toLowerCase().includes(q)));
        if (!matches.length) {
            list.innerHTML = '<div class="wk-empty">No matching exercises</div>';
            return;
        }
        const groups = {};
        matches.forEach(e => { (groups[e.muscle_group || 'Other'] = groups[e.muscle_group || 'Other'] || []).push(e); });
        list.innerHTML = Object.keys(groups).sort((a, b) => (a === 'Cardio') - (b === 'Cardio') || a.localeCompare(b))
            .map(g => `<div class="wk-sheet-group">${WK.escape(g)}</div>` + groups[g].map(e => `
                <button type="button" class="wk-pick" data-id="${e.id}">
                    <span class="font-semibold">${WK.escape(e.name)}</span>
                    <span class="wk-tag">${WK.escape(e.kind === 'cardio' ? 'Cardio' : e.default_equipment || '')}</span>
                </button>`).join('')).join('');
    }

    WK.openPicker = function (library, onPick) {
        pickerLibrary = library;
        pickerCallback = onPick;
        const sheet = document.getElementById('wk-picker');
        const search = document.getElementById('wk-picker-search');
        search.value = '';
        renderPicker('');
        sheet.classList.remove('hidden');
        // Focusing on mobile pops the keyboard over the list; only do it on wider screens.
        if (window.matchMedia('(min-width: 768px)').matches) search.focus();
    };

    WK.closePicker = function () {
        document.getElementById('wk-picker').classList.add('hidden');
        pickerCallback = null;
    };

    document.addEventListener('DOMContentLoaded', () => {
        const sheet = document.getElementById('wk-picker');
        if (!sheet) return;
        document.getElementById('wk-picker-search').addEventListener('input', e => renderPicker(e.target.value));
        sheet.addEventListener('click', e => {
            if (e.target === sheet || e.target.closest('[data-close]')) return WK.closePicker();
            const pick = e.target.closest('.wk-pick');
            if (pick && pickerCallback) {
                const ex = pickerLibrary.find(x => x.id === Number(pick.dataset.id));
                const cb = pickerCallback;
                WK.closePicker();
                cb(ex);
            }
        });
        document.addEventListener('keydown', e => { if (e.key === 'Escape') WK.closePicker(); });
    });

    window.WK = WK;
})();
