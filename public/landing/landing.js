// DabbaDesk landing page: theme toggle, the hero's voice wave, scroll reveal, number count-up, and
// the scroll-driven chapters and the before/after splits. No dependencies.
(() => {
  document.documentElement.classList.add('js');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = document.documentElement;

  // ---------- light by default; the toggle switches to dark and remembers it ----------
  const themeBtn = document.querySelector('.theme');
  if (themeBtn) themeBtn.addEventListener('click', () => {
    const current = root.dataset.theme === 'dark' ? 'dark' : 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('dd-landing-theme-v2', next); } catch { /* not saved; fine */ }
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
      const dark = root.dataset.theme === 'dark';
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


  // ---------- scroll-driven chapters: § 01 corridor and § 04 pinned steps ----------
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const progressOf = (el) => { const r = el.getBoundingClientRect(); const span = r.height - window.innerHeight; return span > 0 ? clamp01(-r.top / span) : 0; };
  const problem = document.getElementById('problem');
  const corridor = problem && problem.querySelector('.corridor');
  const caps = problem ? [...problem.querySelectorAll('.cap')] : [];
  const steps = document.getElementById('kaise');
  const stTexts = steps ? [...steps.querySelectorAll('.st')] : [];
  const stFrags = steps ? [...steps.querySelectorAll('.frag')] : [];
  const stBar = steps ? [...steps.querySelectorAll('.pin-bar li')] : [];
  let stepNow = -1;
  const onScroll = () => {
    if (corridor) {
      const pr = reduce ? 0.9 : progressOf(problem);
      corridor.style.setProperty('--p', pr.toFixed(4));
      caps[0] && caps[0].classList.toggle('show', pr > 0.03 && pr < 0.34);
      caps[1] && caps[1].classList.toggle('show', pr >= 0.38 && pr < 0.66);
      caps[2] && caps[2].classList.toggle('show', pr >= 0.72);
    }
    if (steps && !reduce) {
      const k = Math.min(3, Math.floor(progressOf(steps) * 4));
      if (k !== stepNow) {
        stepNow = k;
        stTexts.forEach((e, i) => e.classList.toggle('on', i === k));
        stFrags.forEach((e, i) => e.classList.toggle('on', i === k));
        stBar.forEach((e, i) => { e.classList.toggle('on', i === k); e.classList.toggle('done', i < k); });
      }
    }
  };
  let ticking = false;
  window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; onScroll(); }); } }, { passive: true });
  window.addEventListener('resize', onScroll);
  onScroll();

  // ---------- § 03 the diary: the pointer is a spotlight; on touch screens it drifts by itself ----------
  const wrap = document.querySelector('.reveal-wrap');
  const messy = wrap && wrap.querySelector('.messy');
  if (wrap && messy) {
    let manual = false, t = 0, drifting = true;
    const place = (x, y) => { messy.style.setProperty('--mx', `${x}px`); messy.style.setProperty('--my', `${y}px`); };
    wrap.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      manual = true; const r = messy.getBoundingClientRect(); place(e.clientX - r.left, e.clientY - r.top);
    });
    wrap.addEventListener('pointerleave', () => { manual = false; });
    const drift = () => {
      if (!manual) { t += 0.012; const r = messy.getBoundingClientRect(); place(r.width * (0.5 + 0.32 * Math.sin(t * 1.3)), r.height * (0.48 + 0.34 * Math.sin(t * 0.9 + 1))); }
      if (drifting) requestAnimationFrame(drift);
    };
    if (!reduce) {
      new IntersectionObserver((entries) => {
        const vis = entries.some((e) => e.isIntersecting);
        if (vis && !drifting) { drifting = true; requestAnimationFrame(drift); }
        if (!vis) drifting = false;
      }).observe(wrap);
      requestAnimationFrame(drift);
    }
  }

  // ---------- § 06 languages: the same change, five ways ----------
  const langName = document.querySelector('[data-lang-name]');
  const langSay = document.querySelector('[data-lang-say]');
  if (langName && langSay && !reduce) {
    const langs = [
      ['Hinglish', '“Rohit ka kal lunch cancel.”', ''],
      ['हिंदी · Hindi', '“रोहित का कल का लंच कैंसल।”', 'deva'],
      ['ગુજરાતી · Gujarati', '“રોહિતનું કાલનું ટિફિન કેન્સલ.”', 'gu'],
      ['मराठी · Marathi', '“रोहितचा उद्याचा डबा रद्द.”', 'deva'],
      ['English', '“Cancel Rohit’s lunch tomorrow.”', ''],
    ];
    let li = 0;
    setInterval(() => {
      li = (li + 1) % langs.length;
      langSay.style.opacity = 0;
      setTimeout(() => { const [n, say, cls] = langs[li]; langName.textContent = n; langSay.textContent = say; langSay.className = `lc-say ${cls}`; langSay.style.opacity = 1; }, 300);
    }, 2600);
  }

  // ---------- § 05 her day: scroll walks the day, the pointer moves the pehle | ab split ----------
  const din = document.getElementById('din');
  if (din) {
    const moments = [...din.querySelectorAll('.moment')];
    const stops = [...din.querySelectorAll('[data-stop]')];
    const pin = din.querySelector('.din-pin');
    let now = -1;
    const show = (k) => {
      if (k === now) return; now = k;
      moments.forEach((m, i) => m.classList.toggle('on', i === k));
      stops.forEach((s2, i) => s2.classList.toggle('on', i === k));
    };
    const onDin = () => {
      const pd = reduce ? 0 : progressOf(din);
      pin.style.setProperty('--d', pd.toFixed(4));
      show(Math.min(3, Math.round(pd * 3)));
    };
    window.addEventListener('scroll', () => requestAnimationFrame(onDin), { passive: true });
    window.addEventListener('resize', onDin);
    onDin();
    // the split follows the pointer; with no pointer it sways gently so people see it can move
    const cmps = [...din.querySelectorAll('.cmp')];
    const manual = new WeakMap();
    cmps.forEach((c) => {
      const set = (e) => { const r = c.getBoundingClientRect(); const x = Math.max(4, Math.min(96, ((e.clientX - r.left) / r.width) * 100)); c.style.setProperty('--split', `${x}%`); manual.set(c, performance.now()); };
      c.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch' || e.buttons) set(e); });
      c.addEventListener('pointerdown', set);
    });
    let swayOn = false;
    const sway = (t) => {
      cmps.forEach((c) => { const last = manual.get(c) || 0; if (performance.now() - last > 2500) c.style.setProperty('--split', `${50 + 22 * Math.sin(t / 1400)}%`); });
      if (swayOn) requestAnimationFrame(sway);
    };
    if (!reduce) new IntersectionObserver((en) => {
      const vis = en.some((e) => e.isIntersecting);
      if (vis && !swayOn) { swayOn = true; requestAnimationFrame(sway); }
      if (!vis) swayOn = false;
    }).observe(din);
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
