// Apply a saved light/dark choice before the page paints (otherwise the page follows the phone's setting).
try {
  const t = localStorage.getItem('dd-landing-theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch { /* storage blocked: follow the system setting */ }
