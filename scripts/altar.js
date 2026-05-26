class AltarElement extends HTMLElement {
  static get observedAttributes() {
    return ['src', 'background', 'comments', 'view', 'hide-comments'];
  }

  constructor() {
    super();
    this._file = null;
    this._objectUrl = null;
    this._animFrame = null;
    this._mediaEl = null;
    this._currentImg = null;
    this._audioCtx = null;
    this._comments = [];
    this._pendingView = null;

    this._tx = 0;
    this._ty = 0;
    this._scale = 1;
    this._rot = 0;

    this.tabIndex = 0;

    const shadow = this.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host {
          display: block;
          width: 100%;
          height: 100%;
          outline: none;
          position: relative;
          overflow: hidden;
        }
        canvas {
          display: block;
          width: 100%;
          height: 100%;
          background: #000;
          cursor: grab;
          touch-action: none;
        }
        canvas.dragging { cursor: grabbing; }
        .pins {
          position: absolute;
          inset: 0;
          pointer-events: none;
          transform-origin: 50% 50%;
        }
        .pin {
          position: absolute;
          transform: translate(-50%, -50%) scale(var(--altar-inv-scale, 1));
          pointer-events: auto;
        }
        slot[name="pin"] { display: none; }
      </style>
      <canvas id="altar-canvas"></canvas>
      <div class="pins"></div>
      <slot name="pin"></slot>
    `;

    this._canvas = shadow.querySelector('#altar-canvas');
    this._ctx = this._canvas.getContext('2d');
    this._pinsLayer = shadow.querySelector('.pins');
    this._pinSlot = shadow.querySelector('slot[name="pin"]');
    this._pinSlot.addEventListener('slotchange', () => this._renderPins());

    this._ro = new ResizeObserver(() => {
      this._syncSize();
      if (this._currentImg) this._drawCurrentImage();
      this._positionPins();
    });

    this._initInteractions();
  }

  get src() {
    return this._file ? this._objectUrl : this.getAttribute('src');
  }

  set src(value) {
    if (value instanceof Blob || value instanceof File) {
      this._file = value;
      this._revokeObjectUrl();
      this._objectUrl = URL.createObjectURL(value);
      this._render(this._objectUrl, value.type);
    } else if (typeof value === 'string') {
      this._file = null;
      this._revokeObjectUrl();
      this.setAttribute('src', value);
    } else {
      this._clear();
    }
  }

  attributeChangedCallback(name, oldVal, newVal) {
    if (name === 'src' && newVal !== oldVal && !this._file && this.isConnected) {
      if (newVal) this._resolveAndRender(newVal);
      else this._clear();
    } else if (name === 'background') {
      this._canvas.style.backgroundColor = newVal || '';
    } else if (name === 'comments') {
      try { this._comments = newVal ? JSON.parse(newVal) : []; }
      catch { this._comments = []; }
      this._renderPins();
    } else if (name === 'view') {
      try { this._pendingView = newVal ? JSON.parse(newVal) : null; }
      catch { this._pendingView = null; }
      this._tryApplyView();
    } else if (name === 'hide-comments') {
      this._pinsLayer.style.display = newVal !== null ? 'none' : '';
    }
  }

  connectedCallback() {
    this._ro.observe(this);
    this._syncSize();
    const src = this.getAttribute('src');
    if (src && !this._file) this._resolveAndRender(src);
  }

  disconnectedCallback() {
    this._ro.disconnect();
    this._stopAnimation();
    this._stopMedia();
    this._revokeObjectUrl();
  }

  // --- interactions ---

  _initInteractions() {
    let mode = null;
    let sx = 0, sy = 0, sTx = 0, sTy = 0, sRot = 0;

    this._canvas.addEventListener('pointerdown', e => {
      e.preventDefault();
      this.focus();
      this._canvas.setPointerCapture(e.pointerId);
      this._canvas.classList.add('dragging');
      sx = e.clientX; sy = e.clientY;
      if (e.button === 2 || e.shiftKey) {
        mode = 'rotate';
        sRot = this._rot;
      } else {
        mode = 'pan';
        sTx = this._tx; sTy = this._ty;
      }
    });

    this._canvas.addEventListener('pointermove', e => {
      if (!mode) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      if (mode === 'pan') {
        this._tx = sTx + dx;
        this._ty = sTy + dy;
      } else {
        this._rot = sRot + dx * 0.01;
      }
      this._redraw();
    });

    const end = e => {
      mode = null;
      this._canvas.classList.remove('dragging');
      if (this._canvas.hasPointerCapture(e.pointerId)) {
        this._canvas.releasePointerCapture(e.pointerId);
      }
    };
    this._canvas.addEventListener('pointerup', end);
    this._canvas.addEventListener('pointercancel', end);

    this._canvas.addEventListener('contextmenu', e => e.preventDefault());

    this._canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const rect = this._canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left - this._canvas.width / 2;
      const cy = e.clientY - rect.top - this._canvas.height / 2;
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      this._tx = cx * (1 - factor) + factor * this._tx;
      this._ty = cy * (1 - factor) + factor * this._ty;
      this._scale *= factor;
      this._redraw();
    }, { passive: false });

    this.addEventListener('keydown', e => {
      if (e.code === 'Space' && this._mediaEl) {
        e.preventDefault();
        if (this._audioCtx?.state === 'suspended') this._audioCtx.resume();
        this._mediaEl.paused ? this._mediaEl.play() : this._mediaEl.pause();
      }
    });
  }

  _applyTransform() {
    const { width, height } = this._canvas;
    this._ctx.setTransform(1, 0, 0, 1, 0, 0);
    this._ctx.translate(width / 2 + this._tx, height / 2 + this._ty);
    this._ctx.rotate(this._rot);
    this._ctx.scale(this._scale, this._scale);
  }

  _updateOverlayTransform() {
    if (!this._pinsLayer) return;
    this._pinsLayer.style.transform =
      `translate(${this._tx}px, ${this._ty}px) rotate(${this._rot}rad) scale(${this._scale})`;
    this._pinsLayer.style.setProperty('--altar-inv-scale', 1 / this._scale);
  }

  _resetTransform() {
    this._tx = 0; this._ty = 0;
    this._scale = 1; this._rot = 0;
    this._updateOverlayTransform();
  }

  _tryApplyView() {
    const v = this._pendingView;
    if (!v) return;
    const W = this._canvas.width;
    const H = this._canvas.height;

    let mw, mh;
    const img = this._currentImg;
    const vid = this._mediaEl && this._mediaEl.tagName === 'VIDEO' ? this._mediaEl : null;
    if (img) {
      const base = Math.min(W / img.naturalWidth, H / img.naturalHeight);
      mw = img.naturalWidth * base;
      mh = img.naturalHeight * base;
    } else if (vid && vid.videoWidth) {
      const base = Math.min(W / vid.videoWidth, H / vid.videoHeight);
      mw = vid.videoWidth * base;
      mh = vid.videoHeight * base;
    } else if (this._mediaEl && this._mediaEl.tagName === 'AUDIO') {
      mw = W; mh = H;
    } else {
      return; // wait for media metadata
    }

    const x = v.x ?? 0.5;
    const y = v.y ?? 0.5;
    const s = v.scale ?? this._scale;
    const r = v.rot ?? this._rot;
    const wx = (x - 0.5) * mw;
    const wy = (y - 0.5) * mh;
    this._scale = s;
    this._rot = r;
    this._tx = -s * (wx * Math.cos(r) - wy * Math.sin(r));
    this._ty = -s * (wx * Math.sin(r) + wy * Math.cos(r));

    if (typeof v.t === 'number' && this._mediaEl) {
      try { this._mediaEl.currentTime = v.t; } catch {}
    }

    this._pendingView = null;
    this._redraw();
    this._positionPins();
  }

  _redraw() {
    this._updateOverlayTransform();
    if (this._currentImg) this._drawCurrentImage();
  }

  // --- media resolution ---

  async _resolveAndRender(src) {
    const mime = await this._fetchMime(src);
    this._render(src, mime);
  }

  async _fetchMime(src) {
    try {
      const res = await fetch(src, { method: 'HEAD' });
      return res.headers.get('content-type') || this._mimeFromExtension(src);
    } catch {
      return this._mimeFromExtension(src);
    }
  }

  _mimeFromExtension(src) {
    const ext = (src.split('?')[0].split('.').pop() || '').toLowerCase();
    return {
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
      webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif',
      mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg',
      mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4',
    }[ext] || '';
  }

  _render(src, mime) {
    this._stopAnimation();
    this._stopMedia();
    this._currentImg = null;
    this._resetTransform();
    const type = (mime || '').split('/')[0];

    if (type === 'image') this._renderImage(src);
    else if (type === 'video') this._renderVideo(src);
    else if (type === 'audio') this._renderAudio(src);
    else this._renderImage(src); // unknown MIME — attempt as image

    this._renderPins();
  }

  // --- image ---

  _renderImage(src) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this._currentImg = img;
      this._drawCurrentImage();
      this._positionPins();
      this._tryApplyView();
    };
    img.onerror = () => this._drawText('Failed to load media');
    img.src = src;
  }

  _drawCurrentImage() {
    const img = this._currentImg;
    if (!img) return;
    const { width, height } = this._canvas;
    this._ctx.setTransform(1, 0, 0, 1, 0, 0);
    this._ctx.clearRect(0, 0, width, height);
    const base = Math.min(width / img.naturalWidth, height / img.naturalHeight);
    const w = img.naturalWidth * base;
    const h = img.naturalHeight * base;
    this._applyTransform();
    this._ctx.drawImage(img, -w / 2, -h / 2, w, h);
  }

  // --- video ---

  _renderVideo(src) {
    const video = document.createElement('video');
    video.src = src;
    video.loop = true;
    video.muted = true;
    video.playsInline = true;
    this._mediaEl = video;
    video.addEventListener('loadedmetadata', () => {
      this._positionPins();
      this._tryApplyView();
    });

    const draw = () => {
      if (!this._mediaEl) return;
      const { width, height } = this._canvas;
      const vw = video.videoWidth || 1;
      const vh = video.videoHeight || 1;
      const base = Math.min(width / vw, height / vh);
      const w = vw * base;
      const h = vh * base;
      this._ctx.setTransform(1, 0, 0, 1, 0, 0);
      this._ctx.clearRect(0, 0, width, height);
      this._applyTransform();
      this._ctx.drawImage(video, -w / 2, -h / 2, w, h);
      this._updatePinVisibility();
      this._animFrame = requestAnimationFrame(draw);
    };

    video.addEventListener('play', () => {
      this._stopAnimation();
      draw();
    });
    video.play().catch(() => {});
  }

  // --- audio ---

  _renderAudio(src) {
    if (!this._audioCtx) this._audioCtx = new AudioContext();
    const audio = document.createElement('audio');
    audio.src = src;
    this._mediaEl = audio;
    audio.addEventListener('loadedmetadata', () => {
      this._positionPins();
      this._tryApplyView();
    });

    const source = this._audioCtx.createMediaElementSource(audio);
    const analyser = this._audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    analyser.connect(this._audioCtx.destination);

    const bufLen = analyser.frequencyBinCount;
    const data = new Uint8Array(bufLen);

    const draw = () => {
      this._animFrame = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(data);
      const { width, height } = this._canvas;
      this._ctx.setTransform(1, 0, 0, 1, 0, 0);
      this._ctx.clearRect(0, 0, width, height);
      this._applyTransform();
      const bw = (width / bufLen) * 2.5;
      let x = -width / 2;
      for (let i = 0; i < bufLen; i++) {
        const bh = (data[i] / 255) * height;
        this._ctx.fillStyle = `hsl(${(i / bufLen) * 260 + 200}, 80%, 55%)`;
        this._ctx.fillRect(x, height / 2 - bh, bw, bh);
        x += bw + 1;
      }
      this._updatePinVisibility();
    };

    draw();
    audio.play().catch(() => {});
  }

  // --- pins ---

  _renderPins() {
    if (!this._pinsLayer) return;
    this._pinsLayer.innerHTML = '';
    const tpl = this._pinSlot.assignedElements()[0];

    for (const c of this._comments) {
      const pin = tpl ? tpl.cloneNode(true) : this._defaultPin();
      pin.removeAttribute('slot');
      pin.classList.add('pin');
      pin._comment = c;

      pin.addEventListener('click', e => {
        e.stopPropagation();
        this.dispatchEvent(new CustomEvent('pin-click', {
          detail: c,
          bubbles: true,
          composed: true,
        }));
      });

      this._pinsLayer.appendChild(pin);
    }

    this._positionPins();
  }

  _positionPins() {
    if (!this._pinsLayer) return;
    const media = this._mediaEl;
    const W = this._canvas.width;
    const H = this._canvas.height;

    // Media bounding box inside the canvas (canvas pixels).
    let mw = W, mh = H;
    if (this._currentImg) {
      const base = Math.min(W / this._currentImg.naturalWidth, H / this._currentImg.naturalHeight);
      mw = this._currentImg.naturalWidth * base;
      mh = this._currentImg.naturalHeight * base;
    } else if (media && media.tagName === 'VIDEO' && media.videoWidth) {
      const base = Math.min(W / media.videoWidth, H / media.videoHeight);
      mw = media.videoWidth * base;
      mh = media.videoHeight * base;
    }
    const ox = (W - mw) / 2;
    const oy = (H - mh) / 2;
    const isAudio = media && media.tagName === 'AUDIO';

    for (const pin of this._pinsLayer.children) {
      const c = pin._comment;
      if (!c) continue;

      if (isAudio && typeof c.t === 'number' && c.x == null && media.duration) {
        pin.style.left = ((c.t / media.duration) * 100) + '%';
        pin.style.top = '50%';
      } else {
        if (typeof c.x === 'number') pin.style.left = ((ox + c.x * mw) / W * 100) + '%';
        if (typeof c.y === 'number') pin.style.top = ((oy + c.y * mh) / H * 100) + '%';
      }
    }

    this._updatePinVisibility();
  }

  _updatePinVisibility() {
    if (!this._pinsLayer) return;
    const media = this._mediaEl;
    if (!media || (media.tagName !== 'VIDEO' && media.tagName !== 'AUDIO')) return;
    const time = media.currentTime;
    for (const pin of this._pinsLayer.children) {
      const c = pin._comment;
      if (!c || typeof c.t !== 'number') continue;
      const span = c.duration ?? 2;
      const opacity = Math.max(0, 1 - 2 * Math.abs(time - c.t) / span);
      pin.style.opacity = opacity;
      pin.style.display = opacity < 0.01 ? 'none' : '';
    }
  }

  _defaultPin() {
    const pin = document.createElement('div');
    pin.style.cssText =
      'width:14px;height:14px;background:#ff3b30;' +
      'border:2px solid white;border-radius:50%;' +
      'box-shadow:0 0 6px rgba(0,0,0,0.6);';
    return pin;
  }

  // --- helpers ---

  _drawText(text) {
    const { width, height } = this._canvas;
    this._ctx.setTransform(1, 0, 0, 1, 0, 0);
    this._ctx.clearRect(0, 0, width, height);
    this._ctx.fillStyle = '#888';
    this._ctx.font = '14px sans-serif';
    this._ctx.textAlign = 'center';
    this._ctx.textBaseline = 'middle';
    this._ctx.fillText(text, width / 2, height / 2);
  }

  _clear() {
    this._file = null;
    this._revokeObjectUrl();
    this._stopAnimation();
    this._stopMedia();
    this._currentImg = null;
    this._resetTransform();
    this._drawText('No media');
    this._renderPins();
  }

  _syncSize() {
    const rect = this.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this._canvas.width = rect.width;
      this._canvas.height = rect.height;
    }
  }

  _stopAnimation() {
    if (this._animFrame) {
      cancelAnimationFrame(this._animFrame);
      this._animFrame = null;
    }
  }

  _stopMedia() {
    if (this._mediaEl) {
      this._mediaEl.pause();
      this._mediaEl.src = '';
      this._mediaEl = null;
    }
  }

  _revokeObjectUrl() {
    if (this._objectUrl) {
      URL.revokeObjectURL(this._objectUrl);
      this._objectUrl = null;
    }
  }
}

customElements.define('altar-element', AltarElement);
