(function (global) {
  'use strict';

  const COLORS = [
    '#FF5E7E',
    '#FFB800',
    '#00D4AA',
    '#4F7BFF',
    '#A855F7',
    '#FF7A45',
    '#22D3EE',
    '#FACC15'
  ];

  class ConfettiBurst {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.particles = [];
      this.rafId = null;
      this.resize();
      global.addEventListener('resize', () => this.resize());
    }

    resize() {
      if (!this.canvas) return;
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      this.width = global.innerWidth;
      this.height = global.innerHeight;
      this.canvas.width = Math.floor(this.width * dpr);
      this.canvas.height = Math.floor(this.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    launch(count = 130) {
      this.resize();
      const origins = [
        { x: this.width * 0.25, y: this.height * 0.45 },
        { x: this.width * 0.5, y: this.height * 0.35 },
        { x: this.width * 0.75, y: this.height * 0.45 }
      ];

      for (let i = 0; i < count; i++) {
        const origin = origins[i % origins.length];
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
        const speed = 5 + Math.random() * 11;
        this.particles.push({
          x: origin.x + (Math.random() - 0.5) * 40,
          y: origin.y + (Math.random() - 0.5) * 20,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 2,
          size: 6 + Math.random() * 7,
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.25,
          shape: Math.random() > 0.3 ? 'rect' : 'circle',
          alpha: 1,
          gravity: 0.24 + Math.random() * 0.08,
          drag: 0.985
        });
      }

      if (!this.rafId) {
        this._tick();
      }
    }

    _tick() {
      this.ctx.clearRect(0, 0, this.width, this.height);

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.gravity;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.vRot;

        if (p.y > this.height * 0.78) {
          p.alpha -= 0.025;
        }

        if (p.alpha <= 0 || p.y > this.height + 40) {
          this.particles.splice(i, 1);
          continue;
        }

        this.ctx.save();
        this.ctx.globalAlpha = Math.max(0, p.alpha);
        this.ctx.translate(p.x, p.y);
        this.ctx.rotate(p.rotation);
        this.ctx.fillStyle = p.color;

        if (p.shape === 'circle') {
          this.ctx.beginPath();
          this.ctx.arc(0, 0, p.size * 0.45, 0, Math.PI * 2);
          this.ctx.fill();
        } else {
          this.ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
        }
        this.ctx.restore();
      }

      if (this.particles.length > 0) {
        this.rafId = requestAnimationFrame(() => this._tick());
      } else {
        this.rafId = null;
        this.ctx.clearRect(0, 0, this.width, this.height);
      }
    }
  }

  global.ConfettiBurst = ConfettiBurst;
})(window);
