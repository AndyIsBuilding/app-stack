// Progress charts. Palette: dark-mode categorical slots 1-3, validated against
// the app's surface (#18222e) with the dataviz validator. Text stays in text
// inks; series color only marks identity.
(function () {
    const SERIES = ['#338ced', '#e76624', '#00a888'];
    const SURFACE = '#18222e';
    const TEXT = '#b7c2d0';
    const MUTED = '#8b98a8';
    const GRID = 'rgba(183, 194, 208, 0.10)';

    Chart.defaults.color = MUTED;
    Chart.defaults.font.family = 'ui-sans-serif, system-ui, -apple-system, sans-serif';
    Chart.defaults.borderColor = GRID;

    const charts = {};
    const fmt = WK.fmt;
    const esc = WK.escape;

    function shortDate(iso) {
        const [y, m, d] = iso.split('-').map(Number);
        return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }

    const tooltip = {
        backgroundColor: '#243140',
        borderColor: '#314056',
        borderWidth: 1,
        titleColor: '#e7edf4',
        bodyColor: TEXT,
        padding: 10,
        displayColors: true,
        boxPadding: 4,
    };

    function axes({ yTitle, xTicks = {} } = {}) {
        return {
            x: { grid: { display: false }, ticks: { color: MUTED, maxRotation: 0, autoSkipPadding: 12, ...xTicks } },
            y: {
                beginAtZero: true,
                grid: { color: GRID },
                border: { display: false },
                ticks: { color: MUTED, callback: v => fmt(v) },
                title: yTitle ? { display: true, text: yTitle, color: MUTED } : undefined,
            },
        };
    }

    function barDataset(label, data, color = SERIES[0]) {
        return {
            label, data,
            backgroundColor: color,
            hoverBackgroundColor: color,
            borderRadius: 4,
            borderSkipped: 'start',
            maxBarThickness: 28,
        };
    }

    function draw(id, config) {
        if (charts[id]) charts[id].destroy();
        charts[id] = new Chart(document.getElementById(id), config);
        return charts[id];
    }

    function delta(now, prev, unit) {
        if (!prev && !now) return '';
        if (!prev) return 'none last week';
        const diff = now - prev;
        const pct = Math.round((diff / prev) * 100);
        const arrow = diff > 0 ? '▲' : diff < 0 ? '▼' : '';
        return `${arrow} ${diff > 0 ? '+' : ''}${unit === '%' ? pct + '%' : fmt(diff)} vs last week`;
    }

    // ------------------------------------------------------------ summary

    async function loadSummary() {
        const data = await fetch(WK_URLS.summary, { credentials: 'same-origin' }).then(r => r.json());
        const weeks = data.weeks;
        const cur = weeks[weeks.length - 1], prev = weeks[weeks.length - 2];

        document.getElementById('tile-volume').textContent = fmt(cur.volume);
        document.getElementById('tile-volume-delta').textContent = delta(cur.volume, prev.volume, '%');
        document.getElementById('tile-workouts').textContent = cur.workouts;
        document.getElementById('tile-workouts-delta').textContent = delta(cur.workouts, prev.workouts);
        document.getElementById('tile-cardio').textContent = fmt(cur.cardio_min);
        document.getElementById('tile-cardio-delta').textContent = delta(cur.cardio_min, prev.cardio_min);

        const labels = weeks.map(w => shortDate(w.week_start));
        draw('weekly-volume', {
            type: 'bar',
            data: { labels, datasets: [barDataset('Weight moved', weeks.map(w => w.volume))] },
            options: {
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { ...tooltip, displayColors: false, callbacks: {
                        title: items => `Week of ${labels[items[0].dataIndex]}`,
                        label: item => {
                            const w = weeks[item.dataIndex];
                            return [`${fmt(w.volume)} lb`, `${w.workouts} workout${w.workouts === 1 ? '' : 's'}`];
                        },
                    } },
                },
                scales: axes({ yTitle: 'lb' }),
            },
        });
        document.getElementById('weekly-table').innerHTML =
            '<thead><tr><th>Week of</th><th class="r">Workouts</th><th class="r">lb moved</th><th class="r">Cardio min</th></tr></thead><tbody>' +
            weeks.slice().reverse().map(w => `<tr><td>${esc(shortDate(w.week_start))}</td><td class="r">${w.workouts}</td>
                <td class="r">${fmt(w.volume)}</td><td class="r">${fmt(w.cardio_min)}</td></tr>`).join('') + '</tbody>';

        const muscles = data.muscle_groups;
        document.getElementById('muscle-empty').classList.toggle('hidden', muscles.length > 0);
        document.getElementById('muscle-wrap').classList.toggle('hidden', muscles.length === 0);
        if (muscles.length) {
            document.getElementById('muscle-wrap').style.height = `${Math.max(140, muscles.length * 34 + 30)}px`;
            draw('muscle-chart', {
                type: 'bar',
                data: { labels: muscles.map(m => m.muscle_group), datasets: [{ ...barDataset('Sets', muscles.map(m => m.sets)), borderSkipped: 'start' }] },
                options: {
                    indexAxis: 'y',
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false },
                        tooltip: { ...tooltip, displayColors: false, callbacks: {
                            label: item => {
                                const m = muscles[item.dataIndex];
                                return [`${m.sets} sets`, `${fmt(m.volume)} lb`];
                            },
                        } },
                    },
                    scales: {
                        x: { beginAtZero: true, grid: { color: GRID }, border: { display: false }, ticks: { color: MUTED, precision: 0 } },
                        y: { grid: { display: false }, ticks: { color: TEXT } },
                    },
                },
            });
        }

        const hasCardio = weeks.some(w => w.cardio_min > 0);
        document.getElementById('cardio-section').classList.toggle('hidden', !hasCardio);
        if (hasCardio) {
            draw('cardio-chart', {
                type: 'bar',
                data: { labels, datasets: [barDataset('Cardio minutes', weeks.map(w => w.cardio_min))] },
                options: {
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false },
                        tooltip: { ...tooltip, displayColors: false, callbacks: {
                            title: items => `Week of ${labels[items[0].dataIndex]}`,
                            label: item => {
                                const w = weeks[item.dataIndex];
                                return [`${fmt(w.cardio_min)} min`].concat(w.distance ? [`${fmt(w.distance)} mi`] : []);
                            },
                        } },
                    },
                    scales: axes({ yTitle: 'min' }),
                },
            });
        }
    }

    // ------------------------------------------------------------ one exercise

    const exSelect = document.getElementById('ex-select');
    let metric = 'e1rm';
    let current = null;

    function lineDataset(label, points, color) {
        return {
            label, data: points,
            borderColor: color,
            backgroundColor: color,
            borderWidth: 2,
            pointRadius: 4,
            pointHoverRadius: 6,
            pointBorderColor: SURFACE,
            pointBorderWidth: 2,
            tension: 0,
            spanGaps: true,
        };
    }

    function renderExercise() {
        if (!current) return;
        const { exercise, points } = current;
        const isCardio = exercise.kind === 'cardio';
        document.getElementById('metric-seg').classList.toggle('hidden', isCardio);
        const labels = points.map(p => shortDate(p.date));

        if (isCardio) {
            // Show only what was logged: distance and pace for runs, RPM for
            // the elliptical, level when it was entered. Time is always shown.
            const has = key => points.some(p => p[key]);
            const hasMiles = has('distance_mi'), hasRpm = has('rpm'), hasLevel = has('intensity');
            const pace = p => p.pace ? WK.pace(p.pace) + '/mi' : '';
            const details = p => [`${fmt(p.duration_min)} min`]
                .concat(p.distance_mi ? [`${fmt(p.distance_mi, 2)} mi`] : [])
                .concat(p.pace ? [pace(p)] : [])
                .concat(p.intensity ? [`Level ${fmt(p.intensity)}`] : [])
                .concat(p.rpm ? [`${fmt(p.rpm)} RPM`] : []);
            document.getElementById('ex-caption').textContent = 'Minutes per session.'
                + (has('pace') ? ' Pace (min:sec per mile) is in the tooltip and table.' : '');
            draw('ex-trend', {
                type: 'line',
                data: { labels, datasets: [lineDataset('Minutes', points.map(p => p.duration_min), SERIES[0])] },
                options: {
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    plugins: { legend: { display: false }, tooltip: { ...tooltip, displayColors: false, callbacks: {
                        label: item => details(points[item.dataIndex]),
                    } } },
                    scales: axes({ yTitle: 'min' }),
                },
            });

            // Second chart: distance if any was logged, else average RPM.
            const second = hasMiles || !hasRpm
                ? { title: 'Distance per session', label: 'Miles', unit: 'mi', key: 'distance_mi', digits: 2 }
                : { title: 'Average RPM per session', label: 'RPM', unit: 'rpm', key: 'rpm', digits: 0 };
            document.getElementById('ex-volume-title').textContent = second.title;
            draw('ex-volume', {
                type: 'bar',
                data: { labels, datasets: [barDataset(second.label, points.map(p => p[second.key] || null))] },
                options: {
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false }, tooltip: { ...tooltip, displayColors: false,
                        callbacks: { label: item => `${fmt(item.raw, second.digits)} ${second.unit}` } } },
                    scales: axes({ yTitle: second.unit }),
                },
            });

            const cols = [['Min', p => fmt(p.duration_min)]]
                .concat(hasMiles ? [['Miles', p => fmt(p.distance_mi, 2)], ['Pace', pace]] : [])
                .concat(hasLevel ? [['Level', p => fmt(p.intensity)]] : [])
                .concat(hasRpm ? [['RPM', p => fmt(p.rpm)]] : []);
            document.getElementById('ex-table').innerHTML =
                '<thead><tr><th>Date</th>' + cols.map(([h]) => `<th class="r">${h}</th>`).join('') + '</tr></thead><tbody>' +
                points.slice().reverse().map(p => `<tr><td>${esc(p.date)}</td>`
                    + cols.map(([, f]) => `<td class="r">${f(p) === '0' ? '' : esc(f(p))}</td>`).join('') + '</tr>').join('')
                + '</tbody>';
            return;
        }

        // Strength: one line per equipment type, since dumbbell and machine
        // numbers aren't comparable. Max three (the validated palette size).
        const equipment = [...new Set(points.map(p => p.equipment || 'Other'))].slice(0, 3);
        const key = metric === 'e1rm' && points.some(p => p.e1rm) ? 'e1rm' : 'top_load';
        document.getElementById('ex-caption').textContent = key === 'e1rm'
            ? 'Estimated 1-rep max per workout (Epley formula, best set of 12 reps or fewer). It lets you compare a heavy set of 5 with a lighter set of 10.'
            : 'Heaviest set per workout' + (exercise.is_bodyweight ? ', including bodyweight.' : '. Dumbbell and cable weights are per arm.');
        const datasets = equipment.map((eq, i) => lineDataset(eq,
            points.map(p => ((p.equipment || 'Other') === eq ? p[key] : null)), SERIES[i]));
        draw('ex-trend', {
            type: 'line',
            data: { labels, datasets },
            options: {
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { display: equipment.length > 1, position: 'top', align: 'start',
                              labels: { color: TEXT, usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8 } },
                    tooltip: { ...tooltip, filter: item => item.raw !== null, callbacks: {
                        label: item => {
                            const p = points[item.dataIndex];
                            return `${item.dataset.label}: ${fmt(item.raw)} lb (top set ${p.top_set})`;
                        },
                    } },
                },
                scales: { ...axes({ yTitle: 'lb' }), y: { ...axes().y, beginAtZero: false, title: { display: true, text: 'lb', color: MUTED } } },
            },
        });
        document.getElementById('ex-volume-title').textContent = 'Volume per workout';
        draw('ex-volume', {
            type: 'bar',
            data: { labels, datasets: [barDataset('Volume', points.map(p => p.volume))] },
            options: {
                maintainAspectRatio: false,
                plugins: { legend: { display: false }, tooltip: { ...tooltip, displayColors: false, callbacks: {
                    label: item => {
                        const p = points[item.dataIndex];
                        return [`${fmt(p.volume)} lb`, `${p.sets} sets · ${p.reps} reps`];
                    },
                } } },
                scales: axes({ yTitle: 'lb' }),
            },
        });
        document.getElementById('ex-table').innerHTML =
            '<thead><tr><th>Date</th><th>Equipment</th><th>Top set</th><th class="r">Est. 1RM</th><th class="r">Volume</th></tr></thead><tbody>' +
            points.slice().reverse().map(p => `<tr><td>${esc(p.date)}</td><td>${esc(p.equipment || '')}</td>
                <td>${esc(p.top_set)}</td><td class="r">${p.e1rm ? fmt(p.e1rm) : ''}</td><td class="r">${fmt(p.volume)}</td></tr>`).join('') + '</tbody>';
    }

    async function loadExercise(id) {
        current = await fetch(WK_URLS.exercise + id, { credentials: 'same-origin' }).then(r => r.json());
        renderExercise();
    }

    if (exSelect) {
        exSelect.addEventListener('change', () => loadExercise(exSelect.value));
        document.querySelectorAll('[data-metric]').forEach(b => b.addEventListener('click', () => {
            metric = b.dataset.metric;
            document.querySelectorAll('[data-metric]').forEach(x => {
                x.classList.toggle('active', x === b);
                x.setAttribute('aria-checked', x === b);
            });
            renderExercise();
        }));
        loadExercise(exSelect.value);
    }
    loadSummary().catch(() => showToast('Could not load progress data', 'error'));
})();
