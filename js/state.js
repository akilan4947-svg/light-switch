(function (global) {
  'use strict';

  const PHASES = Object.freeze({
    MENU: 'MENU',
    PLAYING: 'PLAYING',
    PAUSED: 'PAUSED',
    LEVEL_COMPLETE: 'LEVEL_COMPLETE',
    GAME_OVER: 'GAME_OVER',
    VICTORY: 'VICTORY',
  });

  // Explicit transition table prevents unexpected state changes
  const ALLOWED_TRANSITIONS = Object.freeze({
    [PHASES.MENU]: [PHASES.PLAYING],
    [PHASES.PLAYING]: [PHASES.PAUSED, PHASES.LEVEL_COMPLETE, PHASES.GAME_OVER, PHASES.VICTORY, PHASES.MENU],
    [PHASES.PAUSED]: [PHASES.PLAYING, PHASES.MENU],
    [PHASES.LEVEL_COMPLETE]: [PHASES.PLAYING, PHASES.VICTORY, PHASES.MENU],
    [PHASES.GAME_OVER]: [PHASES.PLAYING, PHASES.MENU],
    [PHASES.VICTORY]: [PHASES.PLAYING, PHASES.MENU],
  });

  function createGuardStates() {
    const level = global.LightSwitchLevel;
    if (!level || !Array.isArray(level.GUARDS)) return [];
    return level.GUARDS.map((g) => ({
      id: g.id,
      x: g.path[0].x,
      y: g.path[0].y,
      angle: 0,
      waypointIndex: 1 % g.path.length,
      speed: g.speed,
      visionRange: g.visionRange,
      visionFov: g.visionFov,
      alert: 0, // 0 = patrolling, 1 = caught
      aiState: 'PATROL', // PATROL | SUSPICIOUS | ALERT | SEARCHING
      searchTimer: 0,
      investigateTarget: null,
      seesPlayer: false,
      path: g.path,
    }));
  }

  function createDoorStates() {
    const level = global.LightSwitchLevel;
    const states = {};
    if (level && Array.isArray(level.DOORS)) {
      for (const door of level.DOORS) {
        states[door.id] = { isOpen: Boolean(door.isOpen) };
      }
    }
    return states;
  }

  const TEMP_DARK_DURATION = 8; // seconds before a switched-off light auto-restores

  function createLightStates() {
    const level = global.LightSwitchLevel;
    const states = {};
    if (level && Array.isArray(level.LIGHTS)) {
      for (const light of level.LIGHTS) {
        states[light.id] = {
          isOn: Boolean(light.isOn),
          blend: light.isOn ? 1 : 0,
          autoRestoreTimer: 0,
          defaultOn: Boolean(light.isOn),
        };
      }
    }
    return states;
  }

  function createInitialState() {
    const lights = createLightStates();
    const anyOn = Object.values(lights).some((l) => l.isOn);
    return {
      phase: PHASES.MENU,
      isLightOn: anyOn,
      lightStates: lights,
      score: 0,
      bestScore: 0,
      level: 1,
      toggleCount: 0,
      timeRemaining: 90,
      objectiveDone: false,
      objectives: {
        switchedLight: false,
        usedHidingZone: false,
        reachedExit: false,
      },
      elapsedTime: 0,
      lastFrameTime: 0,
      deltaTime: 0,
      player: {
        x: 200,
        y: 368,
        vx: 0,
        vy: 0,
        radius: 13,
        angle: 0,
        speed: 175,
        walkPhase: 0,
        isMoving: false,
        isHidden: false,
        visibility: 1,
      },
      doorStates: createDoorStates(),
      guardStates: createGuardStates(),
      nearbySwitchId: null,
      nearbyDoorId: null,
      keys: {
        up: false,
        down: false,
        left: false,
        right: false,
      },
      input: {
        pointerX: 0,
        pointerY: 0,
        isPointerInside: false,
      },
    };
  }

  class GameStateManager {
    constructor() {
      this._state = createInitialState();
      this._listeners = new Set();
    }

    get state() {
      return this._state;
    }

    subscribe(listener) {
      if (typeof listener !== 'function') {
        return function noop() {};
      }
      this._listeners.add(listener);
      listener(this._state);
      return () => {
        this._listeners.delete(listener);
      };
    }

    _emit() {
      for (const listener of this._listeners) {
        listener(this._state);
      }
    }

    setPhase(nextPhase) {
      if (!Object.values(PHASES).includes(nextPhase)) {
        return false;
      }
      if (this._state.phase === nextPhase) {
        return false;
      }
      const allowed = ALLOWED_TRANSITIONS[this._state.phase] || [];
      if (!allowed.includes(nextPhase)) {
        return false;
      }
      this._state.phase = nextPhase;
      this._emit();
      return true;
    }

    startGame() {
      const bestScore = this._state.bestScore;
      this._state = createInitialState();
      this._state.bestScore = bestScore;
      this._state.phase = PHASES.PLAYING;
      this._emit();
    }

    togglePause() {
      if (this._state.phase === PHASES.PLAYING) {
        this.setPhase(PHASES.PAUSED);
      } else if (this._state.phase === PHASES.PAUSED) {
        this.setPhase(PHASES.PLAYING);
      }
    }

    returnToMenu() {
      const bestScore = this._state.bestScore;
      this._state = createInitialState();
      this._state.bestScore = bestScore;
      this._state.phase = PHASES.MENU;
      this._emit();
    }

    reset() {
      const bestScore = this._state.bestScore;
      this._state = createInitialState();
      this._state.bestScore = bestScore;
      this._state.phase = PHASES.PLAYING;
      this._emit();
    }

    completeLevel() {
      if (this._state.score > this._state.bestScore) {
        this._state.bestScore = this._state.score;
      }
      return this.setPhase(PHASES.LEVEL_COMPLETE);
    }

    victory() {
      if (this._state.score > this._state.bestScore) {
        this._state.bestScore = this._state.score;
      }
      return this.setPhase(PHASES.VICTORY);
    }

    endGame() {
      if (this._state.score > this._state.bestScore) {
        this._state.bestScore = this._state.score;
      }
      return this.setPhase(PHASES.GAME_OVER);
    }

    toggleLight(lightId) {
      if (this._state.phase !== PHASES.PLAYING) {
        return;
      }
      const targetId = lightId || this._state.nearbySwitchId;
      if (targetId && this._state.lightStates[targetId]) {
        const light = this._state.lightStates[targetId];
        light.isOn = !light.isOn;
        // Immediately reflect toggle in the environment
        light.blend = light.isOn ? 1 : 0;
        // Turning a light OFF creates a temporary dark area for hiding
        light.autoRestoreTimer = light.isOn ? 0 : TEMP_DARK_DURATION;
      } else {
        // Fallback: toggle all lights together
        const turnOn = !this._state.isLightOn;
        for (const light of Object.values(this._state.lightStates)) {
          light.isOn = turnOn;
          light.blend = turnOn ? 1 : 0;
          light.autoRestoreTimer = turnOn ? 0 : TEMP_DARK_DURATION;
        }
      }

      this._state.isLightOn = Object.values(this._state.lightStates).some((l) => l.isOn);
      this._state.toggleCount += 1;
      this._state.score += 1;
      this._state.level = Math.floor(this._state.toggleCount / 10) + 1;
      if (this._state.score > this._state.bestScore) {
        this._state.bestScore = this._state.score;
      }
      this._emit();
    }

    toggleDoor(doorId) {
      if (this._state.phase !== PHASES.PLAYING) {
        return false;
      }
      const targetId = doorId || this._state.nearbyDoorId;
      if (targetId && this._state.doorStates[targetId]) {
        this._state.doorStates[targetId].isOpen = !this._state.doorStates[targetId].isOpen;
        this._emit();
        return true;
      }
      return false;
    }

    getLightsOnCount() {
      return Object.values(this._state.lightStates).filter((l) => l.isOn).length;
    }

    updateFrameTiming(timestamp) {
      if (!this._state.lastFrameTime) {
        this._state.lastFrameTime = timestamp;
      }
      const rawDt = (timestamp - this._state.lastFrameTime) / 1000;
      this._state.lastFrameTime = timestamp;
      this._state.deltaTime = Math.min(Math.max(rawDt, 0), 0.05);

      if (this._state.phase === PHASES.PLAYING) {
        this._state.elapsedTime += this._state.deltaTime;
      }
      return this._state.deltaTime;
    }

    setPointer(x, y, isInside) {
      this._state.input.pointerX = x;
      this._state.input.pointerY = y;
      this._state.input.isPointerInside = isInside;
    }
  }

  global.LightSwitchState = {
    PHASES,
    TEMP_DARK_DURATION,
    GameStateManager,
  };
})(window);
