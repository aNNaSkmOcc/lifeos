/* Design: Hell, Dunkel oder Automatisch (wie das Gerät). Läuft als normales Skript im <head>,
   damit das richtige Design schon beim ersten Bild steht. Die Wahl bleibt nur auf diesem Gerät. */
(() => {
  const KEY = 'los.theme', COLOR = { light: '#f3f4f1', dark: '#15181a' }, dark = matchMedia('(prefers-color-scheme: dark)');
  let pick = 'auto'; try { pick = localStorage.getItem(KEY) || 'auto'; } catch { /* dann gilt Automatisch */ }
  const apply = () => {
    const now = pick === 'light' || pick === 'dark' ? pick : dark.matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = now;
    document.querySelector('meta[name="theme-color"]').content = COLOR[now];
  };
  window.theme = {
    get: () => pick,
    set: (t) => { pick = t; try { if (t === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch { /* gilt dann bis zum Neuladen */ } apply(); }
  };
  dark.addEventListener('change', apply); apply();
})();
