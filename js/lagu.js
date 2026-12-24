// Lagu latar: "Seri Pelamin", gubahan asal untuk Aisyah & Zuhair. Main sendiri; jika pelayar menyekat, mula pada sentuhan pertama.
(() => {
  const btn = document.getElementById('btn-lagu');
  if (!btn) return;
  let audio = null, on = false, fade = 0;

  // Ikon kecil hanya muncul selepas lagu mula, untuk senyapkan atau sambung semula
  const paint = () => {
    const label = on ? 'Senyapkan lagu' : 'Sambung lagu';
    btn.textContent = on ? '🔊' : '🔇';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    if (on) btn.hidden = false;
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
  // Setiap kali dibuka atau di-refresh, lagu main. Kecuali dashboard muat semula sendiri
  // untuk versi baharu semasa lagu disenyapkan: kekal senyap sekali itu sahaja.
  const remember = v => { window.laguSenyap = v === 'off'; };
  const stopped = () => {
    try { const off = sessionStorage.getItem('wedding_lagu') === 'kekal'; sessionStorage.removeItem('wedding_lagu'); return off; } catch (e) { return false; }
  };

  const play = async () => {
    if (!audio) {
      audio = new Audio('assets/lagu-seri-pelamin.m4a');
      audio.loop = true;
      audio.addEventListener('pause', () => { if (on && !document.hidden) { on = false; paint(); } });
    }
    on = true;
    audio.volume = 0;
    try { await audio.play(); if (on) { paint(); fadeTo(0.8); } return true; }
    catch (e) { on = false; paint(); return false; }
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
    if (busy || on || (ev.target.closest && ev.target.closest('#btn-lagu, #btn-lagu-kami'))) return;
    busy = true;
    if (await play()) disarm();
    busy = false;
  };
  function disarm() { gestures.forEach(g => document.removeEventListener(g, first, true)); }
  if (stopped()) { btn.hidden = false; remember('off'); paint(); } else {
    gestures.forEach(g => document.addEventListener(g, first, true));
    if (!document.hidden) { busy = true; play().then(ok => { busy = false; if (ok) disarm(); }); }
  }

  // Lagu kami: pemain rasmi YouTube. Lagu latar berhenti dahulu dan sambung semula bila pemain ditutup.
  const kami = document.getElementById('btn-lagu-kami'), box = document.getElementById('pemain'), video = document.getElementById('pemain-video');
  let resume = false;
  const openVideo = () => {
    disarm();
    resume = on || !audio;
    if (on) { on = false; paint(); clearInterval(fade); audio.pause(); }
    btn.hidden = true;
    const f = document.createElement('iframe');
    f.src = 'https://www.youtube-nocookie.com/embed/9aXkWJdL3mg?autoplay=1&playsinline=1&rel=0&loop=1&playlist=9aXkWJdL3mg';
    f.title = 'Berpayung Tuhan, versi orkestra oleh SORA TUNE';
    f.allow = 'autoplay; encrypted-media; picture-in-picture';
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    video.replaceChildren(f);
    box.hidden = false;
    kami.setAttribute('aria-expanded', 'true');
    window.laguMain = true;
  };
  const closeVideo = () => {
    video.replaceChildren();
    box.hidden = true;
    kami.setAttribute('aria-expanded', 'false');
    window.laguMain = false;
    if (audio) btn.hidden = false;
    if (resume) play();
    kami.focus({ preventScroll: true });
  };
  kami.addEventListener('click', () => box.hidden ? openVideo() : closeVideo());
  document.getElementById('pemain-tutup').addEventListener('click', closeVideo);

  // Berhenti bila tukar aplikasi, sambung bila kembali
  document.addEventListener('visibilitychange', () => {
    if (!audio || !on) return;
    if (document.hidden) audio.pause();
    else audio.play().catch(() => { on = false; paint(); });
  });
})();
