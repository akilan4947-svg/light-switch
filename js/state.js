(function (global) {
  'use strict';

  const PHASES = Object.freeze({
    MENU: 'menu',
    PLAYING: 'playing',
    PAUSED: 'paused',
    GAMEOVER: 'gameover',
  });

  function createInitialState() {
    return {
      phase: PHASES.MENU,
      isLightOn: true,
      lightBlend: 1,
      score: 0,
      bestScore: 0,
      level: 1,
      toggleCount: 0,
      elapsedTime: 0,
      lastFrameTime: 0,
      deltaTime: 0,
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
        return;
      }
      if (this._state.phase === nextPhase) {
        return;
      }
      this._state.phase = nextPhase;
      this._emit();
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

    endGame() {
      if (this._state.score > this._state.bestScore) {
        this._state.bestScore = this._state.score;
      }
      this._state.phase = PHASES.GAMEOVER;
      this._emit();
    }

    toggleLight() {
      if (this._state.phase !== PHASES.PLAYING) {
        return;
      }
      this._state.isLightOn = !this._state.isLightOn;
      this._state.toggleCount += 1;
      this._state.score += 1;
      this._state.level = Math.floor(this._state.toggleCount / 10) + 1;
      if (this._state.score > this._state.bestScore) {
        this._state.bestScore = this._state.score;
      }
      this._emit();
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
    GameStateManager,
  };
})(window);
