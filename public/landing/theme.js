// Apply a saved light/dark choice before the page paints (the page is light unless the visitor picked dark).
try {
  const t = localStorage.getItem('dd-landing-theme-v2');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch { /* storage blocked: follow the system setting */ }
