(function () {
  'use strict';

  const SEGMENT_COLORS = [
    '#FF4D6D',
    '#4F46E5',
    '#0EA5E9',
    '#10B981',
    '#F59E0B',
    '#EC4899',
    '#8B5CF6',
    '#14B8A6',
    '#F97316',
    '#06B6D4',
    '#6366F1',
    '#E11D48'
  ];

  const store = window.SpinWheelStore;
  const probUtils = window.SpinWheelProbabilities;

  const gridPickerEl = document.getElementById('number-grid-picker');
  const segmentProbListEl = document.getElementById('segment-prob-list');
  const activeCountEl = document.getElementById('active-count');
  const probTotalPillEl = document.getElementById('prob-total-pill');

  const nextSpinGridEl = document.getElementById('next-spin-grid');
  const clearOverrideBtn = document.getElementById('clear-override-btn');
  const overrideStatusBannerEl = document.getElementById('override-status-banner');
  const overrideStatusTextEl = document.getElementById('override-status-text');

  const customInput = document.getElementById('custom-numbers-input');
  const addCustomBtn = document.getElementById('add-custom-btn');

  const rangeFromInput = document.getElementById('range-from');
  const rangeToInput = document.getElementById('range-to');
  const addRangeBtn = document.getElementById('add-range-btn');

  const normalizeBtn = document.getElementById('normalize-btn');
  const equalizeBtn = document.getElementById('equalize-btn');
  const shuffleBtn = document.getElementById('shuffle-btn');
  const sortBtn = document.getElementById('sort-btn');
  const resetDefaultsBtn = document.getElementById('reset-defaults-btn');
  const clearAllBtn = document.getElementById('clear-all-btn');

  const simulateOddsBtn = document.getElementById('simulate-odds-btn');
  const simResultsEl = document.getElementById('sim-results');

  const historyTableBody = document.getElementById('history-table-body');
  const exportCsvBtn = document.getElementById('export-csv-btn');
  const clearHistoryBtn = document.getElementById('clear-history-btn');

  const settingTitle = document.getElementById('setting-title');
  const settingSubtitle = document.getElementById('setting-subtitle');
  const settingDuration = document.getElementById('setting-duration');
  const settingRemoveWinner = document.getElementById('setting-remove-winner');
  const settingAllowDuplicates = document.getElementById('setting-allow-duplicates');
  const settingSound = document.getElementById('setting-sound');
  const settingAutoBalance = document.getElementById('setting-auto-balance');

  const rtdbUrlInput = document.getElementById('rtdb-url-input');
  const saveRtdbBtn = document.getElementById('save-rtdb-btn');
  const copyGameLinkBtn = document.getElementById('copy-game-link-btn');
  const syncHelpTextEl = document.getElementById('sync-help-text');

  const syncDotEl = document.getElementById('sync-dot');
  const syncLabelEl = document.getElementById('sync-label');
  const toastEl = document.getElementById('admin-toast');

  const previewCanvas = document.getElementById('admin-preview-canvas');
  const previewWheel = new window.SpinWheel(previewCanvas, { interactive: false });

  let toastTimer = null;
  let currentState = store.getState();

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildNumberGrid() {
    const buttons = [];
    for (let i = 0; i <= 50; i++) {
      buttons.push(`<button type="button" class="grid-num-btn" data-num="${i}">${i}</button>`);
    }
    gridPickerEl.innerHTML = buttons.join('');
  }

  function renderSegmentRows(segments) {
    if (!segments || segments.length === 0) {
      segmentProbListEl.innerHTML =
        '<div class="empty-note">No numbers selected yet. Add numbers below to configure probabilities!</div>';
      return;
    }

    // Preserve active focus/cursor if user is typing inside a row input
    const activeEl = document.activeElement;
    const focusedAttr = activeEl ? activeEl.getAttribute('data-field') : null;
    const focusedIdx = activeEl ? activeEl.getAttribute('data-index') : null;

    segmentProbListEl.innerHTML = segments
      .map((seg, idx) => {
        const color = SEGMENT_COLORS[idx % SEGMENT_COLORS.length];
        const lockedClass = seg.locked ? 'locked' : '';
        const lockIcon = seg.locked ? '🔒' : '🔓';
        const lockTitle = seg.locked ? 'Unlock probability' : 'Lock probability';

        return `
          <div class="segment-prob-row" data-row-index="${idx}">
            <span class="segment-color-dot" style="background:${color}"></span>
            <input
              type="text"
              class="segment-label-input"
              value="${escapeHtml(seg.label)}"
              data-field="label"
              data-index="${idx}"
              aria-label="Number value"
            />
            <input
              type="range"
              class="segment-slider"
              min="0"
              max="100"
              step="0.5"
              value="${seg.probability}"
              data-field="slider"
              data-index="${idx}"
              aria-label="Probability slider for ${escapeHtml(seg.label)}"
            />
            <div class="segment-prob-input-wrap">
              <input
                type="number"
                class="segment-prob-input"
                min="0"
                max="100"
                step="0.1"
                value="${seg.probability}"
                data-field="prob"
                data-index="${idx}"
                aria-label="Probability percentage for ${escapeHtml(seg.label)}"
              />
              <span>%</span>
            </div>
            <button
              type="button"
              class="icon-btn ${lockedClass}"
              data-action="toggle-lock"
              data-index="${idx}"
              title="${lockTitle}"
              aria-label="${lockTitle}"
            >${lockIcon}</button>
            <button
              type="button"
              class="icon-btn remove"
              data-action="remove"
              data-index="${idx}"
              title="Remove ${escapeHtml(seg.label)}"
              aria-label="Remove ${escapeHtml(seg.label)}"
            >×</button>
          </div>`;
      })
      .join('');

    if (focusedAttr && focusedIdx !== null) {
      const target = segmentProbListEl.querySelector(
        `[data-field="${focusedAttr}"][data-index="${focusedIdx}"]`
      );
      if (target) {
        target.focus();
      }
    }
  }

  function renderOverridePanel(segments, nextSpinOverride) {
    if (!nextSpinGridEl) return;

    if (nextSpinOverride) {
      overrideStatusBannerEl.classList.add('armed');
      overrideStatusTextEl.textContent = `⚡ ARMED: Next spin is locked to #${nextSpinOverride} (1 time only, then returns to normal %)`;
    } else {
      overrideStatusBannerEl.classList.remove('armed');
      overrideStatusTextEl.textContent = 'Mode: Normal Probability (%)';
    }

    const seen = new Set();
    const uniqueLabels = [];
    segments.forEach((seg) => {
      const lbl = String(seg.label);
      if (!seen.has(lbl)) {
        seen.add(lbl);
        uniqueLabels.push(lbl);
      }
    });

    if (uniqueLabels.length === 0) {
      nextSpinGridEl.innerHTML = '<div class="empty-note">Add numbers to the wheel first.</div>';
      return;
    }

    nextSpinGridEl.innerHTML = uniqueLabels
      .map((lbl) => {
        const isActive = nextSpinOverride !== null && String(nextSpinOverride) === lbl;
        return `<button type="button" class="override-num-btn ${isActive ? 'active' : ''}" data-override-label="${escapeHtml(lbl)}">#${escapeHtml(lbl)}</button>`;
      })
      .join('');
  }

  function renderState(state) {
    currentState = state;
    const { segments, nextSpinOverride, settings, history } = state;

    previewWheel.setItems(segments);
    activeCountEl.textContent = String(segments.length);
    renderOverridePanel(segments, nextSpinOverride);

    const totalProb = probUtils.round1(
      segments.reduce((acc, s) => acc + (Number(s.probability) || 0), 0)
    );
    probTotalPillEl.textContent = `Total: ${totalProb}%`;
    probTotalPillEl.classList.toggle('warn', segments.length > 0 && Math.abs(totalProb - 100) > 0.2);

    // Highlight selected numbers in 0..50 grid
    const activeSet = new Set(segments.map((s) => String(s.label)));
    gridPickerEl.querySelectorAll('.grid-num-btn').forEach((btn) => {
      const val = btn.getAttribute('data-num');
      btn.classList.toggle('selected', activeSet.has(val));
    });

    renderSegmentRows(segments);

    if (document.activeElement !== settingTitle) {
      settingTitle.value = settings.title || '';
    }
    if (document.activeElement !== settingSubtitle) {
      settingSubtitle.value = settings.subtitle || '';
    }
    settingDuration.value = String(settings.spinDurationSec || 5);
    settingRemoveWinner.checked = Boolean(settings.removeWinnerAfterSpin);
    settingAllowDuplicates.checked = Boolean(settings.allowDuplicates);
    settingSound.checked = settings.soundEnabled !== false;
    settingAutoBalance.checked = settings.autoBalanceProbabilities !== false;

    if (!history || history.length === 0) {
      historyTableBody.innerHTML =
        '<tr><td colspan="3" class="empty-note">No spins recorded yet.</td></tr>';
    } else {
      historyTableBody.innerHTML = history
        .map((entry) => {
          const timeStr = new Date(entry.timestamp).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          });
          return `
            <tr>
              <td><strong>${escapeHtml(entry.playerName)}</strong></td>
              <td><span class="number-chip">#${escapeHtml(entry.number)}</span></td>
              <td style="color: var(--text-secondary)">${escapeHtml(timeStr)}</td>
            </tr>`;
        })
        .join('');
    }
  }

  function renderSyncStatus(status) {
    if (document.activeElement !== rtdbUrlInput && status.databaseURL) {
      rtdbUrlInput.value = status.databaseURL;
    }
    if (status.mode === 'firebase') {
      syncDotEl.classList.remove('warn');
      syncLabelEl.textContent = 'Cloud Sync Live';
      if (syncHelpTextEl) {
        syncHelpTextEl.textContent =
          'Connected to Firebase Realtime Database. Next-spin picks sync across all devices worldwide.';
      }
    } else if (status.mode === 'server') {
      syncDotEl.classList.remove('warn');
      syncLabelEl.textContent = 'Server Sync Live';
      if (syncHelpTextEl) {
        syncHelpTextEl.textContent =
          'Connected to the built-in Node server sync. Devices using this server URL sync in real time.';
      }
    } else if (status.mode === 'firebase-error' || status.mode === 'server-error') {
      syncDotEl.classList.add('warn');
      syncLabelEl.textContent = 'Sync Offline (Local Only)';
      if (syncHelpTextEl) {
        syncHelpTextEl.textContent =
          'Could not reach remote sync. Check your Firebase Database URL and ensure Realtime Database rules allow read/write.';
      }
    } else {
      syncDotEl.classList.add('warn');
      syncLabelEl.textContent = 'Same-Device Only';
      if (syncHelpTextEl) {
        syncHelpTextEl.textContent =
          'Currently syncing only between tabs in this browser. Paste a Firebase Realtime Database URL below (or set it in public/js/firebase-config.js) for cross-device sync.';
      }
    }
  }

  async function applyProbabilityChange(index, nextVal) {
    const segments = currentState.segments.map((s) => ({ ...s }));
    if (index < 0 || index >= segments.length) return;

    const autoBalance = currentState.settings.autoBalanceProbabilities !== false;
    let updated;
    if (autoBalance) {
      updated = probUtils.rebalanceOnEdit(segments, index, nextVal);
    } else {
      segments[index].probability = Math.min(100, Math.max(0, probUtils.round1(Number(nextVal) || 0)));
      updated = segments;
    }

    await store.setSegments(updated);
  }

  // Row interactions: label edit, slider/number probability edit, lock, remove
  segmentProbListEl.addEventListener('input', async (e) => {
    const field = e.target.getAttribute('data-field');
    const idx = Number(e.target.getAttribute('data-index'));
    if (Number.isNaN(idx)) return;

    if (field === 'slider') {
      await applyProbabilityChange(idx, e.target.value);
    }
  });

  segmentProbListEl.addEventListener('change', async (e) => {
    const field = e.target.getAttribute('data-field');
    const idx = Number(e.target.getAttribute('data-index'));
    if (Number.isNaN(idx)) return;

    if (field === 'prob') {
      await applyProbabilityChange(idx, e.target.value);
      showToast('Probabilities recalculated');
    } else if (field === 'label') {
      const nextLabel = e.target.value.trim();
      if (!nextLabel) {
        renderSegmentRows(currentState.segments);
        return;
      }
      const segments = currentState.segments.map((s) => ({ ...s }));
      const allowDupes = Boolean(currentState.settings.allowDuplicates);
      if (!allowDupes && segments.some((s, i) => i !== idx && s.label === nextLabel)) {
        showToast('Duplicate number (enable duplicates in Settings)');
        renderSegmentRows(currentState.segments);
        return;
      }
      segments[idx].label = nextLabel;
      await store.setSegments(segments);
      showToast(`Updated number to #${nextLabel}`);
    }
  });

  segmentProbListEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-action');
    const idx = Number(btn.getAttribute('data-index'));
    const segments = currentState.segments.map((s) => ({ ...s }));
    if (idx < 0 || idx >= segments.length) return;

    if (action === 'toggle-lock') {
      segments[idx].locked = !segments[idx].locked;
      await store.setSegments(segments);
      showToast(segments[idx].locked ? `Locked #${segments[idx].label}` : `Unlocked #${segments[idx].label}`);
    } else if (action === 'remove') {
      const [removed] = segments.splice(idx, 1);
      const next =
        currentState.settings.autoBalanceProbabilities !== false && segments.length > 0
          ? probUtils.normalizeSegments(segments)
          : segments;
      await store.setSegments(next);
      showToast(`Removed #${removed.label}`);
    }
  });

  async function addNumbers(itemsToAdd) {
    const allowDupes = Boolean(currentState.settings.allowDuplicates);
    const { segments, addedCount } = probUtils.rebalanceOnAdd(
      currentState.segments,
      itemsToAdd,
      allowDupes
    );

    if (addedCount > 0) {
      await store.setSegments(segments);
      showToast(`Added ${addedCount} number${addedCount > 1 ? 's' : ''} & recalculated odds`);
    } else {
      showToast('Already on wheel (enable duplicates to add again)');
    }
  }

  gridPickerEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('.grid-num-btn');
    if (!btn) return;
    const val = btn.getAttribute('data-num');
    const allowDupes = Boolean(currentState.settings.allowDuplicates);
    const existingIdx = currentState.segments.findIndex((s) => s.label === val);

    if (!allowDupes && existingIdx !== -1) {
      const remaining = currentState.segments.filter((_, i) => i !== existingIdx);
      const next =
        currentState.settings.autoBalanceProbabilities !== false && remaining.length > 0
          ? probUtils.normalizeSegments(remaining)
          : remaining;
      await store.setSegments(next);
      showToast(`Removed #${val}`);
    } else {
      await addNumbers([val]);
    }
  });

  function handleCustomAdd() {
    const raw = customInput.value.trim();
    if (!raw) return;
    const parsed = raw
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parsed.length === 0) return;
    addNumbers(parsed);
    customInput.value = '';
  }

  addCustomBtn.addEventListener('click', handleCustomAdd);
  customInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleCustomAdd();
    }
  });

  addRangeBtn.addEventListener('click', () => {
    const from = parseInt(rangeFromInput.value, 10);
    const to = parseInt(rangeToInput.value, 10);
    if (Number.isNaN(from) || Number.isNaN(to)) return;

    const start = Math.min(from, to);
    const end = Math.max(from, to);
    if (end - start > 100) {
      showToast('Please add 100 or fewer numbers at once');
      return;
    }

    const list = [];
    for (let i = start; i <= end; i++) {
      list.push(String(i));
    }
    addNumbers(list);
  });

  normalizeBtn.addEventListener('click', async () => {
    const next = probUtils.normalizeSegments(currentState.segments);
    await store.setSegments(next);
    showToast('Normalized total probability to 100%');
  });

  equalizeBtn.addEventListener('click', async () => {
    const n = currentState.segments.length;
    if (n === 0) return;
    const equal = currentState.segments.map((s) => ({
      ...s,
      probability: 100 / n,
      locked: false
    }));
    await store.setSegments(probUtils.normalizeSegments(equal));
    showToast('Set equal probabilities for all numbers');
  });

  shuffleBtn.addEventListener('click', async () => {
    const arr = currentState.segments.map((s) => ({ ...s }));
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    await store.setSegments(arr);
    showToast('Wheel order shuffled');
  });

  sortBtn.addEventListener('click', async () => {
    const arr = currentState.segments
      .map((s) => ({ ...s }))
      .sort((a, b) => {
        const na = Number(a.label);
        const nb = Number(b.label);
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
        return String(a.label).localeCompare(String(b.label));
      });
    await store.setSegments(arr);
    showToast('Wheel sorted by number');
  });

  resetDefaultsBtn.addEventListener('click', async () => {
    const preset = probUtils.DEFAULT_SEGMENTS.map((s) => ({ ...s }));
    await store.setSegments(preset);
    showToast('Loaded preset numbers & odds (5 > 0 > 10)');
  });

  clearAllBtn.addEventListener('click', async () => {
    await store.setSegments([]);
    simResultsEl.innerHTML = '';
    showToast('Cleared all numbers from wheel');
  });

  simulateOddsBtn.addEventListener('click', () => {
    const segs = currentState.segments;
    if (!segs || segs.length === 0) return;

    const counts = new Array(segs.length).fill(0);
    const weights = segs.map((s) => Math.max(0, Number(s.probability) || 0));
    const total = weights.reduce((a, b) => a + b, 0);

    for (let trial = 0; trial < 1000; trial++) {
      if (total <= 0) {
        counts[Math.floor(Math.random() * segs.length)]++;
      } else {
        let r = Math.random() * total;
        let picked = segs.length - 1;
        for (let i = 0; i < weights.length; i++) {
          r -= weights[i];
          if (r <= 0) {
            picked = i;
            break;
          }
        }
        counts[picked]++;
      }
    }

    const grouped = new Map();
    segs.forEach((s, idx) => {
      const key = String(s.label);
      grouped.set(key, (grouped.get(key) || 0) + counts[idx]);
    });

    const combined = Array.from(grouped.entries())
      .map(([label, hits]) => ({ label, hits }))
      .sort((a, b) => b.hits - a.hits);

    const maxHits = Math.max(1, ...combined.map((c) => c.hits));
    simResultsEl.innerHTML = combined
      .map(
        (row) => `
        <div class="sim-bar-row">
          <strong>#${escapeHtml(row.label)}</strong>
          <div class="sim-bar-track">
            <div class="sim-bar-fill" style="width:${Math.round((row.hits / maxHits) * 100)}%"></div>
          </div>
          <span style="text-align:right;color:var(--text-secondary)">${row.hits} (${(row.hits / 10).toFixed(1)}%)</span>
        </div>`
      )
      .join('');
  });

  if (nextSpinGridEl) {
    nextSpinGridEl.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-override-label]');
      if (!btn) return;
      const lbl = btn.getAttribute('data-override-label');
      const isSame = currentState.nextSpinOverride === lbl;
      const result = await store.setNextSpinOverride(isSame ? null : lbl);
      if (!result || !result.ok) {
        showToast('⚠ Failed to sync to cloud — check DB URL & rules');
      } else if (result.mode === 'firebase' || result.mode === 'server') {
        showToast(
          isSame
            ? 'Cleared next-spin override (all devices)'
            : `Next spin locked to #${lbl} (all devices)`
        );
      } else {
        showToast(
          isSame
            ? 'Cleared override (this device only)'
            : `Locked to #${lbl} (this device only — connect Cloud Sync)`
        );
      }
    });
  }

  if (clearOverrideBtn) {
    clearOverrideBtn.addEventListener('click', async () => {
      const result = await store.setNextSpinOverride(null);
      if (!result || !result.ok) {
        showToast('⚠ Failed to clear override in cloud');
      } else if (result.mode === 'firebase' || result.mode === 'server') {
        showToast('Returned to Normal Probability % (all devices)');
      } else {
        showToast('Returned to Normal Probability % (this device only)');
      }
    });
  }

  // Settings listeners
  let titleDebounce = null;
  settingTitle.addEventListener('input', () => {
    clearTimeout(titleDebounce);
    titleDebounce = setTimeout(() => {
      store.updateSettings({ title: settingTitle.value.trim() || 'Lucky Spin Wheel' });
      showToast('Title updated');
    }, 300);
  });

  let subtitleDebounce = null;
  settingSubtitle.addEventListener('input', () => {
    clearTimeout(subtitleDebounce);
    subtitleDebounce = setTimeout(() => {
      store.updateSettings({ subtitle: settingSubtitle.value.trim() });
      showToast('Subtitle updated');
    }, 300);
  });

  settingDuration.addEventListener('change', () => {
    store.updateSettings({ spinDurationSec: Number(settingDuration.value) });
    showToast('Spin duration updated');
  });

  settingRemoveWinner.addEventListener('change', () => {
    store.updateSettings({ removeWinnerAfterSpin: settingRemoveWinner.checked });
    showToast('Raffle mode updated');
  });

  settingAllowDuplicates.addEventListener('change', () => {
    store.updateSettings({ allowDuplicates: settingAllowDuplicates.checked });
    showToast('Duplicate setting updated');
  });

  settingSound.addEventListener('change', () => {
    store.updateSettings({ soundEnabled: settingSound.checked });
    showToast('Sound setting updated');
  });

  settingAutoBalance.addEventListener('change', () => {
    store.updateSettings({ autoBalanceProbabilities: settingAutoBalance.checked });
    showToast(
      settingAutoBalance.checked
        ? 'Auto-rebalance enabled (keeps total at 100%)'
        : 'Manual probability mode enabled'
    );
  });

  saveRtdbBtn.addEventListener('click', () => {
    const res = store.setDatabaseUrlOverride(rtdbUrlInput.value);
    if (!res.valid) {
      showToast('Enter a valid https:// Firebase Realtime Database URL');
      return;
    }
    showToast(res.url ? 'Connecting to Firebase RTDB…' : 'Disconnected Cloud Sync');
  });

  if (copyGameLinkBtn) {
    copyGameLinkBtn.addEventListener('click', async () => {
      const shareUrl = store.getShareableGameUrl();
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(shareUrl);
          showToast('Copied synced Game link!');
        } else {
          window.prompt('Copy this Game link for other devices:', shareUrl);
        }
      } catch (e) {
        window.prompt('Copy this Game link for other devices:', shareUrl);
      }
    });
  }

  clearHistoryBtn.addEventListener('click', async () => {
    await store.clearHistory();
    showToast('Spin history cleared');
  });

  exportCsvBtn.addEventListener('click', () => {
    const history = currentState.history || [];
    if (history.length === 0) {
      showToast('No history to export');
      return;
    }
    const rows = [['Player Name', 'Winning Number', 'Timestamp']];
    history.forEach((h) => {
      const name = `"${String(h.playerName).replace(/"/g, '""')}"`;
      const num = `"${String(h.number).replace(/"/g, '""')}"`;
      const ts = `"${new Date(h.timestamp).toISOString()}"`;
      rows.push([name, num, ts].join(','));
    });

    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spin-wheel-history-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  window.addEventListener('resize', () => previewWheel.resize());

  buildNumberGrid();
  store.subscribe(renderState);
  store.onSyncStatus(renderSyncStatus);
})();
