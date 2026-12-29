(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Work rows: the whole row opens it ---------- */
  const setOpen = (work, open) => {
    work.classList.toggle('open', open);
    work.querySelector('.toggle').setAttribute('aria-expanded', open);
  };
  document.querySelectorAll('.work').forEach((work) => {
    work.querySelector('.row').addEventListener('click', (e) => {
      if (e.target.closest('a') || String(getSelection())) return; // links, text selection
      setOpen(work, !work.classList.contains('open'));
    });
  });

  /* ---------- Command palette ---------- */
  const EMAIL = 'debarshi2933@gmail.com';
  const dialog = document.getElementById('palette');
  const input = document.getElementById('pal-input');
  const list = document.getElementById('pal-list');
  const empty = document.getElementById('pal-empty');

  const jump = (id) => () => document.getElementById(id).scrollIntoView();
  const visit = (url) => () => window.open(url, '_blank', 'noopener');
  const setAll = (selector, open) => () =>
    document.querySelectorAll(selector + ' .work').forEach((w) => setOpen(w, open));

  const commands = [
    ['Jump — Now', '№ 1', jump('ch-now')],
    ['Jump — Experience', '№ 2', jump('ch-exp')],
    ['Jump — Projects', '№ 3', jump('ch-proj')],
    ['Jump — Writing', '№ 4', jump('ch-notes')],
    ['Jump — Skills', '№ 5', jump('ch-skills')],
    ['Jump — Education', '№ 6', jump('ch-edu')],
    ['Jump — Honors', '№ 7', jump('ch-ach')],
    ['Jump — Volunteering', '№ 8', jump('ch-vol')],
    ['Jump — Contact', '∞', jump('ct')],
    ['Copy email address', EMAIL, () => navigator.clipboard?.writeText(EMAIL).catch(() => {})],
    ['Open GitHub', '↗', visit('https://github.com/debarshi29')],
    ['Open LinkedIn', '↗', visit('https://linkedin.com/in/debarshi29')],
    ['Open Résumé', 'PDF ↗', visit('resume.pdf')],
    ['Expand all experience', '3 entries', setAll('#ch-exp', true)],
    ['Collapse all experience', 'reset', setAll('#ch-exp', false)],
    ['Expand all projects', '7 entries', setAll('#ch-proj', true)],
    ['Collapse all projects', 'reset', setAll('#ch-proj', false)],
    ['Back to top', '↑', () => scrollTo({ top: 0 })],
  ];
  let shown = [];
  let selected = 0;

  function select(i) {
    selected = i;
    [...list.children].forEach((li, n) => li.setAttribute('aria-selected', n === i));
    const active = list.children[i];
    if (active) {
      input.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }
  function run(i) {
    if (!shown[i]) return;
    dialog.close();
    shown[i][2]();
  }
  function render() {
    const q = input.value.trim().toLowerCase();
    shown = commands.filter(([label]) => label.toLowerCase().includes(q));
    list.replaceChildren(...shown.map(([label, hint], i) => {
      const li = document.createElement('li');
      li.id = 'cmd-' + i;
      li.setAttribute('role', 'option');
      for (const text of [label, hint]) {
        li.append(Object.assign(document.createElement('span'), { textContent: text }));
      }
      li.addEventListener('click', () => run(i));
      li.addEventListener('pointermove', () => { if (selected !== i) select(i); });
      return li;
    }));
    empty.hidden = shown.length > 0;
    select(0);
  }
  function openPalette() {
    input.value = '';
    dialog.showModal();
    render();
    input.focus();
  }

  document.querySelectorAll('[data-palette]').forEach((b) => b.addEventListener('click', openPalette));
  document.getElementById('pal-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); select(Math.min(selected + 1, shown.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); select(Math.max(selected - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(selected); }
  });
  addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      dialog.open ? dialog.close() : openPalette();
    }
  });

  /* ---------- Scroll: progress line, nav glass ---------- */
  const bar = document.getElementById('progress');
  const nav = document.querySelector('.nav');
  const onScroll = () => {
    const total = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${total > 0 ? Math.min(1, scrollY / total) : 0})`;
    nav.classList.toggle('stuck', scrollY > 24);
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  onScroll();

  /* ---------- Reveal on scroll ---------- */
  const reveal = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      reveal.unobserve(target);
      target.classList.add('in');
      setTimeout(() => target.classList.add('done'), 1300);
    }
  }, { threshold: 0.08, rootMargin: '0px 0px -6% 0px' });
  document.querySelectorAll('.reveal').forEach((el) => reveal.observe(el));

  /* ---------- Numbers count up on arrival, and again on hover ---------- */
  function count(el) {
    const raw = el.dataset.stat;
    const m = raw.match(/^(\D*)(\d+(?:\.\d+)?)([^\d–—-]*)$/); // ranges such as 2–4× stay still
    if (!m || reduced) return;
    cancelAnimationFrame(el.raf);
    const decimals = (m[2].split('.')[1] || '').length;
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, Math.max(0, now - start) / 1200);
      el.textContent = p < 1 ? m[1] + (m[2] * (1 - (1 - p) ** 3)).toFixed(decimals) + m[3] : raw;
      if (p < 1) el.raf = requestAnimationFrame(step);
    };
    el.raf = requestAnimationFrame(step);
  }
  const stats = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      stats.unobserve(target);
      target.classList.add('in');
      count(target.querySelector('.num'));
    }
  }, { threshold: 0.4 });
  document.querySelectorAll('.stat').forEach((stat) => {
    const num = stat.querySelector('.num');
    num.dataset.stat = num.textContent;
    stats.observe(stat);
    stat.closest('.work').addEventListener('mouseenter', () => {
      if (stat.classList.contains('in')) count(num);
    });
  });

  /* ---------- Pointer: trailing cursor ---------- */
  if (matchMedia('(hover: hover) and (pointer: fine)').matches && !reduced) {
    const root = document.documentElement;
    const dot = document.getElementById('cur-dot');
    const ring = document.getElementById('cur-ring');
    const place = (el, x, y) => { el.style.translate = `calc(${x}px - 50%) calc(${y}px - 50%)`; };
    let mx = 0, my = 0, rx = 0, ry = 0, trailing = 0;
    const trail = () => {
      rx += (mx - rx) * 0.18; ry += (my - ry) * 0.18;
      place(ring, rx, ry);
      trailing = Math.hypot(mx - rx, my - ry) > 0.1 ? requestAnimationFrame(trail) : 0;
    };
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') { root.classList.remove('cur-on'); return; }
      mx = e.clientX; my = e.clientY;
      if (!root.classList.contains('cur-on')) { rx = mx; ry = my; }
      root.classList.toggle('cur-on', !dialog.open);
      root.classList.toggle('cur-hover', !!e.target.closest?.('a,button,.row,h1'));
      place(dot, mx, my);
      if (!trailing) trailing = requestAnimationFrame(trail);
    }, { passive: true });
    addEventListener('pointerdown', () => root.classList.add('cur-down'));
    addEventListener('pointerup', () => root.classList.remove('cur-down'));
    root.addEventListener('mouseleave', () => root.classList.remove('cur-on'));
  }
})();
