(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Light and dark: follows the device until a choice is made ---------- */
  const root = document.documentElement;
  const themeButton = document.getElementById('theme');
  const isDark = () => root.dataset.theme === 'dark';
  function setTheme(theme) {
    root.classList.add('theming'); // every colour changes at once
    root.dataset.theme = theme;
    document.querySelector('meta[name=theme-color]').content = isDark() ? '#000000' : '#fafafa';
    labelTheme();
    getComputedStyle(root).color;
    requestAnimationFrame(() => root.classList.remove('theming'));
  }
  function labelTheme() {
    themeButton.title = isDark() ? 'Switch to light mode' : 'Switch to dark mode';
    themeButton.setAttribute('aria-label', themeButton.title);
  }
  /* The browser sends no clicks to the page while the light moves, so a press ends the effect,
     and one on the button counts as a click. */
  let changing = null;
  addEventListener('pointerdown', (e) => {
    if (!changing || e.target.closest?.('#theme')) return;
    changing.skipTransition();
    const { left, right, top, bottom } = themeButton.getBoundingClientRect();
    if (e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom) themeButton.click();
  });
  function toggleTheme() {
    const theme = isDark() ? 'light' : 'dark';
    try { localStorage.setItem('theme', theme); } catch {}
    if (!document.startViewTransition || reduced) { setTheme(theme); return; }
    // Day spreads out from the button; at night the light is drawn back into it.
    const { left, top, width, height } = themeButton.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2];
    const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const circle = (r) => `circle(${r}px at ${x}px ${y}px)`;
    const day = theme === 'light';
    const change = document.startViewTransition(() => setTheme(theme));
    changing = change;
    change.finished.finally(() => { if (changing === change) changing = null; });
    change.ready.then(() => {
      const light = root.animate({ clipPath: day ? [circle(0), circle(far)] : [circle(far), circle(0)] }, {
        duration: 700,
        easing: 'cubic-bezier(.6,0,.2,1)',
        fill: 'both',
        pseudoElement: day ? '::view-transition-new(root)' : '::view-transition-old(root)',
      });
      change.finished.finally(() => light.cancel()); // or it would shape the next switch too
    }).catch(() => {}); // a resize or another switch can cut it short
  }
  labelTheme();
  themeButton.addEventListener('click', toggleTheme);

  /* Six switches in eight seconds is indecision. */
  const toast = document.getElementById('toast');
  let switches = [];
  themeButton.addEventListener('click', () => {
    const now = Date.now();
    switches = [...switches.filter((t) => now - t < 8000), now];
    if (switches.length < 6) return;
    switches = [];
    toast.textContent = 'Pick one.';
    setTimeout(() => { toast.textContent = ''; }, 2600);
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    let chosen;
    try { chosen = localStorage.getItem('theme'); } catch {}
    if (!chosen) setTheme(e.matches ? 'dark' : 'light');
  });

  /* ---------- Work rows: the whole row opens it ---------- */
  const setOpen = (work, open) => {
    work.classList.toggle('open', open);
    work.querySelector('.toggle').setAttribute('aria-expanded', open);
  };
  document.querySelectorAll('.work').forEach((work) => {
    work.querySelector('.row').addEventListener('click', (e) => {
      if (e.target.closest('a,.fn,.fn-note') || String(getSelection())) return; // links, text selection
      setOpen(work, !work.classList.contains('open'));
    });
  });

  /* ---------- Long lists show their first items; a button brings the rest ---------- */
  const lists = new Map();
  function tuck(list) {
    const rest = [...list.children].slice(+list.dataset.first || 1);
    if (!rest.length) return;
    const names = rest.map((item) => (item.querySelector('.row .pill') || item.querySelector('h3')).textContent.split(':')[0]);
    const button = document.createElement('button');
    const label = document.createElement('span');
    const hint = document.createElement('span');
    button.type = 'button';
    button.className = 'show-more for-' + list.dataset.more;
    hint.className = 'names';
    hint.textContent = names.join(', ');
    button.append(label, hint);
    list.id ||= 'list-' + list.dataset.more;
    button.setAttribute('aria-controls', list.id);
    const set = (all) => {
      list.classList.toggle('all', all);
      button.setAttribute('aria-expanded', all);
      label.textContent = all ? '[-] Show fewer' : `[+] Show ${rest.length} more ${list.dataset.more}`;
      hint.hidden = all;
    };
    button.addEventListener('click', (e) => {
      const all = !list.classList.contains('all');
      set(all);
      if (all && e.detail === 0) { // opened from the keyboard: carry on from the first new item
        const next = rest[0].querySelector('button,a');
        if (next) next.focus();
      } else if (!all) {
        const { top, bottom } = button.getBoundingClientRect();
        if (top < 64 || bottom > innerHeight) button.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    });
    set(false);
    list.after(button);
    lists.set(list, set);
  }
  document.querySelectorAll('[data-more]').forEach(tuck);

  /* ---------- Reading: books and papers, and one post a day ---------- */
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const linkTo = (node, url) => {
    if (/^https:\/\//.test(url)) Object.assign(node, { href: url, target: '_blank', rel: 'noopener' });
    return node;
  };
  const load = (file) => fetch(file, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));

  function readCard(item) {
    const card = el('article', 'read');
    if (item.type === 'book') {
      const cover = el('img', 'cover');
      cover.alt = '';
      cover.width = 96;
      cover.height = 144;
      cover.fetchPriority = 'low'; // loads early all the same: Open Library is slow
      cover.referrerPolicy = 'no-referrer';
      cover.onerror = () => { cover.onerror = null; cover.src = 'images/book.svg'; };
      const isbn = String(item.isbn || '').replace(/[^\dX]/gi, '');
      cover.src = isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false` : 'images/book.svg';
      card.append(cover);
    }
    const text = el('div', 'read-text');
    const title = el('h3');
    title.append(item.url ? linkTo(el('a', '', item.title), item.url) : item.title);
    text.append(el('p', 'label', item.type === 'book' ? 'BOOK' : 'PAPER'), title, el('p', 'by', item.author));
    if (item.venue) text.append(el('p', 'by', item.venue));
    if (item.note) text.append(el('p', 'take', item.note));
    card.append(text);
    if (item.ferris) {
      card.append(crab());
      // Hover sends him across; so does the card arriving on screen, for touch.
      const run = () => {
        card.classList.remove('scuttle');
        void card.offsetWidth;
        card.classList.add('scuttle');
      };
      card.addEventListener('mouseenter', run);
      new IntersectionObserver(([entry], seen) => {
        if (entry.isIntersecting) { seen.disconnect(); setTimeout(run, 900); }
      }, { threshold: 0.6 }).observe(card);
    }
    return card;
  }
  function crab() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-ferris');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('crab');
    svg.append(use);
    return svg;
  }
  load('reads.json').then(({ items }) => {
    document.getElementById('reads').replaceChildren(...items.map(readCard));
    tuck(document.getElementById('reads')); // phones only, see style.css
  }).catch(() => {
    document.getElementById('reads').replaceChildren(el('p', '', 'The reading list did not load.'));
  });

  function postCard(post, when, image) {
    const card = linkTo(el('a', 'daily'), post.url);
    if (image) {
      // An image close to the frame's shape fills it. Any other is shown whole, on a blurred copy of itself.
      const picture = el('div', 'daily-pic');
      for (const layer of ['blur', 'whole']) {
        const img = el('img', layer);
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        img.onerror = () => { picture.remove(); card.classList.remove('has-image'); };
        img.src = image;
        picture.append(img);
      }
      const whole = picture.lastChild;
      const fit = () => {
        const off = whole.naturalWidth / whole.naturalHeight / (picture.clientWidth / picture.clientHeight);
        picture.classList.toggle('snug', off > 0.88 && off < 1.12);
      };
      whole.onload = () => { fit(); picture.classList.add('ready'); };
      new ResizeObserver(fit).observe(picture);
      card.classList.add('has-image');
      card.append(picture);
    }
    const text = el('div', 'daily-text');
    text.append(el('p', 'label', `${post.source} · ${when}`), el('h3', '', post.title), el('span', 'link', 'Read the post ↗'));
    card.append(text);
    return card;
  }
  /* The title settles from left to right out of random characters. */
  let settling = 0;
  function scramble(title, region) {
    cancelAnimationFrame(settling);
    if (reduced) return;
    const text = title.textContent;
    const noise = '#%&*+=?/<>[]{}01';
    const start = performance.now();
    title.style.height = title.offsetHeight + 'px'; // the card keeps its size
    region.setAttribute('aria-busy', 'true');
    const step = (now) => {
      const done = Math.min(1, Math.max(0, now - start) / 650) * text.length;
      title.textContent = [...text].map((c, i) => (i < done || c === ' ' ? c : noise[Math.floor(Math.random() * noise.length)])).join('');
      if (done < text.length) { settling = requestAnimationFrame(step); return; }
      title.style.height = '';
      region.removeAttribute('aria-busy');
    };
    settling = requestAnimationFrame(step);
  }
  load('posts.json').then(({ posts, picks }) => {
    const daily = document.getElementById('daily');
    const shuffle = document.getElementById('shuffle');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format();
    // An image several posts share is a site logo, not a picture of the post.
    const uses = {};
    posts.forEach((p) => { uses[p.image] = (uses[p.image] || 0) + 1; });
    const show = (post, when) => daily.replaceChildren(postCard(post, when, uses[post.image] === 1 && post.image));
    // Without a pick for today (no update for a week), the date still gives everyone the same post.
    let current = posts.find((p) => p.url === picks[today]) || posts[Date.parse(today) / 864e5 % posts.length];
    if (!current) throw new Error('no posts');
    show(current, 'Picked for ' + new Date(today).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' }));
    shuffle.hidden = posts.length < 2;
    shuffle.addEventListener('click', () => {
      const others = posts.filter((p) => p !== current);
      current = others[Math.floor(Math.random() * others.length)];
      show(current, 'Shuffled');
      scramble(daily.querySelector('h3'), daily);
    });
  }).catch(() => {
    document.getElementById('daily').replaceChildren(el('p', '', 'The read of the day did not load.'));
  });

  /* ---------- Command palette ---------- */
  const EMAIL = 'debarshi2933@gmail.com';
  const dialog = document.getElementById('palette');
  const input = document.getElementById('pal-input');
  const list = document.getElementById('pal-list');
  const empty = document.getElementById('pal-empty');

  const jump = (id) => () => document.getElementById(id).scrollIntoView();
  const visit = (url) => () => window.open(url, '_blank', 'noopener');
  const setAll = (selector, open) => () => {
    lists.get(document.querySelector(selector + ' [data-more]'))(open);
    document.querySelectorAll(selector + ' .work').forEach((w) => setOpen(w, open));
  };

  const commands = [
    ['Jump — Now', '№ 1', jump('ch-now')],
    ['Jump — Experience', '№ 2', jump('ch-exp')],
    ['Jump — Projects', '№ 3', jump('ch-proj')],
    ['Jump — Reading', '№ 4', jump('ch-read')],
    ['Jump — Writing', '№ 5', jump('ch-notes')],
    ['Jump — Skills', '№ 6', jump('ch-skills')],
    ['Jump — Education', '№ 7', jump('ch-edu')],
    ['Jump — Honors', '№ 8', jump('ch-ach')],
    ['Jump — Volunteering', '№ 9', jump('ch-vol')],
    ['Jump — Contact', '∞', jump('ct')],
    ['Copy email address', EMAIL, () => navigator.clipboard?.writeText(EMAIL).catch(() => {})],
    ['Open GitHub', '↗', visit('https://github.com/debarshi29')],
    ['Open LinkedIn', '↗', visit('https://linkedin.com/in/debarshi29')],
    ['Open Résumé', 'PDF ↗', visit('resume.pdf')],
    ['Expand all experience', '3 entries', setAll('#ch-exp', true)],
    ['Collapse all experience', 'reset', setAll('#ch-exp', false)],
    ['Expand all projects', '7 entries', setAll('#ch-proj', true)],
    ['Collapse all projects', 'reset', setAll('#ch-proj', false)],
    ['Switch light / dark mode', '◐', toggleTheme],
    ['Back to top', '↑', () => scrollTo({ top: 0 })],
  ];
  /* Not listed anywhere but help. A function runs after its text has been read. */
  const output = document.getElementById('pal-out');
  const secrets = {
    help: 'whoami            man debarshi      sudo hire debarshi\nls                cargo run         ferris\ngit blame         make coffee       rm -rf /\nvim               exit',
    whoami: 'visitor\n\nIf you meant me: Debarshi, GenAI engineer. See man debarshi.',
    'man debarshi': 'DEBARSHI(1)            User Commands            DEBARSHI(1)\n\nNAME\n    debarshi - builds production multi-agent systems\n\nSYNOPSIS\n    debarshi [--agents] [--distributed] [--why]\n\nOPTIONS\n    --why    Ask what the network is actually doing.\n             Always on. Cannot be disabled.\n\nFILES\n    resume.pdf\n\nBUGS\n    Will bring up Rust.',
    'sudo hire debarshi': ['[sudo] password for recruiter: ********\nAccess granted. Taking you to Contact.', jump('ct')],
    'hire debarshi': 'Permission denied. Try sudo.',
    'rm -rf /': 'Nice try.',
    ls: 'now  experience  works  reading  writing  skills\neducation  honors  volunteering  contact  .secrets',
    'cat .secrets': 'cat: .secrets: You are already in it.',
    'cargo run': '   Compiling portfolio v1.0.0\n    Finished in 0.00s, because this is HTML\n     Running `ferris`',
    ferris: '    _~^~^~_\n\\) /  o o  \\ (/\n  \'_   -   _\'\n  / \'-----\' \\\n\nThe other residents of this page are safe. He checked at compile time.',
    'git blame': 'Every line: Debarshi. No co-conspirators found.',
    'make coffee': "make: *** 418 I'm a teapot.  Stop.",
    vim: 'You are now in vim. Good luck.\n\n(Escape works here.)',
    exit: ['Goodbye.', () => {}],
  };
  function print(name) {
    const [text, then] = [].concat(secrets[name]);
    list.replaceChildren();
    shown = [];
    input.removeAttribute('aria-activedescendant');
    output.textContent = `$ ${name}\n${text}`;
    output.hidden = false;
    output.scrollTop = 0;
    if (!then) return;
    const printed = output.textContent;
    setTimeout(() => {
      if (!dialog.open || output.hidden || output.textContent !== printed) return;
      dialog.close();
      then();
    }, 1500);
  }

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
    if (shown[i][3]) { print(shown[i][3]); return; }
    dialog.close();
    shown[i][2]();
  }
  function render() {
    const q = input.value.trim().toLowerCase();
    const secret = q.replace(/\s+/g, ' ');
    output.hidden = true;
    shown = Object.hasOwn(secrets, secret)
      ? [['$ ' + secret, '↵', null, secret]]
      : commands.filter(([label]) => label.toLowerCase().includes(q));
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

  /* ---------- Footnotes ---------- */
  document.querySelectorAll('.fn').forEach((button) => {
    const note = document.getElementById(button.getAttribute('aria-controls'));
    button.addEventListener('click', () => {
      note.hidden = !note.hidden;
      button.setAttribute('aria-expanded', !note.hidden);
    });
  });

  /* ---------- Footer: my local time, and what that probably means ---------- */
  const status = document.getElementById('status');
  function tell() {
    const now = new Date(Date.now() + 198e5); // IST, read through the UTC getters
    const [h, d] = [now.getUTCHours(), now.getUTCDay()];
    const doing = h < 7 ? 'probably asleep'
      : h < 10 ? 'coffee pending'
      : h < 19 && (d === 0 || d === 6) ? 'allegedly off the clock'
      : h < 13 ? 'talking to agents'
      : h < 14 ? 'lunch, probably'
      : h < 19 ? 'debugging something'
      : h < 23 ? 'reading, or pretending to'
      : 'one more commit';
    status.textContent = `${now.toISOString().slice(11, 16)} IST · ${doing}`;
  }
  tell();
  setInterval(tell, 15000);

  /* ---------- Ferris lives on the footer line and does not like being caught ---------- */
  const ferris = document.getElementById('ferris');
  const says = ferris.querySelector('.says');
  const lines = ['Borrowed, not owned.', 'No data races here.', 'unwrap() at your own risk.', 'Memory safe. Emotionally, unclear.', 'Fine, you may borrow me.'];
  let spot = 0.72, said = 0, quiet = 0;
  function scurry() {
    spot = (spot + 0.3 + Math.random() * 0.4) % 1;
    ferris.style.setProperty('--spot', spot.toFixed(3));
    says.textContent = lines[said++ % lines.length];
    // Centred over where he is going, but kept on the page.
    const room = ferris.parentElement.clientWidth;
    const edge = parseFloat(getComputedStyle(ferris.parentElement).paddingLeft);
    const goal = edge + (room - 2 * edge - 44) * spot;
    const wide = says.offsetWidth;
    says.style.left = Math.max(edge, Math.min(goal + 22 - wide / 2, room - edge - wide)) - goal + 'px';
    clearTimeout(quiet);
    quiet = setTimeout(() => { says.textContent = ''; }, 2600);
  }
  let fled = 0;
  ferris.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse' && Date.now() - fled > 900) { fled = Date.now(); scurry(); }
  });
  ferris.addEventListener('click', () => { if (Date.now() - fled > 900) scurry(); });

  /* ---------- Attention: point at a word of the intro ---------- */
  const lead = document.querySelector('.lead');
  const words = [];
  const texts = document.createTreeWalker(lead, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (texts.nextNode()) nodes.push(texts.currentNode);
  for (const node of nodes) {
    node.replaceWith(...node.data.split(/(\s+)/).filter(Boolean).map((part) => {
      if (!/[\p{L}]/u.test(part)) return part;
      const word = el('span', 'w', part);
      words.push(word);
      return word;
    }));
  }
  const caption = el('span', 'heads', 'attention, illustrative: the weights are made up');
  caption.setAttribute('aria-hidden', 'true');
  lead.append(caption);
  const small = /^(and|the|do|it|in|to|also|what|they|between)$/;
  const key = (w) => w.textContent.toLowerCase().replace(/[^\p{L}-]/gu, '');
  function attend(from) {
    lead.classList.toggle('attending', !!from);
    const i = words.indexOf(from);
    const scores = words.map((w, j) => {
      if (i < 0 || i === j) return 0;
      let noise = (i + 1) * 7919 + (j + 1) * 104729; // the same pair always gives the same weight
      noise = ((noise ^ (noise >> 5)) % 100) / 100;
      return Math.exp(1.6 * noise - Math.abs(i - j) / 14
        + (w.closest('strong,em') ? 0.8 : 0) + (key(w) === key(from) ? 1.5 : 0) - (small.test(key(w)) ? 1.2 : 0));
    });
    const most = Math.max(...scores) || 1;
    words.forEach((w, j) => {
      w.style.setProperty('--a', Math.round((scores[j] / most) ** 1.5 * 45) + '%');
      w.classList.toggle('from', i === j);
    });
  }
  lead.addEventListener('pointerover', (e) => { const w = e.target.closest('.w'); if (w) attend(w); });
  lead.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') attend(null); });
  addEventListener('pointerdown', (e) => { if (!lead.contains(e.target)) attend(null); });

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
      setTimeout(() => target.classList.add('done'), 700);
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

  /* ---------- Pointer: a focus frame that wraps whatever is clickable ---------- */
  if (matchMedia('(hover: hover) and (pointer: fine)').matches && !reduced) {
    const dot = document.getElementById('cur-dot');
    const ring = document.getElementById('cur-ring');
    let mx = 0, my = 0, box = null, down = false, frame = 0;
    const around = (w, h) => [mx - w / 2, my - h / 2, w, h];
    const follow = () => {
      frame = 0;
      if (!root.classList.contains('cur-on')) { box = null; return; }
      const under = document.elementFromPoint(mx, my);
      const onPhoto = !!under?.closest('.me div');
      const target = onPhoto ? null : under?.closest('a,button:not(.toggle),.row');
      root.classList.toggle('cur-photo', onPhoto);
      let to = onPhoto ? around(92, 68) : around(28, 28);
      let gap = 0;
      if (target) {
        const { left, top, width, height } = target.getBoundingClientRect();
        to = [left, top, width, height];
        gap = target.matches('.row') ? -6 : 5; // inside a card, outside a button
      }
      if (down) gap -= 4;
      to = [to[0] - gap, to[1] - gap, to[2] + 2 * gap, to[3] + 2 * gap];
      box = box ? box.map((value, i) => value + (to[i] - value) * 0.24) : to;
      ring.style.translate = `${box[0]}px ${box[1]}px`;
      ring.style.width = `${box[2]}px`;
      ring.style.height = `${box[3]}px`;
      // A target can still move or grow under a still pointer, so keep watching it.
      if (target || box.some((value, i) => Math.abs(value - to[i]) > 0.1)) wake();
    };
    const wake = () => { if (!frame) frame = requestAnimationFrame(follow); };
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') { root.classList.remove('cur-on'); return; }
      mx = e.clientX; my = e.clientY;
      root.classList.toggle('cur-on', !dialog.open);
      dot.style.translate = `${mx}px ${my}px`;
      wake();
    }, { passive: true });
    addEventListener('scroll', wake, { passive: true });

    const photo = document.querySelector('.me div');
    const caption = document.querySelector('.me figcaption');
    const takes = [
      'The author, holding still.',
      'The author, overexposed.',
      'The author, eyes closed.',
      'Out of film. Hire me live.',
    ];
    let shot = 0;
    photo.addEventListener('click', () => {
      photo.classList.remove('snap');
      void photo.offsetWidth; // restarts the flash
      photo.classList.add('snap');
      if (shot < takes.length) caption.textContent = `Fig. ${shot + 2}. ${takes[shot++]}`;
    });
    addEventListener('pointerdown', () => { down = true; wake(); });
    addEventListener('pointerup', () => { down = false; wake(); });
    addEventListener('pointercancel', () => { down = false; wake(); });
    root.addEventListener('mouseleave', () => root.classList.remove('cur-on'));
  }
})();
