(function () {
  'use strict';

  const store = window.SpinWheelStore;
  const audio = window.SpinAudio;

  const wheelCanvas = document.getElementById('wheel-canvas');
  const confettiCanvas = document.getElementById('confetti-canvas');
  const wheelGlowRing = document.getElementById('wheel-glow-ring');

  const brandTitleEl = document.getElementById('brand-title');
  const gameTitleEl = document.getElementById('game-title');
  const gameSubtitleEl = document.getElementById('game-subtitle');

  const spinForm = document.getElementById('spin-form');
  const playerInput = document.getElementById('player-name-input');
  const playerError = document.getElementById('player-name-error');
  const spinButton = document.getElementById('spin-button');
  const soundToggleBtn = document.getElementById('sound-toggle-btn');

  const wheelCountEl = document.getElementById('wheel-count');
  const activeNumbersListEl = document.getElementById('active-numbers-list');
  const recentWinnersListEl = document.getElementById('recent-winners-list');

  const syncDotEl = document.getElementById('sync-dot');
  const syncLabelEl = document.getElementById('sync-label');

  const winnerModal = document.getElementById('winner-modal');
  const winnerPlayerNameEl = document.getElementById('winner-player-name');
  const winnerNumberValueEl = document.getElementById('winner-number-value');
  const spinAgainBtn = document.getElementById('spin-again-btn');
  const nextPlayerBtn = document.getElementById('next-player-btn');
  const closeWinnerBtn = document.getElementById('close-winner-btn');

  let currentState = store.getState();
  let isPreparingSpin = false;

  const confetti = new window.ConfettiBurst(confettiCanvas);
  const wheel = new window.SpinWheel(wheelCanvas, {
    items: currentState.segments,
    interactive: true,
    onPegTick: (intensity) => audio.playPegTick(intensity)
  });

  function formatTime(ts) {
    try {
      return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderState(state) {
    currentState = state;
    const { segments, settings, history } = state;

    if (brandTitleEl) brandTitleEl.textContent = settings.title || 'Lucky Spin Wheel';
    if (gameTitleEl) gameTitleEl.textContent = settings.title || 'Lucky Spin Wheel';
    if (gameSubtitleEl) {
      gameSubtitleEl.textContent =
        settings.subtitle || 'Enter your name and spin the wheel to reveal your number!';
    }

    audio.setEnabled(settings.soundEnabled !== false);
    soundToggleBtn.textContent = audio.enabled ? '🔊 Sound On' : '🔇 Sound Off';
    soundToggleBtn.setAttribute('aria-pressed', String(audio.enabled));

    if (!wheel.isSpinning) {
      wheel.setItems(segments);
    }

    wheelCountEl.textContent = String(segments.length);
    if (segments.length === 0) {
      activeNumbersListEl.innerHTML =
        '<div class="empty-note">No numbers configured. Add numbers in the Admin Panel.</div>';
      spinButton.disabled = true;
    } else {
      activeNumbersListEl.innerHTML = segments
        .map((seg) => `<span class="number-chip">#${escapeHtml(seg.label)}</span>`)
        .join('');
      if (!wheel.isSpinning) {
        spinButton.disabled = false;
      }
    }

    if (!history || history.length === 0) {
      recentWinnersListEl.innerHTML =
        '<div class="empty-note">No spins yet. Be the first to spin!</div>';
    } else {
      recentWinnersListEl.innerHTML = history
        .slice(0, 12)
        .map(
          (entry) => `
          <div class="history-item">
            <div>
              <div class="history-player">${escapeHtml(entry.playerName)}</div>
              <div class="history-time">${formatTime(entry.timestamp)}</div>
            </div>
            <div class="history-number-badge">${escapeHtml(entry.number)}</div>
          </div>`
        )
        .join('');
    }
  }

  function renderSyncStatus(status) {
    if (!syncDotEl || !syncLabelEl) return;
    if (status.mode === 'firebase') {
      syncDotEl.classList.remove('warn');
      syncLabelEl.textContent = 'Cloud Sync Live';
    } else if (status.mode === 'server') {
      syncDotEl.classList.remove('warn');
      syncLabelEl.textContent = 'Server Sync Live';
    } else if (status.mode === 'firebase-error' || status.mode === 'server-error') {
      syncDotEl.classList.add('warn');
      syncLabelEl.textContent = 'Sync Offline (Local Only)';
    } else {
      syncDotEl.classList.add('warn');
      syncLabelEl.textContent = 'Same-Device Only';
    }
  }

  function showWinnerModal(playerName, winningNumber) {
    winnerPlayerNameEl.textContent = playerName;
    winnerNumberValueEl.textContent = winningNumber;
    winnerModal.classList.add('open');
    confetti.launch(150);
    audio.playWinFanfare();
  }

  function closeWinnerModal() {
    winnerModal.classList.remove('open');
  }

  async function startSpin() {
    if (wheel.isSpinning || isPreparingSpin) return;

    const playerName = playerInput.value.trim();
    if (!playerName) {
      playerError.textContent = 'Please enter your name before spinning!';
      playerInput.classList.remove('input-error');
      void playerInput.offsetWidth;
      playerInput.classList.add('input-error');
      playerInput.focus();
      return;
    }

    isPreparingSpin = true;
    playerError.textContent = '';
    playerInput.classList.remove('input-error');
    closeWinnerModal();

    spinButton.disabled = true;
    playerInput.disabled = true;

    let latest = store.getState();
    try {
      // Fetch the latest override & segments directly from the cloud/server
      // so sleeping mobile tabs or flaky SSE streams never miss the admin's pick.
      latest = await store.refreshFromRemote(2500);
    } finally {
      isPreparingSpin = false;
    }

    if (!latest.segments || latest.segments.length === 0) {
      spinButton.disabled = false;
      playerInput.disabled = false;
      playerError.textContent = 'No numbers on the wheel! Add numbers from the Admin Panel.';
      return;
    }

    wheel.setItems(latest.segments);
    wheelGlowRing.classList.add('spinning');
    audio.playLaunch();

    const forcedLabel = latest.nextSpinOverride || null;
    const forcedOverrideId = latest.nextSpinOverrideId || null;
    const durationMs = (Number(latest.settings.spinDurationSec) || 5) * 1000;

    const started = wheel.spin({
      durationMs,
      forcedLabel,
      onComplete: async ({ value }) => {
        wheelGlowRing.classList.remove('spinning');
        spinButton.disabled = false;
        playerInput.disabled = false;

        await store.recordSpin({
          playerName,
          number: value
        });

        showWinnerModal(playerName, value);
      }
    });

    if (started && forcedLabel) {
      // Consume this specific 1-time override so subsequent spins return to normal %
      // without accidentally wiping a brand-new override set during the spin.
      store.consumeNextSpinOverride(forcedOverrideId);
    }

    if (!started) {
      wheelGlowRing.classList.remove('spinning');
      spinButton.disabled = false;
      playerInput.disabled = false;
    }
  }

  spinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    startSpin();
  });

  playerInput.addEventListener('input', () => {
    if (playerInput.value.trim()) {
      playerError.textContent = '';
      playerInput.classList.remove('input-error');
    }
  });

  soundToggleBtn.addEventListener('click', () => {
    const next = !audio.enabled;
    audio.setEnabled(next);
    store.updateSettings({ soundEnabled: next });
  });

  spinAgainBtn.addEventListener('click', () => {
    closeWinnerModal();
    startSpin();
  });

  nextPlayerBtn.addEventListener('click', () => {
    closeWinnerModal();
    playerInput.value = '';
    wheel.clearWinnerHighlight();
    playerInput.focus();
  });

  closeWinnerBtn.addEventListener('click', closeWinnerModal);

  winnerModal.addEventListener('click', (e) => {
    if (e.target === winnerModal) {
      closeWinnerModal();
    }
  });

  window.addEventListener('resize', () => wheel.resize());

  store.subscribe(renderState);
  store.onSyncStatus(renderSyncStatus);
})();
