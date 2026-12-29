(function (global) {
  'use strict';

  const { PHASES, TEMP_DARK_DURATION, GameStateManager } = global.LightSwitchState;
  const { ResponsiveCanvas } = global.LightSwitchCanvas;
  const LEVEL = global.LightSwitchLevel;

  function segmentIntersectsRect(x1, y1, x2, y2, rect) {
    // Sample along the segment (fast and reliable for our small indoor map)
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(2, Math.ceil(dist / 10));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sx = x1 + (x2 - x1) * t;
      const sy = y1 + (y2 - y1) * t;
      if (sx >= rect.x && sx <= rect.x + rect.w && sy >= rect.y && sy <= rect.y + rect.h) {
        return true;
      }
    }
    return false;
  }

  function circleIntersectsRect(cx, cy, r, rect) {
    const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
    const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy < r * r;
  }

  class LightSwitchGame {
    constructor() {
      this.canvasEl = document.getElementById('game-canvas');
      if (!this.canvasEl) {
        throw new Error('Canvas element #game-canvas not found.');
      }

      this.viewport = new ResponsiveCanvas(this.canvasEl, {
        logicalWidth: LEVEL.WORLD.width,
        logicalHeight: LEVEL.WORLD.height,
      });
      this.stateManager = new GameStateManager();
      this.audio = global.LightSwitchAudio ? new global.LightSwitchAudio.SoundManager() : null;
      this.rafId = null;
      this._eventsBound = false;
      this._loopRunning = false;
      this.noiseRipples = [];
      this._playerStepTimer = 0;
      this._guardStepTimer = 0;
      this._toastTimer = 0;
      this.hazards = [
        {
          id: 'rot-hall',
          kind: 'rotating',
          x: 400,
          y: 368,
          angle: 0,
          speed: 0.9,
          range: 135,
          fov: Math.PI * 0.24,
        },
        {
          id: 'spot-vault',
          kind: 'moving',
          x: 560,
          y: 486,
          baseX: 590,
          ampX: 95,
          speed: 1.25,
          radius: 46,
          phase: 0,
        },
      ];

      // Offscreen darkness/lightmap canvas for crisp stealth lighting
      this.lightCanvas = document.createElement('canvas');
      this.lightCanvas.width = LEVEL.WORLD.width;
      this.lightCanvas.height = LEVEL.WORLD.height;
      this.lightCtx = this.lightCanvas.getContext('2d');

      this.ui = {
        phase: document.getElementById('hud-phase'),
        light: document.getElementById('hud-light'),
        time: document.getElementById('hud-time'),
        stealth: document.getElementById('hud-stealth'),
        objective: document.getElementById('hud-objective'),
        score: document.getElementById('hud-score'),
        toast: document.getElementById('hud-toast'),
        level: document.getElementById('hud-level'),
        finalScore: document.getElementById('final-score'),
        levelCompleteScore: document.getElementById('level-complete-score'),
        victoryScore: document.getElementById('victory-score'),
        btnStart: document.getElementById('btn-start'),
        btnLevelSelect: document.getElementById('btn-level-select'),
        btnHowToPlay: document.getElementById('btn-how-to-play'),
        btnLevelsBack: document.getElementById('btn-levels-back'),
        btnHowtoBack: document.getElementById('btn-howto-back'),
        btnPause: document.getElementById('btn-pause'),
        btnResume: document.getElementById('btn-resume'),
        btnReset: document.getElementById('btn-reset'),
        btnMenu: document.getElementById('btn-menu'),
        btnRestart: document.getElementById('btn-restart'),
        btnNextLevel: document.getElementById('btn-next-level'),
        btnLcMenu: document.getElementById('btn-lc-menu'),
        btnGoMenu: document.getElementById('btn-go-menu'),
        btnPlayAgain: document.getElementById('btn-play-again'),
        btnVMenu: document.getElementById('btn-v-menu'),
        overlayMenu: document.getElementById('overlay-menu'),
        overlayLevels: document.getElementById('overlay-levels'),
        overlayHowto: document.getElementById('overlay-howto'),
        overlayPaused: document.getElementById('overlay-paused'),
        overlayLevelComplete: document.getElementById('overlay-level-complete'),
        overlayGameover: document.getElementById('overlay-gameover'),
        overlayVictory: document.getElementById('overlay-victory'),
        menuSelectedLevel: document.getElementById('menu-selected-level'),
        levelTiles: Array.from(document.querySelectorAll('.level-tile')),
      };

      this.menuScreen = 'main'; // 'main' | 'levels' | 'howto'
      this.selectedLevel = 1;
      this.levelNames = {
        1: 'Level 1 — The Apartment',
        2: 'Level 2 — Night Study',
        3: 'Level 3 — Blackout Vault',
      };

      // Ambient floating dust motes for animated menu background
      this.motes = Array.from({ length: 24 }, (_, i) => ({
        x: (i * 97) % LEVEL.WORLD.width,
        y: (i * 61) % LEVEL.WORLD.height,
        r: 1.2 + (i % 3) * 0.8,
        vx: (i % 2 === 0 ? 1 : -1) * (8 + (i % 5) * 3),
        vy: -6 - (i % 4) * 3,
      }));

      this._loop = this._loop.bind(this);
      this._handleKeyDown = this._handleKeyDown.bind(this);
      this._handleKeyUp = this._handleKeyUp.bind(this);
      this._handleWindowBlur = this._handleWindowBlur.bind(this);
      this._handlePointerDown = this._handlePointerDown.bind(this);
      this._handlePointerMove = this._handlePointerMove.bind(this);
      this._handlePointerLeave = this._handlePointerLeave.bind(this);
    }

    init() {
      this.viewport.mount();
      if (!this._eventsBound) {
        this._bindUI();
        this._bindInput();
        this._eventsBound = true;
      }

      this.stateManager.subscribe((state) => this._syncUI(state));
      this._startLoop();
    }

    _startLoop() {
      if (this._loopRunning) {
        return;
      }
      this._loopRunning = true;
      this.rafId = window.requestAnimationFrame(this._loop);
    }

    _stopLoop() {
      this._loopRunning = false;
      if (this.rafId !== null) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    _bindUI() {
      this.ui.btnStart.addEventListener('click', () => this._startSelectedLevel());
      this.ui.btnLevelSelect.addEventListener('click', () => {
        this.menuScreen = 'levels';
        this._syncUI(this.stateManager.state);
      });
      this.ui.btnHowToPlay.addEventListener('click', () => {
        this.menuScreen = 'howto';
        this._syncUI(this.stateManager.state);
      });
      this.ui.btnLevelsBack.addEventListener('click', () => {
        this.menuScreen = 'main';
        this._syncUI(this.stateManager.state);
      });
      this.ui.btnHowtoBack.addEventListener('click', () => {
        this.menuScreen = 'main';
        this._syncUI(this.stateManager.state);
      });
      for (const tile of this.ui.levelTiles) {
        tile.addEventListener('click', () => {
          this.selectedLevel = Number(tile.dataset.level) || 1;
          for (const t of this.ui.levelTiles) {
            t.classList.toggle('is-selected', t === tile);
          }
          if (this.ui.menuSelectedLevel) {
            this.ui.menuSelectedLevel.textContent = this.levelNames[this.selectedLevel] || `Level ${this.selectedLevel}`;
          }
        });
      }
      this.ui.btnPause.addEventListener('click', () => this.stateManager.togglePause());
      this.ui.btnResume.addEventListener('click', () => this.stateManager.togglePause());
      this.ui.btnReset.addEventListener('click', () => this._startSelectedLevel());
      this.ui.btnMenu.addEventListener('click', () => {
        this.menuScreen = 'main';
        this.stateManager.returnToMenu();
      });
      this.ui.btnRestart.addEventListener('click', () => this._startSelectedLevel());
      if (this.ui.btnNextLevel) {
        this.ui.btnNextLevel.addEventListener('click', () => {
          this.selectedLevel = Math.min(3, this.selectedLevel + 1);
          this._startSelectedLevel();
        });
      }
      if (this.ui.btnLcMenu) {
        this.ui.btnLcMenu.addEventListener('click', () => {
          this.menuScreen = 'main';
          this.stateManager.returnToMenu();
        });
      }
      if (this.ui.btnGoMenu) {
        this.ui.btnGoMenu.addEventListener('click', () => {
          this.menuScreen = 'main';
          this.stateManager.returnToMenu();
        });
      }
      if (this.ui.btnPlayAgain) {
        this.ui.btnPlayAgain.addEventListener('click', () => {
          this.selectedLevel = 1;
          this._startSelectedLevel();
        });
      }
      if (this.ui.btnVMenu) {
        this.ui.btnVMenu.addEventListener('click', () => {
          this.menuScreen = 'main';
          this.stateManager.returnToMenu();
        });
      }
    }

    _startSelectedLevel() {
      this.menuScreen = 'main';
      this.stateManager.startGame();
      const state = this.stateManager.state;
      state.level = this.selectedLevel;
      // Scale level countdown timer for increasing difficulty
      state.timeRemaining = this.selectedLevel >= 3 ? 60 : this.selectedLevel === 2 ? 75 : 90;
      // Level 1 uses 1 basic guard as a structured tutorial environment
      if (this.selectedLevel === 1 && Array.isArray(state.guardStates)) {
        state.guardStates = state.guardStates.slice(0, 1);
      } else if (this.selectedLevel >= 2 && Array.isArray(state.guardStates)) {
        // Add an extra Vault Room patrolling guard for Level 2 & 3
        state.guardStates.push({
          id: 'guard-vault',
          x: 560,
          y: 465,
          angle: 0,
          waypointIndex: 1,
          speed: this.selectedLevel >= 3 ? 92 : 82,
          visionRange: 118,
          visionFov: Math.PI * 0.42,
          alert: 0,
          aiState: 'PATROL',
          searchTimer: 0,
          investigateTarget: null,
          seesPlayer: false,
          path: [
            { x: 560, y: 465 },
            { x: 725, y: 465 },
            { x: 725, y: 548 },
            { x: 560, y: 548 },
          ],
        });
        // Scale existing guard patrol speeds slightly for higher levels
        const mult = this.selectedLevel >= 3 ? 1.2 : 1.1;
        for (const g of state.guardStates) {
          g.speed = Math.round(g.speed * mult);
        }
      }
      // Adjust initial lighting per selected level
      for (const light of LEVEL.LIGHTS) {
        const ls = state.lightStates[light.id];
        if (!ls) continue;
        if (this.selectedLevel === 2) {
          ls.isOn = light.id === 'study-desk';
        } else if (this.selectedLevel === 3) {
          ls.isOn = false;
        } else {
          ls.isOn = Boolean(light.isOn);
        }
        ls.blend = ls.isOn ? 1 : 0;
      }
      state.isLightOn = this.stateManager.getLightsOnCount() > 0;
      this._syncUI(state);
    }

    _bindInput() {
      window.addEventListener('keydown', this._handleKeyDown, { passive: false });
      window.addEventListener('keyup', this._handleKeyUp);
      window.addEventListener('blur', this._handleWindowBlur);
      this.canvasEl.addEventListener('pointerdown', this._handlePointerDown);
      this.canvasEl.addEventListener('pointermove', this._handlePointerMove);
      this.canvasEl.addEventListener('pointerleave', this._handlePointerLeave);
    }

    _clearMovementKeys() {
      const state = this.stateManager.state;
      state.keys.up = false;
      state.keys.down = false;
      state.keys.left = false;
      state.keys.right = false;
      state.player.vx = 0;
      state.player.vy = 0;
      state.player.isMoving = false;
    }

    _handleWindowBlur() {
      this._clearMovementKeys();
    }

    _emitNoise(x, y, radius) {
      this.noiseRipples.push({ x, y, r: 6, maxR: radius, alpha: 0.65 });
      const state = this.stateManager.state;
      if (state.phase !== PHASES.PLAYING) return;
      for (const g of state.guardStates || []) {
        if (g.aiState === 'ALERT') continue;
        const d = Math.hypot(g.x - x, g.y - y);
        if (d <= radius) {
          g.investigateTarget = { x, y };
          if (g.aiState === 'PATROL') {
            g.aiState = 'SUSPICIOUS';
            if (this.audio) this.audio.playAlert(false);
          }
        }
      }
    }

    _handleKeyDown(event) {
      if (this.audio) this.audio.unlock();
      const code = event.code;
      const isArrow =
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight';

      // Prevent browser scrolling for Arrow keys and Space
      if (isArrow || code === 'Space') {
        event.preventDefault();
      }

      const keys = this.stateManager.state.keys;
      if (code === 'KeyW' || code === 'ArrowUp') keys.up = true;
      if (code === 'KeyS' || code === 'ArrowDown') keys.down = true;
      if (code === 'KeyA' || code === 'ArrowLeft') keys.left = true;
      if (code === 'KeyD' || code === 'ArrowRight') keys.right = true;

      if (code === 'Space' || code === 'KeyE') {
        // Gameplay only starts when Play Game is clicked
        if (this.stateManager.state.phase === PHASES.PLAYING) {
          if (this.stateManager.state.nearbyDoorId) {
            this.stateManager.toggleDoor(this.stateManager.state.nearbyDoorId);
          } else {
            const p = this.stateManager.state.player;
            const prevOn = this.stateManager.getLightsOnCount();
            this.stateManager.toggleLight(this.stateManager.state.nearbySwitchId);
            const nextOn = this.stateManager.getLightsOnCount();
            if (this.audio) this.audio.playSwitch(nextOn > prevOn);
            if (nextOn < prevOn) {
              this._showToast('Hiding area created (8s)', 'hide');
            }
            const obj = this.stateManager.state.objectives;
            if (obj && !obj.switchedLight) {
              obj.switchedLight = true;
              this._showToast('Objective 1/3: Light toggled!', 'hide');
              this._syncUI(this.stateManager.state);
            }
            this._emitNoise(p.x, p.y, 145);
          }
        }
      } else if (code === 'KeyP' || code === 'Escape') {
        event.preventDefault();
        if (
          this.stateManager.state.phase === PHASES.PLAYING ||
          this.stateManager.state.phase === PHASES.PAUSED
        ) {
          this.stateManager.togglePause();
          this._clearMovementKeys();
        }
      } else if (code === 'KeyR' && this.stateManager.state.phase !== PHASES.MENU) {
        event.preventDefault();
        this._clearMovementKeys();
        this._startSelectedLevel();
      }
    }

    _handleKeyUp(event) {
      const keys = this.stateManager.state.keys;
      if (event.code === 'KeyW' || event.code === 'ArrowUp') keys.up = false;
      if (event.code === 'KeyS' || event.code === 'ArrowDown') keys.down = false;
      if (event.code === 'KeyA' || event.code === 'ArrowLeft') keys.left = false;
      if (event.code === 'KeyD' || event.code === 'ArrowRight') keys.right = false;
    }

    _handlePointerDown(event) {
      if (this.audio) this.audio.unlock();
      const coords = this.viewport.toLogicalCoords(event.clientX, event.clientY);
      this.stateManager.setPointer(coords.x, coords.y, true);
      if (this.stateManager.state.phase !== PHASES.PLAYING) {
        return;
      }

      // Check if user clicked on a door
      if (LEVEL.DOORS) {
        for (const door of LEVEL.DOORS) {
          const pad = 10;
          if (
            coords.x >= door.x - pad &&
            coords.x <= door.x + door.w + pad &&
            coords.y >= door.y - pad &&
            coords.y <= door.y + door.h + pad
          ) {
            this.stateManager.toggleDoor(door.id);
            return;
          }
        }
      }

      // Check if user clicked on a specific wall switch
      for (const sw of LEVEL.SWITCHES) {
        const dx = coords.x - sw.x;
        const dy = coords.y - sw.y;
        if (dx * dx + dy * dy <= 28 * 28) {
          this.stateManager.toggleLight(sw.lightId);
          return;
        }
      }

      // Or directly on a light fixture
      for (const light of LEVEL.LIGHTS) {
        const dx = coords.x - light.x;
        const dy = coords.y - light.y;
        if (dx * dx + dy * dy <= 34 * 34) {
          this.stateManager.toggleLight(light.id);
          return;
        }
      }
    }

    _handlePointerMove(event) {
      const coords = this.viewport.toLogicalCoords(event.clientX, event.clientY);
      this.stateManager.setPointer(coords.x, coords.y, true);
    }

    _handlePointerLeave() {
      this.stateManager.setPointer(0, 0, false);
    }

    _showToast(message, type) {
      if (!this.ui.toast) return;
      this.ui.toast.textContent = message;
      this.ui.toast.className = `hud-toast ${type === 'alert' ? 'toast-alert' : 'toast-hide'}`;
      this._toastTimer = 2.2;
    }

    _syncUI(state) {
      const phaseLabel = state.phase.replace('_', ' ');
      this.ui.phase.textContent = phaseLabel;
      const onCount = this.stateManager.getLightsOnCount();
      this.ui.light.textContent = `${onCount}/${LEVEL.LIGHTS.length}`;
      if (this.ui.time) {
        this.ui.time.textContent = `${Math.max(0, Math.ceil(state.timeRemaining))}s`;
        this.ui.time.style.color = state.timeRemaining <= 15 ? '#f87171' : '#f8fafc';
      }
      if (this.ui.stealth) {
        this.ui.stealth.textContent = state.player.isHidden ? 'HIDDEN' : 'Visible';
        this.ui.stealth.style.color = state.player.isHidden ? '#5eead4' : '#fde047';
      }
      if (this.ui.objective) {
        const obj = state.objectives;
        const doneCount = obj
          ? (obj.switchedLight ? 1 : 0) + (obj.usedHidingZone ? 1 : 0) + (obj.reachedExit ? 1 : 0)
          : state.objectiveDone ? 1 : 0;
        this.ui.objective.textContent = `${doneCount}/3`;
      }
      this.ui.score.textContent = String(state.score);
      this.ui.level.textContent = String(state.level);
      this.ui.finalScore.textContent = String(state.score);
      if (this.ui.levelCompleteScore) this.ui.levelCompleteScore.textContent = String(state.score);
      if (this.ui.victoryScore) this.ui.victoryScore.textContent = String(state.score);

      const canPause = state.phase === PHASES.PLAYING || state.phase === PHASES.PAUSED;
      this.ui.btnPause.disabled = !canPause;
      this.ui.btnPause.textContent = state.phase === PHASES.PAUSED ? 'Resume' : 'Pause';

      const inMenu = state.phase === PHASES.MENU;
      this.ui.overlayMenu.classList.toggle('hidden', !(inMenu && this.menuScreen === 'main'));
      this.ui.overlayLevels.classList.toggle('hidden', !(inMenu && this.menuScreen === 'levels'));
      this.ui.overlayHowto.classList.toggle('hidden', !(inMenu && this.menuScreen === 'howto'));
      this.ui.overlayPaused.classList.toggle('hidden', state.phase !== PHASES.PAUSED);
      if (this.ui.overlayLevelComplete) {
        this.ui.overlayLevelComplete.classList.toggle('hidden', state.phase !== PHASES.LEVEL_COMPLETE);
      }
      this.ui.overlayGameover.classList.toggle('hidden', state.phase !== PHASES.GAME_OVER);
      if (this.ui.overlayVictory) {
        this.ui.overlayVictory.classList.toggle('hidden', state.phase !== PHASES.VICTORY);
      }
    }

    _loop(timestamp) {
      if (!this._loopRunning) {
        return;
      }
      const dt = this.stateManager.updateFrameTiming(timestamp);
      this._update(dt);
      this._render();
      this.rafId = window.requestAnimationFrame(this._loop);
    }

    _hasLineOfSight(x1, y1, x2, y2) {
      const state = this.stateManager.state;
      for (const wall of LEVEL.WALLS) {
        if (segmentIntersectsRect(x1, y1, x2, y2, wall)) return false;
      }
      if (LEVEL.DOORS) {
        for (const door of LEVEL.DOORS) {
          const ds = state.doorStates[door.id];
          if (ds && !ds.isOpen && segmentIntersectsRect(x1, y1, x2, y2, door)) {
            return false;
          }
        }
      }
      // Tall furniture, storage boxes, and pillars also provide cover
      for (const item of LEVEL.FURNITURE) {
        if (item.cover && segmentIntersectsRect(x1, y1, x2, y2, item)) {
          return false;
        }
      }
      return true;
    }

    _collidesWorld(x, y, r) {
      const state = this.stateManager.state;
      for (const wall of LEVEL.WALLS) {
        if (circleIntersectsRect(x, y, r, wall)) return true;
      }
      for (const item of LEVEL.FURNITURE) {
        if (item.solid && circleIntersectsRect(x, y, r, item)) return true;
      }
      if (LEVEL.DOORS) {
        for (const door of LEVEL.DOORS) {
          const ds = state.doorStates[door.id];
          if (ds && !ds.isOpen && circleIntersectsRect(x, y, r, door)) {
            return true;
          }
        }
      }
      return false;
    }

    _update(dt) {
      const state = this.stateManager.state;

      // Animated dust motes
      for (const m of this.motes) {
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (m.x < 0) m.x = LEVEL.WORLD.width;
        if (m.x > LEVEL.WORLD.width) m.x = 0;
        if (m.y < 0) m.y = LEVEL.WORLD.height;
      }

      // Smooth light blend transitions + temporary dark-zone auto-restore timer
      const t = performance.now() * 0.0018;
      let restoredAny = false;
      for (let i = 0; i < LEVEL.LIGHTS.length; i++) {
        const light = LEVEL.LIGHTS[i];
        const ls = state.lightStates[light.id];
        if (!ls) continue;
        if (state.phase === PHASES.MENU) {
          const wave = 0.5 + 0.5 * Math.sin(t + i * 1.4);
          ls.blend = light.isOn ? 0.55 + 0.45 * wave : 0.15 + 0.25 * wave;
        } else {
          if (state.phase === PHASES.PLAYING && !ls.isOn && ls.autoRestoreTimer > 0) {
            ls.autoRestoreTimer -= dt;
            if (ls.autoRestoreTimer <= 0) {
              ls.autoRestoreTimer = 0;
              ls.isOn = true;
              ls.blend = 1;
              restoredAny = true;
            }
          }
          const target = ls.isOn ? 1 : 0;
          ls.blend += (target - ls.blend) * Math.min(1, 9 * dt);
        }
      }
      if (restoredAny) {
        state.isLightOn = this.stateManager.getLightsOnCount() > 0;
        this._syncUI(state);
      }

      if (state.phase !== PHASES.PLAYING) {
        return;
      }

      // Tick toast feedback banner
      if (this._toastTimer > 0) {
        this._toastTimer -= dt;
        if (this._toastTimer <= 0 && this.ui.toast) {
          this.ui.toast.classList.add('hidden');
        }
      }

      // Level countdown timer
      if (state.timeRemaining > 0) {
        const prevSec = Math.ceil(state.timeRemaining);
        state.timeRemaining = Math.max(0, state.timeRemaining - dt);
        if (Math.ceil(state.timeRemaining) !== prevSec) {
          this._syncUI(state);
        }
        if (state.timeRemaining <= 0) {
          this._clearMovementKeys();
          this.stateManager.endGame();
          return;
        }
      }

      // Player smooth movement with acceleration & damping
      const p = state.player;
      let mx = 0;
      let my = 0;
      if (state.keys.up) my -= 1;
      if (state.keys.down) my += 1;
      if (state.keys.left) mx -= 1;
      if (state.keys.right) mx += 1;

      if (mx !== 0 || my !== 0) {
        const len = Math.hypot(mx, my);
        mx /= len;
        my /= len;
      }

      const targetVx = mx * p.speed;
      const targetVy = my * p.speed;
      const accel = mx !== 0 || my !== 0 ? 14 : 16;
      const blendFactor = Math.min(1, accel * dt);
      p.vx += (targetVx - p.vx) * blendFactor;
      p.vy += (targetVy - p.vy) * blendFactor;

      if (Math.hypot(p.vx, p.vy) < 4) {
        p.vx = 0;
        p.vy = 0;
      }

      const speedNow = Math.hypot(p.vx, p.vy);
      p.isMoving = speedNow > 8;

      if (speedNow > 0) {
        const nextX = p.x + p.vx * dt;
        const nextY = p.y + p.vy * dt;

        if (!this._collidesWorld(nextX, p.y, p.radius)) {
          p.x = nextX;
        } else {
          p.vx = 0;
        }
        if (!this._collidesWorld(p.x, nextY, p.radius)) {
          p.y = nextY;
        } else {
          p.vy = 0;
        }
        p.walkPhase += dt * (speedNow / 18);
        this._playerStepTimer -= dt;
        if (this._playerStepTimer <= 0) {
          this._playerStepTimer = 0.34;
          if (this.audio) this.audio.playPlayerStep();
          this._emitNoise(p.x, p.y, 82);
        }
      } else {
        this._playerStepTimer = 0.08;
      }

      // Update expanding noise ripples
      for (let i = this.noiseRipples.length - 1; i >= 0; i--) {
        const nr = this.noiseRipples[i];
        nr.r += (nr.maxR - nr.r) * Math.min(1, 5.5 * dt) + 28 * dt;
        nr.alpha -= dt * 1.1;
        if (nr.alpha <= 0 || nr.r >= nr.maxR) {
          this.noiseRipples.splice(i, 1);
        }
      }

      // Periodic guard footsteps
      this._guardStepTimer -= dt;
      if (this._guardStepTimer <= 0) {
        this._guardStepTimer = 0.55;
        if (this.audio) this.audio.playGuardStep();
      }

      if (p.isMoving) {
        const targetAngle = Math.atan2(p.vy, p.vx);
        let diff = targetAngle - p.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        p.angle += diff * Math.min(1, 12 * dt);
      } else if (state.input.isPointerInside) {
        p.angle = Math.atan2(state.input.pointerY - p.y, state.input.pointerX - p.x);
      }

      // Track closest switch within interaction radius
      let closestId = null;
      let closestDist = 48;
      for (const sw of LEVEL.SWITCHES) {
        const d = Math.hypot(p.x - sw.x, p.y - sw.y);
        if (d < closestDist) {
          closestDist = d;
          closestId = sw.lightId;
        }
      }
      state.nearbySwitchId = closestId;

      // Track closest door within interaction radius
      let closestDoorId = null;
      let closestDoorDist = 52;
      if (LEVEL.DOORS) {
        for (const door of LEVEL.DOORS) {
          const cx = door.x + door.w / 2;
          const cy = door.y + door.h / 2;
          const d = Math.hypot(p.x - cx, p.y - cy);
          if (d < closestDoorDist) {
            closestDoorDist = d;
            closestDoorId = door.id;
          }
        }
      }
      state.nearbyDoorId = closestDoorId;

      // Update dynamic security light hazards on Levels 2 & 3
      const hazActive = state.level >= 2;
      if (hazActive) {
        for (const h of this.hazards) {
          if (h.kind === 'rotating') {
            h.angle += h.speed * dt * (state.level >= 3 ? 1.25 : 1);
          } else if (h.kind === 'moving') {
            h.phase += h.speed * dt * (state.level >= 3 ? 1.25 : 1);
            h.x = h.baseX + Math.sin(h.phase) * h.ampX;
          }
        }
      }

      // Compute player stealth visibility using distance, intensity, dark zones, and wall/door occlusion
      let exposure = 0;
      for (const light of LEVEL.LIGHTS) {
        const ls = state.lightStates[light.id];
        if (!ls || !ls.isOn || ls.blend <= 0.1) continue;
        const dist = Math.hypot(p.x - light.x, p.y - light.y);
        if (dist >= light.radius) continue;
        if (!this._hasLineOfSight(light.x, light.y, p.x, p.y)) continue;
        const falloff = 1 - dist / light.radius;
        exposure += falloff * falloff * light.intensity * ls.blend;
      }
      // Security hazard beams also illuminate the player
      if (hazActive) {
        for (const h of this.hazards) {
          if (h.kind === 'rotating') {
            const dx = p.x - h.x;
            const dy = p.y - h.y;
            const d = Math.hypot(dx, dy);
            if (d <= h.range) {
              let diff = Math.atan2(dy, dx) - h.angle;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              if (Math.abs(diff) <= h.fov / 2 && this._hasLineOfSight(h.x, h.y, p.x, p.y)) {
                exposure = Math.max(exposure, 0.78);
              }
            }
          } else if (h.kind === 'moving') {
            const d = Math.hypot(p.x - h.x, p.y - h.y);
            if (d <= h.radius) {
              exposure = Math.max(exposure, 0.85);
            }
          }
        }
      }
      if (LEVEL.DARK_ZONES) {
        for (const dz of LEVEL.DARK_ZONES) {
          const ls = state.lightStates[dz.lightId];
          const isDark = !ls || !ls.isOn;
          if (
            isDark &&
            p.x >= dz.x &&
            p.x <= dz.x + dz.w &&
            p.y >= dz.y &&
            p.y <= dz.y + dz.h
          ) {
            exposure *= 0.25;
            break;
          }
        }
      }
      p.visibility = Math.max(0, Math.min(1, exposure));
      const nextHidden = p.visibility < 0.22;
      if (nextHidden !== p.isHidden) {
        p.isHidden = nextHidden;
        if (p.isHidden && state.objectives && !state.objectives.usedHidingZone) {
          state.objectives.usedHidingZone = true;
          this._showToast('Objective 2/3: Concealed in dark zone!', 'hide');
        }
        this._syncUI(state);
      }

      // Update patrolling enemy guards & stealth detection
      this._updateGuards(dt);

      // Check Vault artifact objective to trigger LEVEL_COMPLETE / VICTORY
      const art = LEVEL.ARTIFACT;
      if (Math.hypot(p.x - art.x, p.y - art.y) < p.radius + art.radius + 14) {
        state.objectiveDone = true;
        if (state.objectives) state.objectives.reachedExit = true;
        this._syncUI(state);
        if (this.selectedLevel >= 3) {
          if (this.audio) this.audio.playVictory();
          this.stateManager.victory();
        } else {
          if (this.audio) this.audio.playLevelComplete();
          this.stateManager.completeLevel();
        }
      }
    }

    _drawFloor(ctx, room) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(room.x, room.y, room.w, room.h);
      ctx.clip();

      if (room.floor === 'wood') {
        ctx.fillStyle = '#2d241c';
        ctx.fillRect(room.x, room.y, room.w, room.h);
        ctx.strokeStyle = 'rgba(255, 220, 180, 0.06)';
        ctx.lineWidth = 1;
        for (let y = room.y; y < room.y + room.h; y += 22) {
          ctx.beginPath();
          ctx.moveTo(room.x, y);
          ctx.lineTo(room.x + room.w, y);
          ctx.stroke();
        }
      } else if (room.floor === 'carpet') {
        ctx.fillStyle = '#202634';
        ctx.fillRect(room.x, room.y, room.w, room.h);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
        for (let x = room.x; x < room.x + room.w; x += 24) {
          for (let y = room.y; y < room.y + room.h; y += 24) {
            ctx.fillRect(x, y, 2, 2);
          }
        }
      } else if (room.floor === 'tile') {
        ctx.fillStyle = '#1f2937';
        ctx.fillRect(room.x, room.y, room.w, room.h);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
        ctx.lineWidth = 1;
        for (let x = room.x; x < room.x + room.w; x += 40) {
          ctx.beginPath();
          ctx.moveTo(x, room.y);
          ctx.lineTo(x, room.y + room.h);
          ctx.stroke();
        }
        for (let y = room.y; y < room.y + room.h; y += 32) {
          ctx.beginPath();
          ctx.moveTo(room.x, y);
          ctx.lineTo(room.x + room.w, y);
          ctx.stroke();
        }
      } else if (room.floor === 'checker') {
        const size = 24;
        for (let x = room.x; x < room.x + room.w; x += size) {
          for (let y = room.y; y < room.y + room.h; y += size) {
            const alt = (((x - room.x) / size) + ((y - room.y) / size)) % 2 === 0;
            ctx.fillStyle = alt ? '#283241' : '#1e2530';
            ctx.fillRect(x, y, size, size);
          }
        }
      } else {
        ctx.fillStyle = '#1a202c';
        ctx.fillRect(room.x, room.y, room.w, room.h);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
        for (let x = room.x; x < room.x + room.w; x += 48) {
          ctx.beginPath();
          ctx.moveTo(x, room.y);
          ctx.lineTo(x, room.y + room.h);
          ctx.stroke();
        }
      }

      // Subtle room label
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(203, 213, 225, 0.3)';
      ctx.textAlign = 'left';
      ctx.fillText(room.name.toUpperCase(), room.x + 12, room.y + 18);

      ctx.restore();
    }

    _drawFurniture(ctx, item) {
      ctx.save();

      // Grounded drop shadow for top-down depth
      if (item.solid) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
        ctx.beginPath();
        ctx.roundRect(item.x + 4, item.y + 5, item.w, item.h, 6);
        ctx.fill();
      }

      if (item.type === 'plant') {
        const cx = item.x + item.w / 2;
        const cy = item.y + item.h / 2;
        ctx.fillStyle = '#6b4c35';
        ctx.beginPath();
        ctx.arc(cx, cy, item.w * 0.34, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1f6f50';
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          ctx.beginPath();
          ctx.ellipse(cx + Math.cos(a) * 10, cy + Math.sin(a) * 10, 9, 5, a, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (item.type === 'rug') {
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.roundRect(item.x, item.y, item.w, item.h, 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.25)';
        ctx.lineWidth = 2;
        ctx.strokeRect(item.x + 8, item.y + 8, item.w - 16, item.h - 16);
      } else if (item.type === 'sofa') {
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.roundRect(item.x, item.y, item.w, item.h, 8);
        ctx.fill();
        ctx.fillStyle = '#2c394d';
        ctx.fillRect(item.x + 6, item.y + 6, item.w - 12, 14);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(item.x + 1, item.y + 1, item.w - 2, item.h - 2);
      } else if (item.type === 'bookshelf') {
        ctx.fillStyle = item.color;
        ctx.fillRect(item.x, item.y, item.w, item.h);
        const bookColors = ['#b91c1c', '#1d4ed8', '#15803d', '#b45309', '#6d28d9'];
        for (let y = item.y + 10, i = 0; y < item.y + item.h - 14; y += 16, i++) {
          ctx.fillStyle = bookColors[i % bookColors.length];
          ctx.fillRect(item.x + 6, y, item.w - 12, 10);
        }
      } else if (item.type === 'pillar') {
        ctx.fillStyle = item.color;
        ctx.fillRect(item.x, item.y, item.w, item.h);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(item.x + 4, item.y + 4, item.w - 8, item.h - 8);
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(item.x + 0.5, item.y + 0.5, item.w - 1, item.h - 1);
      } else if (item.type === 'crate') {
        ctx.fillStyle = item.color;
        ctx.fillRect(item.x, item.y, item.w, item.h);
        ctx.strokeStyle = '#3f2e1f';
        ctx.lineWidth = 2;
        ctx.strokeRect(item.x + 1, item.y + 1, item.w - 2, item.h - 2);
        // Cross brace detail
        ctx.beginPath();
        ctx.moveTo(item.x + 4, item.y + 4);
        ctx.lineTo(item.x + item.w - 4, item.y + item.h - 4);
        ctx.moveTo(item.x + item.w - 4, item.y + 4);
        ctx.lineTo(item.x + 4, item.y + item.h - 4);
        ctx.stroke();
      } else {
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.roundRect(item.x, item.y, item.w, item.h, 5);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      ctx.restore();
    }

    _drawLighting(ctx) {
      const lctx = this.lightCtx;
      const w = LEVEL.WORLD.width;
      const h = LEVEL.WORLD.height;
      const state = this.stateManager.state;

      lctx.save();
      lctx.globalCompositeOperation = 'source-over';
      // Ambient stealth darkness (kept translucent so floor plan stays readable)
      lctx.fillStyle = 'rgba(6, 10, 22, 0.72)';
      lctx.fillRect(0, 0, w, h);

      // Extra shadow in dark zones when their controlling light is OFF
      if (LEVEL.DARK_ZONES) {
        for (const dz of LEVEL.DARK_ZONES) {
          const ls = state.lightStates[dz.lightId];
          const offAmount = ls ? 1 - ls.blend : 1;
          if (offAmount <= 0.05) continue;
          lctx.fillStyle = `rgba(2, 4, 12, ${0.42 * offAmount})`;
          lctx.fillRect(dz.x, dz.y, dz.w, dz.h);
        }
      }

      // Cut out lights
      lctx.globalCompositeOperation = 'destination-out';

      // Cool moonlight from windows
      for (const win of LEVEL.WINDOWS) {
        const mx = win.x + win.w / 2;
        const my = win.y + 16;
        const grad = lctx.createRadialGradient(mx, my, 8, mx, my + 48, 120);
        grad.addColorStop(0, 'rgba(0, 0, 0, 0.45)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        lctx.fillStyle = grad;
        lctx.beginPath();
        lctx.arc(mx, my + 40, 120, 0, Math.PI * 2);
        lctx.fill();
      }

      // Soft player vision halo
      const p = state.player;
      const pGrad = lctx.createRadialGradient(p.x, p.y, 14, p.x, p.y, 110);
      pGrad.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
      pGrad.addColorStop(0.6, 'rgba(0, 0, 0, 0.35)');
      pGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      lctx.fillStyle = pGrad;
      lctx.beginPath();
      lctx.arc(p.x, p.y, 110, 0, Math.PI * 2);
      lctx.fill();

      // Switchable room lights
      for (const light of LEVEL.LIGHTS) {
        const ls = state.lightStates[light.id];
        if (!ls || ls.blend <= 0.01) continue;
        const r = light.radius * (0.85 + 0.15 * ls.blend);
        const grad = lctx.createRadialGradient(light.x, light.y, 10, light.x, light.y, r);
        grad.addColorStop(0, `rgba(0, 0, 0, ${0.98 * ls.blend})`);
        grad.addColorStop(0.55, `rgba(0, 0, 0, ${0.65 * ls.blend})`);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        lctx.fillStyle = grad;
        lctx.beginPath();
        lctx.arc(light.x, light.y, r, 0, Math.PI * 2);
        lctx.fill();
      }
      lctx.restore();

      // Apply darkness mask
      ctx.drawImage(this.lightCanvas, 0, 0);

      // Additive warm/cool color tint on active lights
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const light of LEVEL.LIGHTS) {
        const ls = state.lightStates[light.id];
        if (!ls || ls.blend <= 0.01) continue;
        const [cr, cg, cb] = light.color;
        const grad = ctx.createRadialGradient(light.x, light.y, 6, light.x, light.y, light.radius);
        grad.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${0.28 * light.intensity * ls.blend})`);
        grad.addColorStop(0.5, `rgba(${cr}, ${cg}, ${cb}, ${0.1 * light.intensity * ls.blend})`);
        grad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(light.x, light.y, light.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawInteractiveObjects(ctx) {
      const state = this.stateManager.state;
      const pulse = 0.65 + 0.35 * Math.sin(performance.now() * 0.005);

      // Vault artifact
      const art = LEVEL.ARTIFACT;
      ctx.save();
      ctx.shadowColor = '#2dd4bf';
      ctx.shadowBlur = 14 * pulse;
      ctx.fillStyle = '#5eead4';
      ctx.beginPath();
      ctx.arc(art.x, art.y, art.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ccfbf1';
      ctx.stroke();
      ctx.restore();

      // Light fixtures rendered by type (ceiling, floor, spot)
      for (const light of LEVEL.LIGHTS) {
        const ls = state.lightStates[light.id];
        const isOn = ls && ls.isOn;
        ctx.save();
        if (light.kind === 'ceiling') {
          // Overhead ceiling fixture with canopy ring
          ctx.beginPath();
          ctx.arc(light.x, light.y, 11, 0, Math.PI * 2);
          ctx.fillStyle = isOn ? 'rgba(254, 240, 138, 0.35)' : 'rgba(51, 65, 85, 0.5)';
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = isOn ? '#fde047' : '#64748b';
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(light.x, light.y, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = isOn ? '#fef9c3' : '#1e293b';
          ctx.fill();
        } else if (light.kind === 'floor') {
          // Standing floor lamp shade + pole base
          ctx.beginPath();
          ctx.arc(light.x, light.y, 9, 0, Math.PI * 2);
          ctx.fillStyle = isOn ? '#fde047' : '#334155';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = isOn ? '#f59e0b' : '#64748b';
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(light.x, light.y, 3, 0, Math.PI * 2);
          ctx.fillStyle = isOn ? '#fffbeb' : '#0f172a';
          ctx.fill();
        } else {
          // Focused spotlight housing
          ctx.beginPath();
          ctx.arc(light.x, light.y, 8, 0, Math.PI * 2);
          ctx.fillStyle = isOn ? '#5eead4' : '#1e293b';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = isOn ? '#ccfbf1' : '#475569';
          ctx.stroke();
        }
        ctx.restore();
      }

      // Interactive wall switches (always clearly visible above darkness)
      for (const sw of LEVEL.SWITCHES) {
        const ls = state.lightStates[sw.lightId];
        const isOn = ls && ls.isOn;
        const isNear = state.nearbySwitchId === sw.lightId && state.phase === PHASES.PLAYING;

        ctx.save();
        if (isNear) {
          ctx.strokeStyle = `rgba(250, 204, 21, ${0.5 + 0.5 * pulse})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(sw.x, sw.y, 17, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = isOn ? '#facc15' : '#94a3b8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(sw.x - 9, sw.y - 9, 18, 18, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isOn ? '#fde047' : '#475569';
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, 3.5, 0, Math.PI * 2);
        ctx.fill();

        if (isNear) {
          ctx.font = '700 11px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#fef08a';
          ctx.fillText(isOn ? '[E] Turn OFF' : '[E] Turn ON', sw.x, sw.y - 22);
        }

        // Countdown ring when light is temporarily OFF for hiding
        if (!isOn && ls && ls.autoRestoreTimer > 0) {
          const frac = Math.max(0, Math.min(1, ls.autoRestoreTimer / TEMP_DARK_DURATION));
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(sw.x, sw.y, 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
          ctx.stroke();

          ctx.font = '700 9px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#bae6fd';
          ctx.fillText(`${Math.ceil(ls.autoRestoreTimer)}s`, sw.x, sw.y + 22);
        }
        ctx.restore();
      }
    }

    _updateGuards(dt) {
      const state = this.stateManager.state;
      const p = state.player;
      const guards = state.guardStates || [];

      for (const g of guards) {
        // Ignore the player when properly concealed in dark zones
        let sees = false;
        if (!p.isHidden) {
          const px = p.x - g.x;
          const py = p.y - g.y;
          const pDist = Math.hypot(px, py);
          if (pDist <= g.visionRange) {
            const angleToPlayer = Math.atan2(py, px);
            let aDiff = angleToPlayer - g.angle;
            while (aDiff > Math.PI) aDiff -= Math.PI * 2;
            while (aDiff < -Math.PI) aDiff += Math.PI * 2;
            if (Math.abs(aDiff) <= g.visionFov / 2 && this._hasLineOfSight(g.x, g.y, p.x, p.y)) {
              sees = true;
            }
          }
        }

        g.seesPlayer = sees;

        // AI State Transitions: PATROL -> SUSPICIOUS -> ALERT -> SEARCHING -> PATROL
        const prevAi = g.aiState;
        if (sees) {
          g.investigateTarget = { x: p.x, y: p.y };
          g.searchTimer = 0;
          g.alert = Math.min(1, g.alert + dt * 1.4);
          g.aiState = g.alert >= 0.35 ? 'ALERT' : 'SUSPICIOUS';
          if (prevAi !== 'ALERT' && g.aiState === 'ALERT') {
            if (this.audio) this.audio.playAlert(true);
            this._showToast('DETECTED BY GUARD!', 'alert');
          } else if (prevAi === 'PATROL' && g.aiState === 'SUSPICIOUS' && this.audio) {
            this.audio.playAlert(false);
          }
          if (g.alert >= 1) {
            this._clearMovementKeys();
            if (this.audio) this.audio.playGameOver();
            this.stateManager.endGame();
            return;
          }
        } else {
          g.alert = Math.max(0, g.alert - dt * 0.65);
          if (g.aiState === 'ALERT') {
            g.aiState = 'SEARCHING';
            g.searchTimer = 3.2;
          } else if (g.aiState === 'SUSPICIOUS' && !g.investigateTarget) {
            g.aiState = 'SEARCHING';
            g.searchTimer = 2.4;
          }
        }

        // Movement & facing based on current AI state
        if (g.aiState === 'ALERT' && g.investigateTarget) {
          this._moveGuardToward(g, g.investigateTarget.x, g.investigateTarget.y, g.speed * 1.25, dt);
        } else if (g.aiState === 'SUSPICIOUS' && g.investigateTarget) {
          const d = this._moveGuardToward(g, g.investigateTarget.x, g.investigateTarget.y, g.speed * 0.9, dt);
          if (d < 10) {
            g.investigateTarget = null;
            g.aiState = 'SEARCHING';
            g.searchTimer = 2.6;
          }
        } else if (g.aiState === 'SEARCHING') {
          g.searchTimer -= dt;
          // Sweep left and right looking for the player
          g.angle += Math.sin(g.searchTimer * 3.8) * 2.1 * dt;
          if (g.searchTimer <= 0) {
            g.aiState = 'PATROL';
            g.investigateTarget = null;
          }
        } else {
          const target = g.path[g.waypointIndex];
          const d = this._moveGuardToward(g, target.x, target.y, g.speed, dt);
          if (d < 4) {
            g.waypointIndex = (g.waypointIndex + 1) % g.path.length;
          }
        }
      }
    }

    _moveGuardToward(g, tx, ty, speed, dt) {
      const dx = tx - g.x;
      const dy = ty - g.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.5) {
        const step = Math.min(dist, speed * dt);
        const nx = g.x + (dx / dist) * step;
        const ny = g.y + (dy / dist) * step;
        if (!this._collidesWorld(nx, g.y, 12)) g.x = nx;
        if (!this._collidesWorld(g.x, ny, 12)) g.y = ny;

        const desiredAngle = Math.atan2(dy, dx);
        let diff = desiredAngle - g.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        g.angle += diff * Math.min(1, 8 * dt);
      }
      return dist;
    }

    _drawGuards(ctx) {
      const guards = this.stateManager.state.guardStates || [];
      for (const g of guards) {
        ctx.save();
        // Vision cone colored by AI state
        ctx.translate(g.x, g.y);
        ctx.rotate(g.angle);
        const coneGrad = ctx.createRadialGradient(0, 0, 8, 0, 0, g.visionRange);
        if (g.aiState === 'ALERT') {
          coneGrad.addColorStop(0, 'rgba(239, 68, 68, 0.48)');
          coneGrad.addColorStop(1, 'rgba(239, 68, 68, 0.02)');
        } else if (g.aiState === 'SUSPICIOUS') {
          coneGrad.addColorStop(0, 'rgba(249, 115, 22, 0.42)');
          coneGrad.addColorStop(1, 'rgba(249, 115, 22, 0.02)');
        } else if (g.aiState === 'SEARCHING') {
          coneGrad.addColorStop(0, 'rgba(234, 179, 8, 0.36)');
          coneGrad.addColorStop(1, 'rgba(234, 179, 8, 0.02)');
        } else {
          coneGrad.addColorStop(0, 'rgba(251, 191, 36, 0.25)');
          coneGrad.addColorStop(1, 'rgba(251, 191, 36, 0.01)');
        }
        ctx.fillStyle = coneGrad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, g.visionRange, -g.visionFov / 2, g.visionFov / 2);
        ctx.closePath();
        ctx.fill();

        // Guard body
        const ringColor =
          g.aiState === 'ALERT'
            ? '#ef4444'
            : g.aiState === 'SUSPICIOUS'
              ? '#f97316'
              : g.aiState === 'SEARCHING'
                ? '#eab308'
                : '#f59e0b';
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = ringColor;
        ctx.stroke();

        // Guard visor
        ctx.fillStyle = g.aiState === 'ALERT' ? '#fca5a5' : '#fde047';
        ctx.beginPath();
        ctx.roundRect(4, -4, 4, 8, 2);
        ctx.fill();
        ctx.restore();

        // AI status badge above guard
        if (g.aiState !== 'PATROL') {
          ctx.save();
          ctx.font = '900 13px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle =
            g.aiState === 'ALERT'
              ? '#f87171'
              : g.aiState === 'SUSPICIOUS'
                ? '#fb923c'
                : '#fde047';
          const symbol = g.aiState === 'ALERT' ? '!' : g.aiState === 'SEARCHING' ? '??' : '?';
          ctx.fillText(symbol, g.x, g.y - 18);
          ctx.restore();
        }
      }
    }

    _drawHazards(ctx) {
      for (const h of this.hazards) {
        ctx.save();
        if (h.kind === 'rotating') {
          ctx.translate(h.x, h.y);
          ctx.rotate(h.angle);
          const grad = ctx.createRadialGradient(0, 0, 6, 0, 0, h.range);
          grad.addColorStop(0, 'rgba(244, 63, 94, 0.45)');
          grad.addColorStop(0.6, 'rgba(251, 113, 133, 0.18)');
          grad.addColorStop(1, 'rgba(244, 63, 94, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, h.range, -h.fov / 2, h.fov / 2);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = '#f43f5e';
          ctx.beginPath();
          ctx.arc(0, 0, 5, 0, Math.PI * 2);
          ctx.fill();
        } else if (h.kind === 'moving') {
          const grad = ctx.createRadialGradient(h.x, h.y, 4, h.x, h.y, h.radius);
          grad.addColorStop(0, 'rgba(251, 191, 36, 0.48)');
          grad.addColorStop(0.65, 'rgba(251, 191, 36, 0.18)');
          grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }
    }

    _drawDoors(ctx) {
      if (!LEVEL.DOORS) return;
      const state = this.stateManager.state;
      for (const door of LEVEL.DOORS) {
        const ds = state.doorStates[door.id];
        const isOpen = ds && ds.isOpen;
        const isNear = state.nearbyDoorId === door.id && state.phase === PHASES.PLAYING;

        ctx.save();
        if (!isOpen) {
          // Solid closed door
          ctx.fillStyle = '#78350f';
          ctx.fillRect(door.x, door.y, door.w, door.h);
          ctx.strokeStyle = isNear ? '#facc15' : '#f59e0b';
          ctx.lineWidth = isNear ? 2.5 : 1.5;
          ctx.strokeRect(door.x + 0.5, door.y + 0.5, door.w - 1, door.h - 1);
        } else {
          // Open doorway threshold indicator
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(door.x + 1, door.y + 1, door.w - 2, door.h - 2);
          ctx.setLineDash([]);
        }

        if (isNear) {
          const cx = door.x + door.w / 2;
          const cy = door.y + door.h / 2;
          ctx.font = '700 10px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#fef08a';
          ctx.fillText(isOpen ? '[E] Close' : '[E] Open', cx, cy - 14);
        }
        ctx.restore();
      }
    }

    _drawPlayer(ctx) {
      const p = this.stateManager.state.player;
      const swing = p.isMoving ? Math.sin(p.walkPhase) : 0;
      const bob = p.isMoving ? Math.abs(Math.cos(p.walkPhase)) * 1.4 : 0;

      ctx.save();
      ctx.globalAlpha = p.isHidden ? 0.55 : 1;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);

      // Subtle grounded shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.arc(2, 3, p.radius + 1, 0, Math.PI * 2);
      ctx.fill();

      // Animated feet stride
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(-2 + swing * 6, -6, 5, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(-2 - swing * 6, 6, 5, 3, 0, 0, Math.PI * 2);
      ctx.fill();

      // Animated shoulders / arms
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.ellipse(swing * -3.5, -10, 6, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(swing * 3.5, 10, 6, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Torso / cloak
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(0, 0, p.radius - 1, p.radius - 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#38bdf8';
      ctx.stroke();

      // Head with subtle walk bob
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(1 + bob, 0, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#e0f2fe';
      ctx.stroke();

      // Visor / facing indicator
      ctx.fillStyle = p.isHidden ? '#5eead4' : '#f8fafc';
      ctx.beginPath();
      ctx.roundRect(5 + bob, -3.5, 3.5, 7, 2);
      ctx.fill();
      ctx.restore();

      if (p.isHidden && this.stateManager.state.phase === PHASES.PLAYING) {
        ctx.save();
        ctx.font = '700 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#5eead4';
        ctx.fillText('HIDDEN', p.x, p.y - p.radius - 8);
        ctx.restore();
      }
    }

    _render() {
      const ctx = this.viewport.ctx;
      const width = this.viewport.logicalWidth;
      const height = this.viewport.logicalHeight;

      this.viewport.applyTransform();

      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, width, height);

      // Rooms & floors
      for (const room of LEVEL.ROOMS) {
        this._drawFloor(ctx, room);
      }

      // Furniture
      for (const item of LEVEL.FURNITURE) {
        this._drawFurniture(ctx, item);
      }

      // Walls
      for (const wall of LEVEL.WALLS) {
        ctx.fillStyle = '#111827';
        ctx.fillRect(wall.x, wall.y, wall.w, wall.h);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(wall.x + 0.5, wall.y + 0.5, wall.w - 1, wall.h - 1);
      }

      // Doors (closed doors block movement)
      this._drawDoors(ctx);

      // Moonlight windows
      for (const win of LEVEL.WINDOWS) {
        ctx.fillStyle = '#7dd3fc';
        ctx.fillRect(win.x, win.y, win.w, win.h);
      }

      // Draw temporary hiding zones around any light that is currently OFF
      for (const light of LEVEL.LIGHTS) {
        const ls = state.lightStates[light.id];
        if (!ls || ls.isOn) continue;
        ctx.save();
        ctx.strokeStyle = 'rgba(94, 234, 212, 0.42)';
        ctx.fillStyle = 'rgba(13, 148, 136, 0.1)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(light.x, light.y, light.radius * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        // Display countdown directly inside the temporary hiding area
        if (ls.autoRestoreTimer > 0) {
          const secs = Math.ceil(ls.autoRestoreTimer);
          const frac = Math.max(0, Math.min(1, ls.autoRestoreTimer / TEMP_DARK_DURATION));
          ctx.font = '700 12px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#99f6e4';
          ctx.fillText(`HIDING: ${secs}s`, light.x, light.y - 22);

          // Subtle progress bar under the label
          const barW = 54;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
          ctx.fillRect(light.x - barW / 2, light.y - 16, barW, 4);
          ctx.fillStyle = '#2dd4bf';
          ctx.fillRect(light.x - barW / 2, light.y - 16, barW * frac, 4);
        }
        ctx.restore();
      }

      // Draw subtle expanding noise ripples
      ctx.save();
      for (const nr of this.noiseRipples) {
        ctx.strokeStyle = `rgba(125, 211, 252, ${Math.max(0, nr.alpha)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(nr.x, nr.y, nr.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      // Player
      this._drawPlayer(ctx);

      // Patrolling enemy guards & vision cones
      this._drawGuards(ctx);

      // Darkness & multiple light sources
      this._drawLighting(ctx);

      // Rotating security lights & moving spotlights (Levels 2 & 3)
      if (this.stateManager.state.level >= 2) {
        this._drawHazards(ctx);
      }

      // Interactive switches, bulbs, and vault artifact drawn above darkness
      this._drawInteractiveObjects(ctx);

      // Level 1 tutorial callouts directly on the floor plan
      if (this.stateManager.state.level === 1 && this.stateManager.state.phase === PHASES.PLAYING) {
        ctx.save();
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(254, 240, 138, 0.9)';
        ctx.fillText('1. Move: WASD / Arrows', 200, 398);
        ctx.fillText('2. Press [E] near switch to hide', 142, 286);
        ctx.fillText('3. Avoid light & guard cone', 400, 336);
        ctx.fillText('4. Open door [E] & reach Core', 580, 466);
        ctx.restore();
      }

      // Subtle animated dust motes drifting across the scene
      ctx.save();
      ctx.fillStyle = 'rgba(254, 240, 138, 0.28)';
      for (const m of this.motes) {
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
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
