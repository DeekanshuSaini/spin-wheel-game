(function (global) {
  'use strict';

  const SEGMENT_PALETTE = [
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

  const TWO_PI = Math.PI * 2;
  const POINTER_ANGLE = -Math.PI / 2; // 12 o'clock

  function normalizeAngle(rad) {
    return ((rad % TWO_PI) + TWO_PI) % TWO_PI;
  }

  function easeOutQuart(t) {
    return 1 - Math.pow(1 - t, 4);
  }

  class SpinWheel {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.items = Array.isArray(options.items)
        ? options.items.map((x) =>
            x && typeof x === 'object'
              ? {
                  label: String(x.label !== undefined && x.label !== null ? x.label : ''),
                  probability: Math.max(0, Number(x.probability) || 0)
                }
              : { label: String(x), probability: 1 }
          )
        : [];
      this.angle = 0;
      this.isSpinning = false;
      this.winnerIndex = -1;
      this.pointerDeflection = 0;
      this.pointerVelocity = 0;
      this.lastPegIndex = -1;
      this.bulbPhase = 0;
      this.interactive = options.interactive !== false;
      this.onPegTick = options.onPegTick || null;
      this.rafId = null;
      this.ambientRafId = null;

      this.resize();
      if (this.interactive) {
        this._startAmbientLoop();
      }
    }

    resize() {
      if (!this.canvas) return;
      const rect = this.canvas.getBoundingClientRect();
      const size = Math.max(220, Math.min(rect.width || 460, rect.height || 460));
      const dpr = Math.min(global.devicePixelRatio || 1, 2);

      this.logicalSize = size;
      this.canvas.width = Math.floor(size * dpr);
      this.canvas.height = Math.floor(size * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.draw();
    }

    setItems(items) {
      this.items = Array.isArray(items)
        ? items.map((x) =>
            x && typeof x === 'object'
              ? {
                  label: String(x.label !== undefined && x.label !== null ? x.label : ''),
                  probability: Math.max(0, Number(x.probability) || 0)
                }
              : { label: String(x), probability: 1 }
          )
        : [];
      if (this.winnerIndex >= this.items.length) {
        this.winnerIndex = -1;
      }
      this.draw();
    }

    _pickWeightedIndex() {
      const weights = this.items.map((item) => Math.max(0, Number(item.probability) || 0));
      const total = weights.reduce((acc, w) => acc + w, 0);
      if (total <= 0) {
        return Math.floor(Math.random() * this.items.length);
      }
      let r = Math.random() * total;
      for (let i = 0; i < weights.length; i++) {
        r -= weights[i];
        if (r <= 0) return i;
      }
      return weights.length - 1;
    }

    clearWinnerHighlight() {
      this.winnerIndex = -1;
      this.draw();
    }

    getCurrentSegmentIndex() {
      const n = this.items.length;
      if (n === 0) return -1;
      const slice = TWO_PI / n;
      const rel = normalizeAngle(POINTER_ANGLE - this.angle);
      return Math.floor(rel / slice) % n;
    }

    _pickForcedIndex(forcedLabel) {
      if (forcedLabel === null || forcedLabel === undefined) return -1;
      const target = String(forcedLabel).trim();
      if (!target) return -1;
      const matches = [];
      for (let i = 0; i < this.items.length; i++) {
        if (String(this.items[i].label) === target) {
          matches.push(i);
        }
      }
      if (matches.length === 0) return -1;
      return matches[Math.floor(Math.random() * matches.length)];
    }

    spin({ durationMs = 5000, forcedLabel = null, onComplete } = {}) {
      if (this.isSpinning || this.items.length === 0) return false;

      const n = this.items.length;
      const slice = TWO_PI / n;
      const forcedIdx = this._pickForcedIndex(forcedLabel);
      const winIndex = forcedIdx !== -1 ? forcedIdx : this._pickWeightedIndex();
      const margin = Math.min(slice * 0.16, 0.12);
      const offsetInSlice = margin + Math.random() * Math.max(0.01, slice - margin * 2);

      const currentMod = normalizeAngle(this.angle);
      const targetMod = normalizeAngle(POINTER_ANGLE - (winIndex * slice + offsetInSlice));
      const deltaMod = normalizeAngle(targetMod - currentMod);
      const extraSpins = 6 + Math.floor(Math.random() * 4); // 6..9 full spins

      const startAngle = this.angle;
      const totalDelta = extraSpins * TWO_PI + deltaMod;
      const startTime = performance.now();

      this.isSpinning = true;
      this.winnerIndex = -1;
      this.lastPegIndex = this.getCurrentSegmentIndex();

      const step = (now) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / durationMs);
        const eased = easeOutQuart(progress);
        const prevAngle = this.angle;

        this.angle = startAngle + totalDelta * eased;

        // Detect peg crossing for springy flapper + tick audio
        const currentSeg = this.getCurrentSegmentIndex();
        if (currentSeg !== this.lastPegIndex) {
          const angularVelocity = Math.abs(this.angle - prevAngle);
          this.pointerDeflection = -Math.min(0.55, 0.25 + angularVelocity * 1.4);
          this.lastPegIndex = currentSeg;
          if (this.onPegTick) {
            this.onPegTick(1 - progress * 0.4);
          }
        }

        // Spring back pointer deflection
        this.pointerDeflection *= 0.82;
        if (Math.abs(this.pointerDeflection) < 0.005) {
          this.pointerDeflection = 0;
        }

        this.bulbPhase += 0.22;
        this.draw();

        if (progress < 1) {
          this.rafId = requestAnimationFrame(step);
        } else {
          this.isSpinning = false;
          this.pointerDeflection = 0;
          this.winnerIndex = this.getCurrentSegmentIndex();
          this.draw();
          if (typeof onComplete === 'function') {
            const winningItem = this.items[this.winnerIndex];
            onComplete({
              index: this.winnerIndex,
              value: winningItem ? winningItem.label : ''
            });
          }
        }
      };

      this.rafId = requestAnimationFrame(step);
      return true;
    }

    _startAmbientLoop() {
      let lastTick = 0;
      const loop = (now) => {
        if (!this.isSpinning && now - lastTick > 160) {
          this.bulbPhase += 0.5;
          this.draw();
          lastTick = now;
        }
        this.ambientRafId = requestAnimationFrame(loop);
      };
      this.ambientRafId = requestAnimationFrame(loop);
    }

    destroy() {
      if (this.rafId) cancelAnimationFrame(this.rafId);
      if (this.ambientRafId) cancelAnimationFrame(this.ambientRafId);
    }

    draw() {
      const ctx = this.ctx;
      const size = this.logicalSize;
      if (!ctx || !size) return;

      const cx = size / 2;
      const cy = size / 2 + 6;
      const outerRadius = size * 0.455;
      const wheelRadius = size * 0.415;

      ctx.clearRect(0, 0, size, size);

      // Soft ambient shadow under wheel
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy + 4, outerRadius + 4, 0, TWO_PI);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.fill();
      ctx.restore();

      // Metallic outer bezel
      const bezelGrad = ctx.createLinearGradient(cx - outerRadius, cy - outerRadius, cx + outerRadius, cy + outerRadius);
      bezelGrad.addColorStop(0, '#334155');
      bezelGrad.addColorStop(0.5, '#1e293b');
      bezelGrad.addColorStop(1, '#0f172a');

      ctx.beginPath();
      ctx.arc(cx, cy, outerRadius, 0, TWO_PI);
      ctx.fillStyle = bezelGrad;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.stroke();

      // Chasing rim LED lights
      const bulbCount = 24;
      const bulbRingRadius = (outerRadius + wheelRadius) / 2;
      for (let i = 0; i < bulbCount; i++) {
        const a = (i / bulbCount) * TWO_PI - Math.PI / 2;
        const bx = cx + Math.cos(a) * bulbRingRadius;
        const by = cy + Math.sin(a) * bulbRingRadius;
        const isLit = Math.floor(this.bulbPhase + i) % 2 === 0;

        ctx.save();
        ctx.beginPath();
        ctx.arc(bx, by, size * 0.011, 0, TWO_PI);
        if (isLit) {
          ctx.fillStyle = '#FDE047';
          ctx.shadowColor = '#FACC15';
          ctx.shadowBlur = 8;
        } else {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        }
        ctx.fill();
        ctx.restore();
      }

      // Empty wheel fallback
      const n = this.items.length;
      if (n === 0) {
        ctx.beginPath();
        ctx.arc(cx, cy, wheelRadius, 0, TWO_PI);
        ctx.fillStyle = '#1e293b';
        ctx.fill();
        ctx.fillStyle = '#94a3b8';
        ctx.font = `600 ${Math.round(size * 0.042)}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('No numbers added', cx, cy);
        this._drawCenterHub(cx, cy, size);
        this._drawPointer(cx, cy - outerRadius, size);
        return;
      }

      const slice = TWO_PI / n;

      // Draw segments
      for (let i = 0; i < n; i++) {
        const start = this.angle + i * slice;
        const end = start + slice;
        const mid = start + slice / 2;
        const baseColor = SEGMENT_PALETTE[i % SEGMENT_PALETTE.length];
        const isWinner = !this.isSpinning && i === this.winnerIndex;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, wheelRadius, start, end);
        ctx.closePath();

        ctx.fillStyle = baseColor;
        ctx.fill();

        // Subtle radial shading for depth
        const shade = ctx.createRadialGradient(cx, cy, wheelRadius * 0.15, cx, cy, wheelRadius);
        shade.addColorStop(0, 'rgba(255,255,255,0.12)');
        shade.addColorStop(0.75, 'rgba(255,255,255,0)');
        shade.addColorStop(1, 'rgba(0,0,0,0.22)');
        ctx.fillStyle = shade;
        ctx.fill();

        if (isWinner) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
          ctx.fill();
          ctx.lineWidth = 4;
          ctx.strokeStyle = '#FEF08A';
          ctx.stroke();
        } else {
          ctx.lineWidth = 2;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
          ctx.stroke();
        }

        // Segment label
        ctx.translate(cx, cy);
        ctx.rotate(mid);

        const label = this.items[i].label;
        const maxFont = n > 20 ? size * 0.032 : n > 12 ? size * 0.042 : size * 0.056;
        const fontSize = Math.max(11, Math.round(maxFont));
        ctx.font = `800 ${fontSize}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';

        const textRadius = wheelRadius * 0.84;
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = 4;
        ctx.fillStyle = '#FFFFFF';

        const displayLabel = label.length > 10 ? label.slice(0, 9) + '…' : label;
        ctx.fillText(displayLabel, textRadius, 0);

        ctx.restore();
      }

      // Metallic pegs on segment boundaries
      for (let i = 0; i < n; i++) {
        const pegAngle = this.angle + i * slice;
        const px = cx + Math.cos(pegAngle) * (wheelRadius - 4);
        const py = cy + Math.sin(pegAngle) * (wheelRadius - 4);

        ctx.beginPath();
        ctx.arc(px, py, Math.max(3, size * 0.009), 0, TWO_PI);
        ctx.fillStyle = '#F8FAFC';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#0F172A';
        ctx.stroke();
      }

      this._drawCenterHub(cx, cy, size);
      this._drawPointer(cx, cy - outerRadius, size);
    }

    _drawCenterHub(cx, cy, size) {
      const ctx = this.ctx;
      const hubRadius = size * 0.088;

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, hubRadius + 4, 0, TWO_PI);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.fill();

      const hubGrad = ctx.createRadialGradient(
        cx - hubRadius * 0.3,
        cy - hubRadius * 0.3,
        hubRadius * 0.1,
        cx,
        cy,
        hubRadius
      );
      hubGrad.addColorStop(0, '#F8FAFC');
      hubGrad.addColorStop(0.55, '#CBD5E1');
      hubGrad.addColorStop(1, '#475569');

      ctx.beginPath();
      ctx.arc(cx, cy, hubRadius, 0, TWO_PI);
      ctx.fillStyle = hubGrad;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, hubRadius * 0.42, 0, TWO_PI);
      ctx.fillStyle = '#4F46E5';
      ctx.fill();
      ctx.restore();
    }

    _drawPointer(px, py, size) {
      const ctx = this.ctx;
      const w = size * 0.068;
      const h = size * 0.095;

      ctx.save();
      ctx.translate(px, py + 4);
      ctx.rotate(this.pointerDeflection);

      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;

      ctx.beginPath();
      ctx.moveTo(0, h * 0.72);
      ctx.lineTo(-w * 0.52, -h * 0.28);
      ctx.quadraticCurveTo(0, -h * 0.46, w * 0.52, -h * 0.28);
      ctx.closePath();

      const ptrGrad = ctx.createLinearGradient(0, -h * 0.4, 0, h * 0.72);
      ptrGrad.addColorStop(0, '#FDE047');
      ptrGrad.addColorStop(1, '#F59E0B');
      ctx.fillStyle = ptrGrad;
      ctx.fill();

      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      // Pivot pin
      ctx.beginPath();
      ctx.arc(0, -h * 0.14, w * 0.16, 0, TWO_PI);
      ctx.fillStyle = '#1E293B';
      ctx.fill();

      ctx.restore();
    }
  }

  global.SpinWheel = SpinWheel;
})(window);
