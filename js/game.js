(function (global) {
  'use strict';

  const { PHASES, GameStateManager } = global.LightSwitchState;
  const { ResponsiveCanvas } = global.LightSwitchCanvas;

  class LightSwitchGame {
    constructor() {
      this.canvasEl = document.getElementById('game-canvas');
      if (!this.canvasEl) {
        throw new Error('Canvas element #game-canvas not found.');
      }

      this.viewport = new ResponsiveCanvas(this.canvasEl, {
        logicalWidth: 800,
        logicalHeight: 600,
      });
      this.stateManager = new GameStateManager();
      this.rafId = null;

      this.ui = {
        phase: document.getElementById('hud-phase'),
        light: document.getElementById('hud-light'),
        score: document.getElementById('hud-score'),
        level: document.getElementById('hud-level'),
        finalScore: document.getElementById('final-score'),
        btnStart: document.getElementById('btn-start'),
        btnPause: document.getElementById('btn-pause'),
        btnResume: document.getElementById('btn-resume'),
        btnReset: document.getElementById('btn-reset'),
        btnMenu: document.getElementById('btn-menu'),
        btnRestart: document.getElementById('btn-restart'),
        overlayMenu: document.getElementById('overlay-menu'),
        overlayPaused: document.getElementById('overlay-paused'),
        overlayGameover: document.getElementById('overlay-gameover'),
      };

      this._loop = this._loop.bind(this);
      this._handleKeyDown = this._handleKeyDown.bind(this);
      this._handlePointerDown = this._handlePointerDown.bind(this);
      this._handlePointerMove = this._handlePointerMove.bind(this);
      this._handlePointerLeave = this._handlePointerLeave.bind(this);
    }

    init() {
      this.viewport.mount();
      this._bindUI();
      this._bindInput();

      this.stateManager.subscribe((state) => this._syncUI(state));
      this.rafId = window.requestAnimationFrame(this._loop);
    }

    _bindUI() {
      this.ui.btnStart.addEventListener('click', () => this.stateManager.startGame());
      this.ui.btnPause.addEventListener('click', () => this.stateManager.togglePause());
      this.ui.btnResume.addEventListener('click', () => this.stateManager.togglePause());
      this.ui.btnReset.addEventListener('click', () => this.stateManager.reset());
      this.ui.btnMenu.addEventListener('click', () => this.stateManager.returnToMenu());
      this.ui.btnRestart.addEventListener('click', () => this.stateManager.startGame());
    }

    _bindInput() {
      window.addEventListener('keydown', this._handleKeyDown);
      this.canvasEl.addEventListener('pointerdown', this._handlePointerDown);
      this.canvasEl.addEventListener('pointermove', this._handlePointerMove);
      this.canvasEl.addEventListener('pointerleave', this._handlePointerLeave);
    }

    _handleKeyDown(event) {
      if (event.code === 'Space') {
        event.preventDefault();
        if (this.stateManager.state.phase === PHASES.MENU) {
          this.stateManager.startGame();
        } else if (this.stateManager.state.phase === PHASES.PLAYING) {
          this.stateManager.toggleLight();
        }
      } else if (event.code === 'KeyP' || event.code === 'Escape') {
        this.stateManager.togglePause();
      } else if (event.code === 'KeyR') {
        this.stateManager.reset();
      }
    }

    _handlePointerDown(event) {
      const coords = this.viewport.toLogicalCoords(event.clientX, event.clientY);
      this.stateManager.setPointer(coords.x, coords.y, true);
      if (this.stateManager.state.phase === PHASES.PLAYING) {
        this.stateManager.toggleLight();
      }
    }

    _handlePointerMove(event) {
      const coords = this.viewport.toLogicalCoords(event.clientX, event.clientY);
      this.stateManager.setPointer(coords.x, coords.y, true);
    }

    _handlePointerLeave() {
      this.stateManager.setPointer(0, 0, false);
    }

    _syncUI(state) {
      const phaseLabel = state.phase.charAt(0).toUpperCase() + state.phase.slice(1);
      this.ui.phase.textContent = phaseLabel;
      this.ui.light.textContent = state.isLightOn ? 'ON' : 'OFF';
      this.ui.score.textContent = String(state.score);
      this.ui.level.textContent = String(state.level);
      this.ui.finalScore.textContent = String(state.score);

      const canPause = state.phase === PHASES.PLAYING || state.phase === PHASES.PAUSED;
      this.ui.btnPause.disabled = !canPause;
      this.ui.btnPause.textContent = state.phase === PHASES.PAUSED ? 'Resume' : 'Pause';

      this.ui.overlayMenu.classList.toggle('hidden', state.phase !== PHASES.MENU);
      this.ui.overlayPaused.classList.toggle('hidden', state.phase !== PHASES.PAUSED);
      this.ui.overlayGameover.classList.toggle('hidden', state.phase !== PHASES.GAMEOVER);
    }

    _loop(timestamp) {
      const dt = this.stateManager.updateFrameTiming(timestamp);
      this._update(dt);
      this._render();
      this.rafId = window.requestAnimationFrame(this._loop);
    }

    _update(dt) {
      const state = this.stateManager.state;
      const targetBlend = state.isLightOn ? 1 : 0;
      const speed = 10;
      state.lightBlend += (targetBlend - state.lightBlend) * Math.min(1, speed * dt);
    }

    _render() {
      const ctx = this.viewport.ctx;
      const width = this.viewport.logicalWidth;
      const height = this.viewport.logicalHeight;
      const state = this.stateManager.state;
      const blend = state.lightBlend;

      this.viewport.applyTransform();

      const bgR = Math.round(12 + (248 - 12) * blend);
      const bgG = Math.round(18 + (244 - 18) * blend);
      const bgB = Math.round(36 + (226 - 36) * blend);
      ctx.fillStyle = `rgb(${bgR}, ${bgG}, ${bgB})`;
      ctx.fillRect(0, 0, width, height);

      const bulbX = width / 2;
      const bulbY = 170;
      const glow = ctx.createRadialGradient(bulbX, bulbY, 16, bulbX, bulbY, 340);
      glow.addColorStop(0, `rgba(250, 204, 21, ${0.42 * blend})`);
      glow.addColorStop(0.55, `rgba(250, 204, 21, ${0.14 * blend})`);
      glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = blend > 0.5 ? '#475569' : '#64748b';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(bulbX, 0);
      ctx.lineTo(bulbX, bulbY - 40);
      ctx.stroke();

      ctx.fillStyle = '#334155';
      ctx.fillRect(bulbX - 18, bulbY - 46, 36, 22);

      ctx.beginPath();
      ctx.arc(bulbX, bulbY + 8, 36, 0, Math.PI * 2);
      ctx.fillStyle = blend > 0.5 ? '#fde047' : '#1e293b';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = blend > 0.5 ? '#eab308' : '#475569';
      ctx.stroke();

      const plateX = width / 2 - 46;
      const plateY = 310;
      const plateW = 92;
      const plateH = 140;

      ctx.fillStyle = blend > 0.5 ? '#e2e8f0' : '#1e293b';
      ctx.strokeStyle = blend > 0.5 ? '#cbd5e1' : '#334155';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(plateX, plateY, plateW, plateH, 14);
      ctx.fill();
      ctx.stroke();

      const rockerX = width / 2 - 22;
      const rockerY = plateY + (state.isLightOn ? 24 : 58);
      ctx.fillStyle = state.isLightOn ? '#facc15' : '#475569';
      ctx.beginPath();
      ctx.roundRect(rockerX, rockerY, 44, 58, 8);
      ctx.fill();

      ctx.fillStyle = blend > 0.5 ? '#cbd5e1' : '#0b1120';
      ctx.fillRect(0, height - 56, width, 56);

      ctx.font = '600 18px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = blend > 0.5 ? '#334155' : '#cbd5e1';
      ctx.fillText(
        state.isLightOn ? 'Light is ON — click or press Space' : 'Light is OFF — click or press Space',
        width / 2,
        height - 90
      );
    }
  }

  function bootstrap() {
    const game = new LightSwitchGame();
    game.init();
    global.lightSwitchGame = game;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})(window);
