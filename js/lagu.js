// Lagu latar: "Dua Hati", gubahan asal untuk Aisyah & Zuhair. Main sendiri; jika pelayar menyekat, mula pada sentuhan pertama.
(() => {
  const btn = document.getElementById('btn-lagu');
  if (!btn) return;
  let audio = null, on = false, fade = 0;

  const paint = text => {
    btn.setAttribute('aria-pressed', on);
    btn.querySelector('span').textContent = on ? '⏸️' : '🎵';
    btn.querySelector('b').textContent = text || (on ? 'Hentikan lagu' : 'Pasang lagu');
    window.laguMain = on;
  };
  // Kuat dan perlahan beransur-ansur (iPhone kekal ikut butang kelantangan telefon)
  const fadeTo = (to, done) => {
    clearInterval(fade);
    fade = setInterval(() => {
      const next = audio.volume + (to > audio.volume ? 0.05 : -0.08);
      const end = to > audio.volume ? next >= to : next <= to;
      audio.volume = Math.min(1, Math.max(0, end ? to : next));
      if (end || Math.abs(audio.volume - to) < 0.01) { clearInterval(fade); if (done) done(); }
    }, 50);
  };
  // Pilihan "Hentikan lagu" diingati pada peranti ini
  const remember = v => { try { localStorage.setItem('wedding_lagu', v); } catch (e) {} };
  const stopped = () => { try { return localStorage.getItem('wedding_lagu') === 'off'; } catch (e) { return false; } };

  const play = async auto => {
    if (!audio) {
      audio = new Audio('assets/lagu-dua-hati.m4a');
      audio.loop = true;
      audio.addEventListener('pause', () => { if (on && !document.hidden) { on = false; paint(); } });
    }
    on = true;
    if (!auto) paint('Memuatkan...');
    audio.volume = 0;
    try { await audio.play(); if (on) { paint(); fadeTo(0.8); } return true; }
    catch (e) { on = false; paint(auto ? '' : 'Lagu tidak dapat dimainkan'); return false; }
  };
  btn.addEventListener('click', () => {
    disarm();
    if (!on) { remember('on'); play(); return; }
    remember('off');
    on = false;
    paint();
    fadeTo(0, () => audio.pause());
  });
  // Main sendiri
  const gestures = ['pointerup', 'touchend', 'click', 'keydown'];
  let busy = false;
  const first = async ev => {
    if (busy || on || (ev.target.closest && ev.target.closest('#btn-lagu'))) return;
    busy = true;
    if (await play(true)) disarm();
    busy = false;
  };
  function disarm() { gestures.forEach(g => document.removeEventListener(g, first, true)); }
  if (!stopped()) {
    gestures.forEach(g => document.addEventListener(g, first, true));
    if (!document.hidden) { busy = true; play(true).then(ok => { busy = false; if (ok) disarm(); }); }
  }

  // Berhenti bila tukar aplikasi, sambung bila kembali
  document.addEventListener('visibilitychange', () => {
    if (!audio || !on) return;
    if (document.hidden) audio.pause();
    else audio.play().catch(() => { on = false; paint(); });
  });
})();
