// Lagu latar: "Dua Hati", gubahan asal untuk Aisyah & Zuhair. Hanya dimuat turun dan berbunyi apabila butang ditekan.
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
  const play = async () => {
    if (!audio) {
      audio = new Audio('assets/lagu-dua-hati.m4a');
      audio.loop = true;
      audio.addEventListener('pause', () => { if (on && !document.hidden) { on = false; paint(); } });
    }
    on = true;
    paint('Memuatkan...');
    audio.volume = 0;
    try { await audio.play(); if (on) { paint(); fadeTo(0.8); } }
    catch (e) { on = false; paint('Lagu tidak dapat dimainkan'); }
  };
  btn.addEventListener('click', () => {
    if (!on) { play(); return; }
    on = false;
    paint();
    fadeTo(0, () => audio.pause());
  });
  // Berhenti bila tukar aplikasi, sambung bila kembali
  document.addEventListener('visibilitychange', () => {
    if (!audio || !on) return;
    if (document.hidden) audio.pause();
    else audio.play().catch(() => { on = false; paint(); });
  });
})();
