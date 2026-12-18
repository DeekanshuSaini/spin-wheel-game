(function (global) {
  'use strict';

  const STORAGE_KEY = 'spin_wheel_app_state_v3';
  const RTDB_OVERRIDE_KEY = 'spin_wheel_rtdb_url_override';
  const CHANNEL_NAME = 'spin_wheel_sync_channel_v3';
  const POLL_INTERVAL_MS = 3000;
  const DEFAULT_TIMEOUT_MS = 4000;

  // Wheel order: 50, 0, 5, 10, 5, 100, 20, 5, 0, 200, 0, 5
  // Per-number probabilities:
  //   5   -> 4 * 13.5% = 54%
  //   0   -> 3 * 10%   = 30%
  //   10  -> 10%
  //   20  -> 5%
  //   50  -> 1%
  //   100 -> 0%
  //   200 -> 0%
  // Total = 100%
  const DEFAULT_SEGMENTS = [
    { label: '50', probability: 1, locked: false },
    { label: '0', probability: 10, locked: false },
    { label: '5', probability: 13.5, locked: false },
    { label: '10', probability: 10, locked: false },
    { label: '5', probability: 13.5, locked: false },
    { label: '100', probability: 0, locked: false },
    { label: '20', probability: 5, locked: false },
    { label: '5', probability: 13.5, locked: false },
    { label: '0', probability: 10, locked: false },
    { label: '200', probability: 0, locked: false },
    { label: '0', probability: 10, locked: false },
    { label: '5', probability: 13.5, locked: false }
  ];

  const DEFAULT_STATE = {
    segments: DEFAULT_SEGMENTS,
    nextSpinOverride: null,
    nextSpinOverrideId: null,
    settings: {
      title: 'Lucky Spin Wheel',
      subtitle: 'Enter your name and spin the wheel to reveal your number!',
      spinDurationSec: 5,
      removeWinnerAfterSpin: false,
      soundEnabled: true,
      allowDuplicates: true,
      autoBalanceProbabilities: true
    },
    history: [],
    updatedAt: 0
  };

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function round1(num) {
    return Math.round(num * 10) / 10;
  }

  function generateId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function normalizeDatabaseUrl(raw) {
    if (typeof raw !== 'string') return '';
    let url = raw.trim();
    if (!url) return '';
    // Strip trailing slashes and accidentally pasted .json endpoints
    url = url.replace(/\/+$/, '');
    url = url.replace(/\/spinwheel\.json$/i, '');
    url = url.replace(/\.json$/i, '');
    url = url.replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(url)) return '';
    return url;
  }

  function captureDatabaseUrlFromQuery() {
    try {
      const params = new URLSearchParams(global.location.search);
      const dbParam = params.get('db');
      if (dbParam) {
        const clean = normalizeDatabaseUrl(dbParam);
        if (clean) {
          localStorage.setItem(RTDB_OVERRIDE_KEY, clean);
        }
      }
    } catch (e) {}
  }

  function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
    if (typeof AbortController === 'undefined') {
      return fetch(url, options);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetch(url, { ...options, signal: controller.signal }).finally(() =>
      clearTimeout(timer)
    );
  }

  function normalizeSegments(segments) {
    if (!Array.isArray(segments) || segments.length === 0) return [];
    const list = segments.map((s) => ({
      label: String(s.label !== undefined && s.label !== null ? s.label : '').trim(),
      probability: Math.max(0, Number(s.probability) || 0),
      locked: Boolean(s.locked)
    }));

    const total = list.reduce((sum, s) => sum + s.probability, 0);
    if (total <= 0) {
      const equal = round1(100 / list.length);
      list.forEach((s) => {
        s.probability = equal;
      });
    } else {
      list.forEach((s) => {
        s.probability = round1((s.probability / total) * 100);
      });
    }

    fixRoundingDrift(list, -1);
    return list;
  }

  function fixRoundingDrift(list, protectIndex) {
    if (list.length === 0) return;
    const sum = list.reduce((acc, s) => acc + s.probability, 0);
    const diff = round1(100 - sum);
    if (diff === 0) return;

    let bestIdx = -1;
    let bestVal = -1;
    for (let i = 0; i < list.length; i++) {
      if (i === protectIndex || list[i].locked) continue;
      if (list[i].probability + diff >= 0 && list[i].probability >= bestVal) {
        bestVal = list[i].probability;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) {
      for (let i = 0; i < list.length; i++) {
        if (i === protectIndex) continue;
        if (list[i].probability + diff >= 0) {
          bestIdx = i;
          break;
        }
      }
    }

    if (bestIdx === -1) {
      bestIdx = protectIndex >= 0 ? protectIndex : 0;
    }

    list[bestIdx].probability = round1(Math.max(0, list[bestIdx].probability + diff));
  }

  function rebalanceOnEdit(segments, changedIndex, rawNewProb) {
    const list = segments.map((s) => ({
      label: String(s.label !== undefined && s.label !== null ? s.label : '').trim(),
      probability: Math.max(0, Number(s.probability) || 0),
      locked: Boolean(s.locked)
    }));

    if (changedIndex < 0 || changedIndex >= list.length) return list;
    if (list.length === 1) {
      list[0].probability = 100;
      return list;
    }

    let lockedSum = 0;
    const adjustableIndices = [];
    for (let i = 0; i < list.length; i++) {
      if (i === changedIndex) continue;
      if (list[i].locked) {
        lockedSum += list[i].probability;
      } else {
        adjustableIndices.push(i);
      }
    }

    const maxAllowed = Math.max(0, round1(100 - lockedSum));
    const clampedNew = Math.min(maxAllowed, Math.max(0, round1(Number(rawNewProb) || 0)));
    list[changedIndex].probability = clampedNew;

    if (adjustableIndices.length === 0) {
      return list;
    }

    const remaining = Math.max(0, round1(100 - lockedSum - clampedNew));
    const othersSum = adjustableIndices.reduce((acc, idx) => acc + list[idx].probability, 0);

    if (othersSum <= 0) {
      const share = round1(remaining / adjustableIndices.length);
      adjustableIndices.forEach((idx) => {
        list[idx].probability = share;
      });
    } else {
      adjustableIndices.forEach((idx) => {
        list[idx].probability = round1((list[idx].probability / othersSum) * remaining);
      });
    }

    fixRoundingDrift(list, changedIndex);
    return list;
  }

  function rebalanceOnAdd(segments, labelsToAdd, allowDuplicates) {
    const list = segments.map((s) => ({
      label: String(s.label !== undefined && s.label !== null ? s.label : '').trim(),
      probability: Math.max(0, Number(s.probability) || 0),
      locked: Boolean(s.locked)
    }));

    const existingLabels = new Set(list.map((s) => s.label));
    const newItems = [];
    for (const raw of labelsToAdd) {
      const label = String(raw).trim();
      if (!label) continue;
      if (!allowDuplicates && existingLabels.has(label)) continue;
      existingLabels.add(label);
      newItems.push(label);
    }

    if (newItems.length === 0) return { segments: list, addedCount: 0 };

    if (list.length === 0) {
      const share = round1(100 / newItems.length);
      const created = newItems.map((label) => ({
        label,
        probability: share,
        locked: false
      }));
      fixRoundingDrift(created, -1);
      return { segments: created, addedCount: newItems.length };
    }

    const totalNewCount = list.length + newItems.length;
    let lockedSum = 0;
    const unlockedExisting = [];
    list.forEach((s, idx) => {
      if (s.locked) lockedSum += s.probability;
      else unlockedExisting.push(idx);
    });

    const availableTotal = Math.max(0, 100 - lockedSum);
    const eachNewShare = round1(Math.min(availableTotal / newItems.length, 100 / totalNewCount));
    const totalNewShare = eachNewShare * newItems.length;
    const remainingForExisting = Math.max(0, availableTotal - totalNewShare);

    if (unlockedExisting.length > 0) {
      const unlockedSum = unlockedExisting.reduce((acc, idx) => acc + list[idx].probability, 0);
      if (unlockedSum <= 0) {
        const share = round1(remainingForExisting / unlockedExisting.length);
        unlockedExisting.forEach((idx) => {
          list[idx].probability = share;
        });
      } else {
        unlockedExisting.forEach((idx) => {
          list[idx].probability = round1(
            (list[idx].probability / unlockedSum) * remainingForExisting
          );
        });
      }
    }

    newItems.forEach((label) => {
      list.push({
        label,
        probability: eachNewShare,
        locked: false
      });
    });

    fixRoundingDrift(list, -1);
    return { segments: list, addedCount: newItems.length };
  }

  function sanitizeHistory(rawHistory) {
    let entries = [];
    if (Array.isArray(rawHistory)) {
      entries = rawHistory;
    } else if (rawHistory && typeof rawHistory === 'object') {
      // Support Firebase RTDB push-ID map objects
      entries = Object.values(rawHistory);
    }

    return entries
      .filter((item) => item && typeof item === 'object' && item.number !== undefined)
      .map((item) => ({
        id: String(item.id || generateId()),
        playerName: String(item.playerName || 'Player').trim(),
        number: String(item.number),
        timestamp: Number(item.timestamp) || 0
      }))
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 200);
  }

  function sanitizeState(raw) {
    const base = clone(DEFAULT_STATE);
    if (!raw || typeof raw !== 'object') return base;

    if (Array.isArray(raw.segments)) {
      base.segments = raw.segments
        .map((seg) => {
          if (seg && typeof seg === 'object') {
            const label = String(
              seg.label !== undefined && seg.label !== null ? seg.label : ''
            ).trim();
            if (!label) return null;
            return {
              label,
              probability: Math.max(0, round1(Number(seg.probability) || 0)),
              locked: Boolean(seg.locked)
            };
          }
          return null;
        })
        .filter(Boolean);
    } else if (Array.isArray(raw.numbers)) {
      const labels = raw.numbers.map((n) => String(n).trim()).filter(Boolean);
      const equal = labels.length > 0 ? round1(100 / labels.length) : 0;
      base.segments = normalizeSegments(
        labels.map((label) => ({ label, probability: equal, locked: false }))
      );
    }

    if (raw.nextSpinOverride !== undefined && raw.nextSpinOverride !== null) {
      const cleanOverride = String(raw.nextSpinOverride).trim();
      base.nextSpinOverride = cleanOverride.length > 0 ? cleanOverride : null;
    } else {
      base.nextSpinOverride = null;
    }

    if (
      base.nextSpinOverride &&
      raw.nextSpinOverrideId !== undefined &&
      raw.nextSpinOverrideId !== null &&
      String(raw.nextSpinOverrideId).trim() !== ''
    ) {
      base.nextSpinOverrideId = String(raw.nextSpinOverrideId).trim();
    } else {
      base.nextSpinOverrideId = null;
    }

    if (raw.settings && typeof raw.settings === 'object') {
      base.settings = {
        ...base.settings,
        ...raw.settings,
        spinDurationSec: Math.min(10, Math.max(2, Number(raw.settings.spinDurationSec) || 5)),
        removeWinnerAfterSpin: Boolean(raw.settings.removeWinnerAfterSpin),
        soundEnabled: raw.settings.soundEnabled !== false,
        allowDuplicates: raw.settings.allowDuplicates !== false,
        autoBalanceProbabilities: raw.settings.autoBalanceProbabilities !== false
      };
    }

    base.history = sanitizeHistory(raw.history);
    base.updatedAt = Number(raw.updatedAt) || 0;
    return base;
  }

  function getConfigDatabaseUrl() {
    const cfg = global.FIREBASE_CONFIG;
    if (cfg && typeof cfg.databaseURL === 'string') {
      return normalizeDatabaseUrl(cfg.databaseURL);
    }
    return '';
  }

  function getOverrideDatabaseUrl() {
    try {
      return normalizeDatabaseUrl(localStorage.getItem(RTDB_OVERRIDE_KEY) || '');
    } catch (e) {
      return '';
    }
  }

  function getDatabaseUrl() {
    return getOverrideDatabaseUrl() || getConfigDatabaseUrl();
  }

  function isServerSyncEnabled() {
    return Boolean(global.SERVER_SYNC_ENABLED);
  }

  function getActiveBackend() {
    if (getDatabaseUrl()) return 'firebase';
    if (isServerSyncEnabled()) return 'server';
    return 'local';
  }

  // Pick up `?db=...` before initializing store
  captureDatabaseUrlFromQuery();

  class SpinWheelStore {
    constructor() {
      this.listeners = new Set();
      this.syncListeners = new Set();
      this.channel =
        typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;
      this.eventSource = null;
      this.pollTimer = null;
      this.reconnectTimer = null;
      this.streamRefreshTimer = null;
      this.reconnectAttempts = 0;
      this.syncMode = 'local';
      this.state = this._readLocal();
      this._bindLocalEvents();
      this._initRemoteSync();
    }

    _readLocal() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) {
          const initial = clone(DEFAULT_STATE);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
          return initial;
        }
        return sanitizeState(JSON.parse(raw));
      } catch (err) {
        return clone(DEFAULT_STATE);
      }
    }

    _writeLocal(nextState, broadcast = true) {
      const sanitized = sanitizeState(nextState);
      this.state = sanitized;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
      } catch (err) {
        console.warn('Could not persist to localStorage:', err);
      }
      if (broadcast && this.channel) {
        this.channel.postMessage({ type: 'STATE_UPDATED', payload: sanitized });
      }
      this._emit();
      return sanitized;
    }

    _bindLocalEvents() {
      if (this.channel) {
        this.channel.onmessage = (event) => {
          if (event.data && event.data.type === 'STATE_UPDATED') {
            this.state = sanitizeState(event.data.payload);
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
            } catch (e) {}
            this._emit();
          }
        };
      }

      global.addEventListener('storage', (event) => {
        if (event.key === STORAGE_KEY && event.newValue) {
          try {
            this.state = sanitizeState(JSON.parse(event.newValue));
            this._emit();
          } catch (e) {}
        } else if (event.key === RTDB_OVERRIDE_KEY) {
          this.reconnectRemote();
        }
      });

      // Re-sync immediately when a mobile tab/app comes back into focus or reconnects
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && getActiveBackend() !== 'local') {
          this.refreshFromRemote(3000);
        }
      });

      global.addEventListener('online', () => {
        if (getActiveBackend() !== 'local') {
          this.reconnectRemote();
        }
      });
    }

    _emit() {
      const snapshot = this.getState();
      this.listeners.forEach((cb) => {
        try {
          cb(snapshot);
        } catch (err) {
          console.error(err);
        }
      });
    }

    _setSyncMode(mode) {
      if (this.syncMode !== mode) {
        this.syncMode = mode;
      }
      this._emitSyncStatus();
    }

    _emitSyncStatus() {
      const status = this.getSyncStatus();
      this.syncListeners.forEach((cb) => {
        try {
          cb(status);
        } catch (err) {
          console.error(err);
        }
      });
    }

    getSyncStatus() {
      return {
        mode: this.syncMode,
        backend: getActiveBackend(),
        databaseURL: getDatabaseUrl(),
        isOverrideUrl: Boolean(getOverrideDatabaseUrl()),
        shareableGameUrl: this.getShareableGameUrl()
      };
    }

    getShareableGameUrl() {
      try {
        const url = new URL('index.html', global.location.href);
        const override = getOverrideDatabaseUrl();
        const config = getConfigDatabaseUrl();
        if (override && override !== config) {
          url.searchParams.set('db', override);
        } else {
          url.searchParams.delete('db');
        }
        return url.toString();
      } catch (e) {
        return 'index.html';
      }
    }

    onSyncStatus(cb) {
      this.syncListeners.add(cb);
      cb(this.getSyncStatus());
      return () => this.syncListeners.delete(cb);
    }

    subscribe(cb) {
      this.listeners.add(cb);
      cb(this.getState());
      return () => this.listeners.delete(cb);
    }

    getState() {
      return clone(this.state);
    }

    async refreshFromRemote(timeoutMs = 2500) {
      const backend = getActiveBackend();
      if (backend === 'local') {
        return this.getState();
      }

      try {
        const endpoint =
          backend === 'firebase' ? `${getDatabaseUrl()}/spinwheel.json` : '/api/state';
        const res = await fetchWithTimeout(
          endpoint,
          { cache: 'no-store' },
          timeoutMs
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const remote = await res.json();
        if (remote && typeof remote === 'object') {
          this._writeLocal(remote, true);
        }
        this._setSyncMode(backend);
        return this.getState();
      } catch (err) {
        console.warn('Refresh from remote failed:', err);
        this._setSyncMode(backend === 'firebase' ? 'firebase-error' : 'server-error');
        return this.getState();
      }
    }

    async _patchRemote(patchObj) {
      const backend = getActiveBackend();
      if (backend === 'local') {
        return { ok: true, mode: 'local' };
      }

      try {
        const endpoint =
          backend === 'firebase' ? `${getDatabaseUrl()}/spinwheel.json` : '/api/state';
        const res = await fetchWithTimeout(endpoint, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patchObj)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        this._setSyncMode(backend);
        return { ok: true, mode: backend };
      } catch (err) {
        console.warn('Remote patch failed:', err);
        const errMode = backend === 'firebase' ? 'firebase-error' : 'server-error';
        this._setSyncMode(errMode);
        return { ok: false, mode: errMode, error: err.message || 'Network error' };
      }
    }

    async _putRemote(fullState) {
      const backend = getActiveBackend();
      if (backend === 'local') {
        return { ok: true, mode: 'local' };
      }

      try {
        const endpoint =
          backend === 'firebase' ? `${getDatabaseUrl()}/spinwheel.json` : '/api/reset';
        const res = await fetchWithTimeout(endpoint, {
          method: backend === 'firebase' ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(fullState)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        this._setSyncMode(backend);
        return { ok: true, mode: backend };
      } catch (err) {
        console.warn('Remote full write failed:', err);
        const errMode = backend === 'firebase' ? 'firebase-error' : 'server-error';
        this._setSyncMode(errMode);
        return { ok: false, mode: errMode, error: err.message || 'Network error' };
      }
    }

    async updateState(updater) {
      const current = this.getState();
      const draft = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
      draft.updatedAt = Date.now();
      const saved = this._writeLocal(draft, true);
      await this._putRemote(saved);
      return saved;
    }

    async setSegments(segments) {
      const current = this.getState();
      const updatedAt = Date.now();
      current.segments = segments;
      current.updatedAt = updatedAt;
      const saved = this._writeLocal(current, true);
      const result = await this._patchRemote({
        segments: saved.segments,
        updatedAt
      });
      return { ...result, state: saved };
    }

    async setNextSpinOverride(label) {
      const clean =
        label !== undefined && label !== null && String(label).trim() !== ''
          ? String(label).trim()
          : null;
      const overrideId = clean ? generateId() : null;
      const updatedAt = Date.now();

      const current = this.getState();
      current.nextSpinOverride = clean;
      current.nextSpinOverrideId = overrideId;
      current.updatedAt = updatedAt;
      const saved = this._writeLocal(current, true);

      const result = await this._patchRemote({
        nextSpinOverride: clean,
        nextSpinOverrideId: overrideId,
        updatedAt
      });
      return { ...result, state: saved };
    }

    async consumeNextSpinOverride(expectedOverrideId) {
      const backend = getActiveBackend();

      if (backend === 'firebase') {
        try {
          // Only clear if the admin hasn't already armed a newer override
          if (expectedOverrideId) {
            const checkRes = await fetchWithTimeout(
              `${getDatabaseUrl()}/spinwheel/nextSpinOverrideId.json`,
              { cache: 'no-store' },
              2500
            );
            if (checkRes.ok) {
              const currentRemoteId = await checkRes.json();
              if (currentRemoteId && currentRemoteId !== expectedOverrideId) {
                await this.refreshFromRemote(2500);
                return { ok: true, mode: 'firebase', replaced: true };
              }
            }
          }
        } catch (e) {}
      } else if (backend === 'server') {
        try {
          const checkRes = await fetchWithTimeout('/api/state', { cache: 'no-store' }, 2500);
          if (checkRes.ok) {
            const remote = await checkRes.json();
            if (
              expectedOverrideId &&
              remote &&
              remote.nextSpinOverrideId &&
              remote.nextSpinOverrideId !== expectedOverrideId
            ) {
              this._writeLocal(remote, true);
              return { ok: true, mode: 'server', replaced: true };
            }
          }
        } catch (e) {}
      }

      const current = this.getState();
      if (
        expectedOverrideId &&
        current.nextSpinOverrideId &&
        current.nextSpinOverrideId !== expectedOverrideId
      ) {
        return { ok: true, mode: backend, replaced: true };
      }

      const updatedAt = Date.now();
      current.nextSpinOverride = null;
      current.nextSpinOverrideId = null;
      current.updatedAt = updatedAt;
      this._writeLocal(current, true);

      return this._patchRemote({
        nextSpinOverride: null,
        nextSpinOverrideId: null,
        updatedAt
      });
    }

    async updateSettings(partialSettings) {
      const current = this.getState();
      const updatedAt = Date.now();
      current.settings = { ...current.settings, ...partialSettings };
      current.updatedAt = updatedAt;
      const saved = this._writeLocal(current, true);

      const backend = getActiveBackend();
      if (backend === 'firebase') {
        try {
          const dbUrl = getDatabaseUrl();
          const res1 = await fetchWithTimeout(`${dbUrl}/spinwheel/settings.json`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(partialSettings)
          });
          if (!res1.ok) throw new Error(`HTTP ${res1.status}`);
          await fetchWithTimeout(`${dbUrl}/spinwheel.json`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ updatedAt })
          });
          this._setSyncMode('firebase');
          return { ok: true, mode: 'firebase', state: saved };
        } catch (err) {
          console.warn('Settings patch failed:', err);
          this._setSyncMode('firebase-error');
          return { ok: false, mode: 'firebase-error', error: err.message, state: saved };
        }
      }

      const result = await this._patchRemote({
        settings: saved.settings,
        updatedAt
      });
      return { ...result, state: saved };
    }

    async recordSpin({ playerName, number }) {
      const entry = {
        id: generateId(),
        playerName: String(playerName || 'Player').trim(),
        number: String(number),
        timestamp: Date.now()
      };

      const current = this.getState();
      const updatedAt = Date.now();
      current.history = [entry, ...(current.history || [])].slice(0, 200);

      let nextSegments = null;
      if (current.settings.removeWinnerAfterSpin) {
        const idx = current.segments.findIndex((seg) => String(seg.label) === String(number));
        if (idx !== -1) {
          current.segments.splice(idx, 1);
          if (current.settings.autoBalanceProbabilities !== false && current.segments.length > 0) {
            current.segments = normalizeSegments(current.segments);
          }
          nextSegments = current.segments;
        }
      }

      current.updatedAt = updatedAt;
      const saved = this._writeLocal(current, true);

      const backend = getActiveBackend();
      if (backend === 'firebase') {
        try {
          const dbUrl = getDatabaseUrl();
          // Atomic push so concurrent spins or admin overrides are never overwritten
          const histRes = await fetchWithTimeout(`${dbUrl}/spinwheel/history.json`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(entry)
          });
          if (!histRes.ok) throw new Error(`HTTP ${histRes.status}`);

          const patch = { updatedAt };
          if (nextSegments !== null) {
            patch.segments = nextSegments;
          }
          await fetchWithTimeout(`${dbUrl}/spinwheel.json`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch)
          });
          this._setSyncMode('firebase');
          return saved;
        } catch (err) {
          console.warn('Firebase recordSpin failed:', err);
          this._setSyncMode('firebase-error');
          return saved;
        }
      }

      if (backend === 'server') {
        try {
          const res = await fetchWithTimeout('/api/spin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ entry, removeWinner: Boolean(current.settings.removeWinnerAfterSpin) })
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const remote = await res.json();
          if (remote && typeof remote === 'object') {
            this._writeLocal(remote, true);
          }
          this._setSyncMode('server');
          return this.getState();
        } catch (err) {
          console.warn('Server recordSpin failed:', err);
          this._setSyncMode('server-error');
          return saved;
        }
      }

      return saved;
    }

    async clearHistory() {
      const current = this.getState();
      const updatedAt = Date.now();
      current.history = [];
      current.updatedAt = updatedAt;
      const saved = this._writeLocal(current, true);

      const backend = getActiveBackend();
      if (backend === 'firebase') {
        try {
          const dbUrl = getDatabaseUrl();
          await fetchWithTimeout(`${dbUrl}/spinwheel/history.json`, { method: 'DELETE' });
          await this._patchRemote({ updatedAt });
        } catch (err) {
          this._setSyncMode('firebase-error');
        }
        return saved;
      }

      await this._patchRemote({ history: [], updatedAt });
      return saved;
    }

    async resetDefaults() {
      const fresh = clone(DEFAULT_STATE);
      fresh.updatedAt = Date.now();
      const saved = this._writeLocal(fresh, true);
      await this._putRemote(saved);
      return saved;
    }

    setDatabaseUrlOverride(url) {
      const raw = String(url || '').trim();
      const clean = normalizeDatabaseUrl(raw);
      try {
        if (clean) {
          localStorage.setItem(RTDB_OVERRIDE_KEY, clean);
        } else {
          localStorage.removeItem(RTDB_OVERRIDE_KEY);
        }
      } catch (e) {}
      this.reconnectRemote();
      return { valid: !raw || Boolean(clean), url: clean };
    }

    _stopRemoteTimers() {
      if (this.eventSource) {
        this.eventSource.close();
        this.eventSource = null;
      }
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      if (this.streamRefreshTimer) {
        clearTimeout(this.streamRefreshTimer);
        this.streamRefreshTimer = null;
      }
    }

    _scheduleStreamRefresh() {
      if (this.streamRefreshTimer) return;
      this.streamRefreshTimer = setTimeout(() => {
        this.streamRefreshTimer = null;
        this.refreshFromRemote(3000);
      }, 120);
    }

    _startFallbackPolling() {
      if (this.pollTimer) return;
      this.pollTimer = setInterval(() => {
        if (document.visibilityState === 'visible') {
          this.refreshFromRemote(2500);
        }
      }, POLL_INTERVAL_MS);
    }

    _stopFallbackPolling() {
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
    }

    _scheduleReconnect() {
      if (this.reconnectTimer) return;
      const delay = Math.min(15000, 1500 * Math.pow(1.5, this.reconnectAttempts));
      this.reconnectAttempts = Math.min(this.reconnectAttempts + 1, 6);
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this._initRemoteSync();
      }, delay);
    }

    reconnectRemote() {
      this._stopRemoteTimers();
      this.reconnectAttempts = 0;
      this._initRemoteSync();
    }

    async _initRemoteSync() {
      this._stopRemoteTimers();
      const backend = getActiveBackend();

      if (backend === 'local') {
        this._setSyncMode('local');
        return;
      }

      if (backend === 'firebase') {
        await this._initFirebaseSync();
      } else if (backend === 'server') {
        await this._initServerSync();
      }
    }

    async _initFirebaseSync() {
      const dbUrl = getDatabaseUrl();
      if (!dbUrl) {
        this._setSyncMode('local');
        return;
      }

      const endpoint = `${dbUrl}/spinwheel.json`;
      try {
        const res = await fetchWithTimeout(endpoint, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const remote = await res.json();

        // Remote is ALWAYS the source of truth when it exists, so a new device
        // opening the link never overwrites the admin's armed next-spin override!
        if (remote && typeof remote === 'object') {
          this._writeLocal(remote, true);
        } else {
          const initial = this.getState();
          initial.updatedAt = Date.now();
          this._writeLocal(initial, true);
          await this._putRemote(initial);
        }

        if (typeof EventSource !== 'undefined') {
          const es = new EventSource(endpoint);
          this.eventSource = es;

          const handleStream = (event) => {
            this.reconnectAttempts = 0;
            this._stopFallbackPolling();
            this._setSyncMode('firebase');
            try {
              const parsed = JSON.parse(event.data);
              if (
                parsed &&
                parsed.path === '/' &&
                parsed.data &&
                typeof parsed.data === 'object'
              ) {
                if (event.type === 'put') {
                  this._writeLocal(parsed.data, true);
                } else {
                  this._scheduleStreamRefresh();
                }
              } else if (parsed && parsed.path && parsed.path !== '/') {
                this._scheduleStreamRefresh();
              }
            } catch (e) {}
          };

          es.addEventListener('put', handleStream);
          es.addEventListener('patch', handleStream);
          es.onopen = () => {
            this.reconnectAttempts = 0;
            this._stopFallbackPolling();
            this._setSyncMode('firebase');
          };
          es.onerror = () => {
            this._setSyncMode('firebase-error');
            this._startFallbackPolling();
          };
        } else {
          this._startFallbackPolling();
        }

        this._setSyncMode('firebase');
      } catch (err) {
        console.warn('Could not connect to Firebase RTDB:', err);
        this._setSyncMode('firebase-error');
        this._startFallbackPolling();
        this._scheduleReconnect();
      }
    }

    async _initServerSync() {
      try {
        const res = await fetchWithTimeout('/api/state', { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const remote = await res.json();
        if (remote && typeof remote === 'object') {
          this._writeLocal(remote, true);
        }

        if (typeof EventSource !== 'undefined') {
          const es = new EventSource('/api/events');
          this.eventSource = es;

          es.onmessage = (event) => {
            this.reconnectAttempts = 0;
            this._stopFallbackPolling();
            this._setSyncMode('server');
            try {
              const parsed = JSON.parse(event.data);
              if (parsed && parsed.type === 'state' && parsed.data) {
                this._writeLocal(parsed.data, true);
              }
            } catch (e) {}
          };

          es.onopen = () => {
            this.reconnectAttempts = 0;
            this._stopFallbackPolling();
            this._setSyncMode('server');
          };

          es.onerror = () => {
            this._setSyncMode('server-error');
            this._startFallbackPolling();
          };
        } else {
          this._startFallbackPolling();
        }

        this._setSyncMode('server');
      } catch (err) {
        console.warn('Could not connect to server sync:', err);
        this._setSyncMode('server-error');
        this._startFallbackPolling();
        this._scheduleReconnect();
      }
    }
  }

  global.SpinWheelProbabilities = {
    DEFAULT_SEGMENTS,
    normalizeSegments,
    rebalanceOnEdit,
    rebalanceOnAdd,
    round1
  };
  global.SpinWheelStore = new SpinWheelStore();
})(window);