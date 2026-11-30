// DabbaDesk landing page: reveal on scroll, count numbers up, and play "Sunita aunty ka ek din" as a
// four-round match (Gadbad vs DabbaDesk). No dependencies.
(() => {
  document.documentElement.classList.add('js');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
