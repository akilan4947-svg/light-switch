(function (global) {
  'use strict';

  class SoundManager {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this._unlocked = false;
    }

    unlock() {
      if (this._unlocked || !this.enabled) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this._unlocked = true;
    }

    _playTone(freqStart, freqEnd, duration, type, gainPeak) {
      if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak || 0.08, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playPlayerStep() {
      this._playTone(115, 65, 0.06, 'triangle', 0.035);
    }

    playGuardStep() {
      this._playTone(85, 42, 0.08, 'sine', 0.03);
    }

    playSwitch(isOn) {
      if (isOn) {
        this._playTone(620, 880, 0.055, 'square', 0.045);
      } else {
        this._playTone(520, 260, 0.06, 'square', 0.045);
      }
    }

    playAlert(isFullAlert) {
      if (isFullAlert) {
        this._playTone(440, 740, 0.16, 'sawtooth', 0.06);
      } else {
        this._playTone(320, 420, 0.12, 'triangle', 0.04);
      }
    }

    playLevelComplete() {
      this._playTone(523, 659, 0.12, 'triangle', 0.055);
      setTimeout(() => this._playTone(659, 784, 0.16, 'triangle', 0.055), 110);
    }

    playVictory() {
      this._playTone(523, 659, 0.12, 'triangle', 0.06);
      setTimeout(() => this._playTone(659, 784, 0.12, 'triangle', 0.06), 110);
      setTimeout(() => this._playTone(784, 1046, 0.22, 'triangle', 0.065), 220);
    }

    playGameOver() {
      this._playTone(280, 140, 0.26, 'sawtooth', 0.055);
    }
  }

  global.LightSwitchAudio = {
    SoundManager,
  };
})(window);
