(function (global) {
  'use strict';

  class ResponsiveCanvas {
    constructor(canvas, options) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.logicalWidth = (options && options.logicalWidth) || 800;
      this.logicalHeight = (options && options.logicalHeight) || 600;
      this.dpr = 1;
      this.displayWidth = this.logicalWidth;
      this.displayHeight = this.logicalHeight;
      this._handleResize = this.resize.bind(this);
      this._observer = null;
    }

    mount() {
      this.resize();
      window.addEventListener('resize', this._handleResize);
      if (typeof ResizeObserver === 'function' && this.canvas.parentElement) {
        this._observer = new ResizeObserver(this._handleResize);
        this._observer.observe(this.canvas.parentElement);
      }
    }

    unmount() {
      window.removeEventListener('resize', this._handleResize);
      if (this._observer) {
        this._observer.disconnect();
        this._observer = null;
      }
    }

    resize() {
      const parent = this.canvas.parentElement;
      const rect = parent
        ? parent.getBoundingClientRect()
        : { width: this.logicalWidth, height: this.logicalHeight };

      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.displayWidth = width;
      this.displayHeight = height;
      this.dpr = dpr;

      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);

      this.applyTransform();
    }

    applyTransform() {
      const scaleX = (this.displayWidth / this.logicalWidth) * this.dpr;
      const scaleY = (this.displayHeight / this.logicalHeight) * this.dpr;
      this.ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    }

    toLogicalCoords(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const x = ((clientX - rect.left) / Math.max(1, rect.width)) * this.logicalWidth;
      const y = ((clientY - rect.top) / Math.max(1, rect.height)) * this.logicalHeight;
      return { x, y };
    }
  }

  global.LightSwitchCanvas = {
    ResponsiveCanvas,
  };
})(window);

