/* Makluman dan tatacara letak dashboard di Home Screen */
(() => {
  const KEY = 'wedding_homescreen_tutup';
  const note = document.getElementById('hs-note');
  const modal = document.getElementById('hs-modal');
  const install = document.getElementById('hs-install');
  if (!note || !modal) return;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const link = document.getElementById('hs-link');
  let closed = false;
  let prompt = null;
  try { closed = localStorage.getItem(KEY) === '1'; } catch (e) {}

  note.hidden = installed || closed || !(ios || android);
  link.hidden = installed;

  const show = device => {
    modal.querySelectorAll('[data-device]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.device === device)));
    modal.querySelectorAll('[data-steps]').forEach(s => { s.hidden = s.dataset.steps !== device; });
  };
  const open = () => { show(ios ? 'iphone' : android ? 'android' : 'mac'); modal.classList.add('active'); };
  const dismiss = () => { note.hidden = true; try { localStorage.setItem(KEY, '1'); } catch (e) {} };

  modal.querySelectorAll('[data-device]').forEach(b => b.addEventListener('click', () => show(b.dataset.device)));
  document.getElementById('hs-open').addEventListener('click', open);
  link.addEventListener('click', open);
  document.getElementById('hs-close').addEventListener('click', dismiss);

  // Android membenarkan pemasangan terus dengan satu butang
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; install.hidden = false; });
  install.addEventListener('click', async () => {
    if (!prompt) return;
    prompt.prompt();
    const { outcome } = await prompt.userChoice;
    prompt = null;
    install.hidden = true;
    if (outcome === 'accepted') { dismiss(); modal.classList.remove('active'); }
  });
  addEventListener('appinstalled', dismiss);
})();
