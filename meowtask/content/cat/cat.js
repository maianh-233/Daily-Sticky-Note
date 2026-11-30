/*
 * MeowTask – điều khiển chú mèo: vị trí, kéo thả, hover, click (toggle), trạng thái, bong bóng thoại.
 *
 * Chống "click một lần mà mở rồi tự đóng": chỉ dùng pointer events (không gắn thêm 'click'),
 * phân biệt click / kéo bằng ngưỡng di chuyển, và khoá toggle trong 300ms.
 */
(function (root) {
  'use strict';

  const SIZE = 84;
  const MARGIN = 16;
  const DRAG_THRESHOLD = 5;
  const TOGGLE_LOCK_MS = 300;
  const HAPPY_MS = 1600;
  const BUBBLE_DELAY_MS = 280;
  const BUBBLE_SHOW_MS = 3400;
  const BUBBLE_COOLDOWN_MS = 7000;

  const BASE_LINES = [
    '{sound} Hôm nay bạn có nhiều việc không?',
    'Đừng quên hoàn thành nhiệm vụ nhé!',
    'Cùng cố gắng nào!',
    'Bạn đã nghỉ ngơi chưa?',
    'Có việc gì cần mình nhắc nhở không?',
    'Nhớ uống nước nha~',
    'Từng việc nhỏ một thôi, bạn làm được mà!',
    'Bấm vào mình để xem danh sách việc nhé.'
  ];

  class Cat {
    /**
     * @param {HTMLElement} container – phần tử bên trong Shadow DOM
     * @param {{onToggle: Function, onMoved: Function, getLines: Function}} opts
     */
    constructor(container, opts) {
      this.opts = opts;
      this.pos = { x: 0, y: 0 };
      this.frac = { fx: 1, fy: 1 };
      this.panelOpen = false;
      this.state = { hover: false, happy: false, sleeping: false };
      this.lastToggle = 0;
      this.lastBubble = 0;
      this.lastLine = '';
      this.timers = {};
      this.drag = null;
      this.sleepAfterMs = 2 * 60 * 1000;

      this.wrap = document.createElement('div');
      this.wrap.className = 'mt-cat-wrap';
      this.wrap.innerHTML = `
        <div class="mt-bubble" role="status" aria-live="polite"></div>
        <button class="mt-cat is-idle" type="button" aria-label="MeowTask – mở danh sách công việc" aria-expanded="false" title="MeowTask">
          ${root.MeowTask.mascots.svg('cat')}
        </button>`;
      container.appendChild(this.wrap);
      this.el = this.wrap.querySelector('.mt-cat');
      this.bubble = this.wrap.querySelector('.mt-bubble');
      this.species = 'cat';
      this.setSpecies(opts.species);

      this._bind();
      this._resetIdle();
    }

    /* ------------------------- vị trí ------------------------- */

    bounds() {
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const vh = document.documentElement.clientHeight || window.innerHeight;
      return { minX: MARGIN, minY: MARGIN, maxX: Math.max(MARGIN, vw - SIZE - MARGIN), maxY: Math.max(MARGIN, vh - SIZE - MARGIN), vw, vh };
    }

    /** Vị trí lưu dạng tỉ lệ (0..1) để thích ứng khi kích thước cửa sổ khác nhau giữa các tab. */
    setFraction(f) {
      const ok = f && Number.isFinite(f.fx) && Number.isFinite(f.fy);
      this.frac = ok ? { fx: Math.min(1, Math.max(0, f.fx)), fy: Math.min(1, Math.max(0, f.fy)) } : { fx: 1, fy: 1 };
      this.applyFraction();
    }

    applyFraction() {
      const b = this.bounds();
      this._place(b.minX + (b.maxX - b.minX) * this.frac.fx, b.minY + (b.maxY - b.minY) * this.frac.fy);
    }

    _place(x, y) {
      const b = this.bounds();
      this.pos.x = Math.round(Math.min(b.maxX, Math.max(b.minX, x)));
      this.pos.y = Math.round(Math.min(b.maxY, Math.max(b.minY, y)));
      this.wrap.style.transform = `translate3d(${this.pos.x}px, ${this.pos.y}px, 0)`;
      this.wrap.classList.toggle('is-left', this.pos.x + SIZE / 2 < b.vw / 2);
      this.wrap.classList.toggle('is-top', this.pos.y < 150);
    }

    _currentFraction() {
      const b = this.bounds();
      return {
        fx: b.maxX > b.minX ? +((this.pos.x - b.minX) / (b.maxX - b.minX)).toFixed(4) : 1,
        fy: b.maxY > b.minY ? +((this.pos.y - b.minY) / (b.maxY - b.minY)).toFixed(4) : 1
      };
    }

    rect() {
      return { left: this.pos.x, top: this.pos.y, right: this.pos.x + SIZE, bottom: this.pos.y + SIZE, width: SIZE, height: SIZE };
    }

    /* ------------------------- con vật ------------------------- */

    /** Đổi linh vật (mèo, chó, rái cá…) – giữ nguyên vị trí và trạng thái hiện tại. */
    setSpecies(id) {
      const M = root.MeowTask.mascots;
      const next = M.has(id) ? id : M.DEFAULT;
      this.info = M.info(next);
      this.el.title = `${this.info.full} · MeowTask`;
      if (next === this.species && this.el.querySelector('.mt-cat-svg')) return;
      this.species = next;
      const old = this.el.querySelector('.mt-cat-svg');
      const tmp = document.createElement('div');
      tmp.innerHTML = M.svg(next);
      if (old) old.replaceWith(tmp.firstElementChild); else this.el.appendChild(tmp.firstElementChild);
    }

    /* ------------------------- trạng thái ------------------------- */

    setPanelOpen(open) {
      this.panelOpen = !!open;
      this.el.setAttribute('aria-expanded', String(this.panelOpen));
      this.el.setAttribute('aria-label', this.panelOpen ? 'MeowTask – đóng danh sách công việc' : 'MeowTask – mở danh sách công việc');
      if (this.panelOpen) this.hideBubble(true);
    }

    happy() {
      this._wake();
      this.state.happy = true;
      this._render();
      clearTimeout(this.timers.happy);
      this.timers.happy = setTimeout(() => { this.state.happy = false; this._render(); }, HAPPY_MS);
    }

    setSleepAfter(minutes) {
      const m = Number(minutes);
      this.sleepAfterMs = Number.isFinite(m) && m > 0 ? m * 60 * 1000 : 0;
      this._resetIdle();
    }

    _render() {
      const s = this.state;
      const cls = this.el.classList;
      cls.toggle('is-happy', s.happy);
      cls.toggle('is-sleeping', s.sleeping && !s.happy && !s.hover);
      cls.toggle('is-hover', s.hover && !s.happy && !this.drag?.moved);
      cls.toggle('is-idle', !s.happy && !s.hover && !s.sleeping);
    }

    _wake() {
      if (this.state.sleeping) { this.state.sleeping = false; this._render(); }
      this._resetIdle();
    }

    _resetIdle() {
      clearTimeout(this.timers.idle);
      if (!this.sleepAfterMs) return;
      this.timers.idle = setTimeout(() => {
        if (this.panelOpen || this.state.hover || this.drag) { this._resetIdle(); return; }
        this.state.sleeping = true;
        this.hideBubble(true);
        this._render();
      }, this.sleepAfterMs);
    }

    /* ------------------------- bong bóng thoại ------------------------- */

    _pickLine() {
      const info = this.info || root.MeowTask.mascots.info('cat');
      let pool = BASE_LINES.map((l) => l.replace('{sound}', info.sound));
      pool.push(`Mình là ${info.full} nè, rất vui được giúp bạn!`);
      try {
        const extra = this.opts.getLines ? this.opts.getLines() : [];
        if (extra && extra.length) pool = extra.concat(extra, pool); // ưu tiên lời nhắc theo ngữ cảnh
      } catch (_) { /* bỏ qua */ }
      const choices = pool.filter((l) => l !== this.lastLine);
      const line = choices[Math.floor(Math.random() * choices.length)] || pool[0];
      this.lastLine = line;
      return line;
    }

    showBubble(text) {
      if (this.panelOpen || this.drag) return;
      this.bubble.textContent = text || this._pickLine();
      this.bubble.classList.add('is-visible');
      this.lastBubble = Date.now();
      clearTimeout(this.timers.bubbleHide);
      this.timers.bubbleHide = setTimeout(() => this.hideBubble(), BUBBLE_SHOW_MS);
    }

    hideBubble(immediate) {
      clearTimeout(this.timers.bubbleShow);
      clearTimeout(this.timers.bubbleHide);
      if (immediate) this.bubble.classList.remove('is-visible');
      else this.timers.bubbleHide = setTimeout(() => this.bubble.classList.remove('is-visible'), 500);
    }

    /* ------------------------- sự kiện ------------------------- */

    _bind() {
      const el = this.el;

      el.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'touch') return;
        this.state.hover = true;
        this._wake();
        this._render();
        clearTimeout(this.timers.bubbleShow);
        if (!this.panelOpen && Date.now() - this.lastBubble > BUBBLE_COOLDOWN_MS) {
          this.timers.bubbleShow = setTimeout(() => { if (this.state.hover) this.showBubble(); }, BUBBLE_DELAY_MS);
        }
      });
      el.addEventListener('pointerleave', () => {
        this.state.hover = false;
        this._render();
        clearTimeout(this.timers.bubbleShow);
        if (this.bubble.classList.contains('is-visible')) this.hideBubble();
      });

      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault(); // tránh chọn text / kéo ảnh mặc định
        this._wake();
        try { el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        this.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: this.pos.x, oy: this.pos.y, moved: false };
      });

      el.addEventListener('pointermove', (e) => {
        const d = this.drag;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
        if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        if (!d.moved) {
          d.moved = true;
          el.classList.add('is-dragging');
          this.hideBubble(true);
          this._render();
        }
        this._place(d.ox + dx, d.oy + dy);
        if (this.opts.onDrag) this.opts.onDrag();
      });

      const end = (e, cancelled) => {
        const d = this.drag;
        if (!d || d.id !== e.pointerId) return;
        this.drag = null;
        el.classList.remove('is-dragging');
        try { el.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        if (d.moved) {
          this.frac = this._currentFraction();
          this.opts.onMoved(this.frac);
        } else if (!cancelled) {
          this._requestToggle();
        }
        this._render();
      };
      el.addEventListener('pointerup', (e) => end(e, false));
      el.addEventListener('pointercancel', (e) => end(e, true));

      // Bàn phím: Enter / Space. preventDefault để trình duyệt không sinh thêm sự kiện click.
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (!e.repeat) this._requestToggle();
        }
      });
      el.addEventListener('click', (e) => e.preventDefault());

      // Hoạt động trên trang => đánh thức mèo / đặt lại bộ đếm ngủ (throttle 1s).
      let last = 0;
      this._activity = () => {
        const now = Date.now();
        if (now - last < 1000) return;
        last = now;
        this._wake();
      };
      ['pointermove', 'keydown', 'wheel', 'pointerdown'].forEach((t) =>
        window.addEventListener(t, this._activity, { passive: true, capture: true }));

      this._onResize = () => this.applyFraction();
      window.addEventListener('resize', this._onResize, { passive: true });
    }

    _requestToggle() {
      const now = Date.now();
      if (now - this.lastToggle < TOGGLE_LOCK_MS) return;
      this.lastToggle = now;
      this.hideBubble(true);
      this.opts.onToggle();
    }

    destroy() {
      Object.values(this.timers).forEach(clearTimeout);
      ['pointermove', 'keydown', 'wheel', 'pointerdown'].forEach((t) =>
        window.removeEventListener(t, this._activity, { capture: true }));
      window.removeEventListener('resize', this._onResize);
      this.wrap.remove();
    }
  }

  Cat.SIZE = SIZE;
  Cat.MARGIN = MARGIN;
  root.MeowTask.Cat = Cat;
})(typeof globalThis !== 'undefined' ? globalThis : this);
