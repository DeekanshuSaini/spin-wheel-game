(function (global) {
  'use strict';

  const STORAGE_KEY = 'spin_wheel_app_state_v3';
  const RTDB_OVERRIDE_KEY = 'spin_wheel_rtdb_url_override';
  const CHANNEL_NAME = 'spin_wheel_sync_channel_v3';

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
    updatedAt: Date.now()
  };

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function round1(num) {
    return Math.round(num * 10) / 10;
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

    if (Array.isArray(raw.history)) {
      base.history = raw.history.slice(0, 200);
    }

    base.updatedAt = Number(raw.updatedAt) || Date.now();
    return base;
  }

  function getDatabaseUrl() {
    const override = localStorage.getItem(RTDB_OVERRIDE_KEY);
    if (override && override.trim()) {
      return override.trim().replace(/\/+$/, '');
    }
    const cfg = global.FIREBASE_CONFIG;
    if (cfg && typeof cfg.databaseURL === 'string' && cfg.databaseURL.trim()) {
      return cfg.databaseURL.trim().replace(/\/+$/, '');
    }
    return '';
  }

  class SpinWheelStore {
    constructor() {
      this.listeners = new Set();
      this.syncListeners = new Set();
      this.channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;
      this.eventSource = null;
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
      sanitized.updatedAt = Date.now();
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
        databaseURL: getDatabaseUrl()
      };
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

    async updateState(updater) {
      const current = this.getState();
      const draft = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
      const saved = this._writeLocal(draft, true);
      await this._pushRemote(saved);
      return saved;
    }

    async setSegments(segments) {
      return this.updateState((s) => {
        s.segments = segments;
        return s;
      });
    }

    async setNextSpinOverride(label) {
      const clean =
        label !== undefined && label !== null && String(label).trim() !== ''
          ? String(label).trim()
          : null;
      return this.updateState((s) => {
        s.nextSpinOverride = clean;
        return s;
      });
    }

    async updateSettings(partialSettings) {
      return this.updateState((s) => {
        s.settings = { ...s.settings, ...partialSettings };
        return s;
      });
    }

    async recordSpin({ playerName, number }) {
      const entry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        playerName: String(playerName || 'Player').trim(),
        number: String(number),
        timestamp: Date.now()
      };

      return this.updateState((s) => {
        s.history = [entry, ...(s.history || [])].slice(0, 200);
        if (s.settings.removeWinnerAfterSpin) {
          const idx = s.segments.findIndex((seg) => String(seg.label) === String(number));
          if (idx !== -1) {
            s.segments.splice(idx, 1);
            if (s.settings.autoBalanceProbabilities !== false && s.segments.length > 0) {
              s.segments = normalizeSegments(s.segments);
            }
          }
        }
        return s;
      });
    }

    async clearHistory() {
      return this.updateState((s) => {
        s.history = [];
        return s;
      });
    }

    async resetDefaults() {
      const fresh = clone(DEFAULT_STATE);
      fresh.updatedAt = Date.now();
      return this.updateState(() => fresh);
    }

    setDatabaseUrlOverride(url) {
      const clean = String(url || '').trim().replace(/\/+$/, '');
      if (clean) {
        localStorage.setItem(RTDB_OVERRIDE_KEY, clean);
      } else {
        localStorage.removeItem(RTDB_OVERRIDE_KEY);
      }
      this.reconnectRemote();
    }

    reconnectRemote() {
      if (this.eventSource) {
        this.eventSource.close();
        this.eventSource = null;
      }
      this._initRemoteSync();
    }

    async _pushRemote(state) {
      const dbUrl = getDatabaseUrl();
      if (!dbUrl) return;
      try {
        const res = await fetch(`${dbUrl}/spinwheel.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(state)
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        this.syncMode = 'firebase';
        this._emitSyncStatus();
      } catch (err) {
        console.warn('Firebase RTDB write failed, using local sync:', err);
        this.syncMode = 'firebase-error';
        this._emitSyncStatus();
      }
    }

    async _initRemoteSync() {
      const dbUrl = getDatabaseUrl();
      if (!dbUrl) {
        this.syncMode = 'local';
        this._emitSyncStatus();
        return;
      }

      const endpoint = `${dbUrl}/spinwheel.json`;
      try {
        const res = await fetch(endpoint);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const remote = await res.json();
        if (remote && typeof remote === 'object') {
          const sanitized = sanitizeState(remote);
          if ((sanitized.updatedAt || 0) >= (this.state.updatedAt || 0)) {
            this._writeLocal(sanitized, true);
          } else {
            await this._pushRemote(this.state);
          }
        } else {
          await this._pushRemote(this.state);
        }

        if (typeof EventSource !== 'undefined') {
          this.eventSource = new EventSource(endpoint);
          const handleStream = (event) => {
            try {
              const parsed = JSON.parse(event.data);
              if (parsed && parsed.path === '/' && parsed.data) {
                const incoming = sanitizeState(parsed.data);
                if (incoming.updatedAt !== this.state.updatedAt) {
                  this._writeLocal(incoming, true);
                }
              } else if (parsed && parsed.path && parsed.path !== '/') {
                fetch(endpoint)
                  .then((r) => r.json())
                  .then((full) => {
                    if (full) this._writeLocal(sanitizeState(full), true);
                  })
                  .catch(() => {});
              }
            } catch (e) {}
          };

          this.eventSource.addEventListener('put', handleStream);
          this.eventSource.addEventListener('patch', handleStream);
          this.eventSource.onerror = () => {
            this.syncMode = 'firebase-error';
            this._emitSyncStatus();
          };
        }

        this.syncMode = 'firebase';
        this._emitSyncStatus();
      } catch (err) {
        console.warn('Could not connect to Firebase RTDB:', err);
        this.syncMode = 'firebase-error';
        this._emitSyncStatus();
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
