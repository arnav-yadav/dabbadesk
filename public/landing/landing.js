// DabbaDesk landing page: theme toggle, the hero's voice wave, scroll reveal, number count-up, and
// "Sunita aunty ka ek din" played as a four-round match (Gadbad vs DabbaDesk). No dependencies.
(() => {
  document.documentElement.classList.add('js');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = document.documentElement;

  // ---------- light / dark (follows the phone unless the visitor picks one) ----------
  const themeBtn = document.querySelector('.theme');
  if (themeBtn) themeBtn.addEventListener('click', () => {
    const current = root.dataset.theme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = current === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('dd-landing-theme', next); } catch { /* not saved; fine */ }
  });

  // ---------- the hero's voice wave: particles flowing through the hisaab sheet ----------
  const canvas = document.querySelector('.voicewave');
  if (canvas && canvas.getContext) {
    const ctx = canvas.getContext('2d');
    const N = 1600;
    const parts = Array.from({ length: N }, () => ({ x: Math.random(), v: 0.035 + Math.random() * 0.05, o: (Math.random() * 2 - 1), p: Math.random() * 6.28, s: 1.3 + Math.random() * 1.7 }));
    let W = 0, H = 0, dpr = 1, running = true, t0 = performance.now();
    const size = () => { dpr = Math.min(2, window.devicePixelRatio || 1); W = canvas.clientWidth; H = canvas.clientHeight; canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    size(); window.addEventListener('resize', size);
    const draw = (now) => {
      const t = (now - t0) / 1000;
      const cycle = t % 9;                                  // same 9 s clock as the sheet's handwriting
      const speaking = cycle < 5.2 ? 1 : 0.22;
      ctx.clearRect(0, 0, W, H);
      const dark = root.dataset.theme === 'dark' || (!root.dataset.theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
      ctx.fillStyle = dark ? '#E9B35A' : '#E07A12';
      for (const q of parts) {
        const x = (q.x + t * q.v * (reduce ? 0 : 1)) % 1;
        const edge = Math.pow(Math.sin(Math.PI * x), 1.3);
        const voice = 0.3 + 0.7 * speaking * (0.55 + 0.45 * Math.sin(x * 11 + t * 3.1));
        const y = Math.sin(x * 6.28 * 2.2 - t * 2.4 + q.p * 0.15) * 0.55 + Math.sin(x * 6.28 * 5.1 + t * 1.7) * 0.25;
        const Y = H / 2 + (y * voice + q.o * 0.28 * voice) * edge * H * 0.5;
        ctx.globalAlpha = Math.min(1, (0.45 + 0.6 * (1 - Math.abs(q.o))) * (0.35 + 0.65 * edge));
        ctx.fillRect(x * W, Y, q.s, q.s);
      }
      ctx.globalAlpha = 1;
      if (running && !reduce) requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
    if ('IntersectionObserver' in window && !reduce) {
      new IntersectionObserver((entries) => {
        const vis = entries.some((e) => e.isIntersecting);
        if (vis && !running) { running = true; requestAnimationFrame(draw); }
        if (!vis) running = false;
      }).observe(canvas);
    }
  }

  // ---------- the arena (skipped for reduced motion: all four rounds then simply show one after another) ----------
  const arena = document.getElementById('arena');
  if (arena && !reduce) {
    const rows = [...arena.querySelectorAll('.row')];
    const tabs = [...arena.querySelectorAll('[data-go]')];
    const card = arena.querySelector('.title-card');
    const ko = arena.querySelector('.ko');
    const rno = arena.querySelector('[data-rno]');
    const score = arena.querySelector('[data-score]');
    let timers = [];
    const clear = () => { timers.forEach(clearTimeout); timers = []; };
    const later = (ms, fn) => timers.push(setTimeout(fn, ms));
    // restart a round's little animations from their first frame
    const restart = (row) => row.querySelectorAll('svg').forEach((svg) => svg.replaceWith(svg.cloneNode(true)));
    const setScore = (n) => { score.textContent = n; score.classList.remove('bump'); void score.offsetWidth; score.classList.add('bump'); };

    const play = (n) => {
      clear();
      ko.classList.remove('show');
      rows.forEach((r, k) => { r.classList.toggle('active', k === n); r.classList.remove('done', 'hit', 'waiting'); });
      tabs.forEach((t, k) => { t.classList.toggle('active', k === n); t.classList.toggle('won', k < n); t.setAttribute('aria-current', k === n ? 'step' : 'false'); });
      rno.textContent = n + 1;
      score.textContent = n;
      arena.style.setProperty('--tension', `${(n + 1) * 25}%`);
      card.querySelector('.tc-round').textContent = `Round ${n + 1}`;
      card.querySelector('.tc-name').textContent = rows[n].dataset.name;
      card.classList.remove('show'); void card.offsetWidth; card.classList.add('show');
      rows[n].classList.add('waiting');
      later(1300, () => { rows[n].classList.remove('waiting'); restart(rows[n]); });          // fight!
      later(1300 + 5600, () => { rows[n].classList.add('done', 'hit'); tabs[n].classList.add('won'); setScore(n + 1); });
      later(1300 + 5600 + 1700, () => (n < rows.length - 1 ? play(n + 1) : finale()));
    };
    const finale = () => {
      arena.style.setProperty('--tension', '0%');
      ko.classList.add('show');
      later(5200, () => play(0));
    };

    arena.classList.add('on');
    tabs.forEach((t, k) => t.addEventListener('click', () => play(k)));
    rows[0].classList.add('active');
    // start the match when the arena comes into view
    if ('IntersectionObserver' in window) {
      const start = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { start.disconnect(); play(0); }
      }, { threshold: 0.35 });
      start.observe(arena);
    } else play(0);
  }

  // ---------- reveal on scroll and count numbers up ----------
  const items = document.querySelectorAll('.reveal, em.ink');
  if (reduce || !('IntersectionObserver' in window)) {
    items.forEach((el) => el.classList.add('in'));
    return;
  }
  const countUp = (el) => {
    const end = parseFloat(el.dataset.count);
    const decimals = Number(el.dataset.decimals || 0);
    if (!end) return;
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / 1100);
      el.textContent = (end * (1 - Math.pow(1 - t, 3))).toFixed(decimals);
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('in');
      entry.target.querySelectorAll('[data-count]').forEach(countUp);
      io.unobserve(entry.target);
    });
  }, { threshold: 0.15 });
  items.forEach((el, i) => { el.style.transitionDelay = `${(i % 3) * 80}ms`; io.observe(el); });
})();
