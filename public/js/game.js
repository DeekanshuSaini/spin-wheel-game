(function () {
  'use strict';

  // Hardcoded wheel entries & probabilities (Admin Panel disabled for now)
  const HARDCODED_SEGMENTS = [
    { label: '20', probability: 3 },
    { label: '30', probability: 1 },
    { label: '10', probability: 12 },
    { label: '0', probability: 30 },
    { label: '5', probability: 48 },
    { label: '50', probability: 0 },
    { label: '40', probability: 0 },
    { label: '15', probability: 4 },
    { label: '25', probability: 2 }
  ];

  const HISTORY_STORAGE_KEY = 'spin_wheel_direct_history_v1';
  const SOUND_STORAGE_KEY = 'spin_wheel_sound_enabled_v1';
  const SPIN_DURATION_MS = 5000;

  const audio = window.SpinAudio;

  const wheelCanvas = document.getElementById('wheel-canvas');
  const confettiCanvas = document.getElementById('confetti-canvas');
  const wheelGlowRing = document.getElementById('wheel-glow-ring');

  const spinForm = document.getElementById('spin-form');
  const playerInput = document.getElementById('player-name-input');
  const playerError = document.getElementById('player-name-error');
  const spinButton = document.getElementById('spin-button');
  const soundToggleBtn = document.getElementById('sound-toggle-btn');

  const wheelCountEl = document.getElementById('wheel-count');
  const activeNumbersListEl = document.getElementById('active-numbers-list');
  const recentWinnersListEl = document.getElementById('recent-winners-list');

  const winnerModal = document.getElementById('winner-modal');
  const winnerPlayerNameEl = document.getElementById('winner-player-name');
  const winnerNumberValueEl = document.getElementById('winner-number-value');
  const spinAgainBtn = document.getElementById('spin-again-btn');
  const nextPlayerBtn = document.getElementById('next-player-btn');
  const closeWinnerBtn = document.getElementById('close-winner-btn');

  const confetti = new window.ConfettiBurst(confettiCanvas);
  const wheel = new window.SpinWheel(wheelCanvas, {
    items: HARDCODED_SEGMENTS,
    interactive: true,
    onPegTick: (intensity) => audio.playPegTick(intensity)
  });

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveHistory(history) {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 100)));
    } catch (e) {}
  }

  function loadSoundEnabled() {
    try {
      const raw = localStorage.getItem(SOUND_STORAGE_KEY);
      return raw === null ? true : raw === 'true';
    } catch (e) {
      return true;
    }
  }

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

  function renderSoundButton() {
    soundToggleBtn.textContent = audio.enabled ? '🔊 Sound On' : '🔇 Sound Off';
    soundToggleBtn.setAttribute('aria-pressed', String(audio.enabled));
  }

  function renderWheelNumbers() {
    wheel.setItems(HARDCODED_SEGMENTS);
    wheelCountEl.textContent = String(HARDCODED_SEGMENTS.length);
    activeNumbersListEl.innerHTML = HARDCODED_SEGMENTS.map(
      (seg) => `<span class="number-chip">#${escapeHtml(seg.label)}</span>`
    ).join('');
  }

  function renderHistory(history) {
    if (!history || history.length === 0) {
      recentWinnersListEl.innerHTML =
        '<div class="empty-note">No spins yet. Be the first to spin!</div>';
      return;
    }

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

  function startSpin() {
    if (wheel.isSpinning) return;

    const playerName = playerInput.value.trim();
    if (!playerName) {
      playerError.textContent = 'Please enter your name before spinning!';
      playerInput.classList.remove('input-error');
      void playerInput.offsetWidth;
      playerInput.classList.add('input-error');
      playerInput.focus();
      return;
    }

    playerError.textContent = '';
    playerInput.classList.remove('input-error');
    closeWinnerModal();

    spinButton.disabled = true;
    playerInput.disabled = true;
    wheelGlowRing.classList.add('spinning');
    audio.playLaunch();

    const started = wheel.spin({
      durationMs: SPIN_DURATION_MS,
      onComplete: ({ value }) => {
        wheelGlowRing.classList.remove('spinning');
        spinButton.disabled = false;
        playerInput.disabled = false;

        const nextHistory = [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            playerName,
            number: String(value),
            timestamp: Date.now()
          },
          ...loadHistory()
        ].slice(0, 100);

        saveHistory(nextHistory);
        renderHistory(nextHistory);
        showWinnerModal(playerName, value);
      }
    });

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
    try {
      localStorage.setItem(SOUND_STORAGE_KEY, String(next));
    } catch (e) {}
    renderSoundButton();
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

  audio.setEnabled(loadSoundEnabled());
  renderSoundButton();
  renderWheelNumbers();
  renderHistory(loadHistory());
})();
