// Lagu dashboard untuk semua orang: dimainkan terus daripada YouTube melalui pemain rasminya (kekal kelihatan).
// Pemain berada di hujung laman. Semasa lagu mula ia muncul sebentar di bucu skrin (syarat YouTube: mesti kelihatan
// ketika mula), kemudian kembali ke hujung laman dan lagu terus main di semua bahagian.
// Cuba main sendiri; jika pelayar menyekat, mula pada sentuhan pertama. Lagu peribadi peranti (lagu.js) diutamakan.
(() => {
  const VIDEO = '9aXkWJdL3mg';
  const card = document.getElementById('lagu-yt'), btn = document.getElementById('btn-lagu');
  if (!card || !btn) return;
  let player = null, ready = false, on = false, allowed = false, armed = false, resume = false, userOff = false, dock = 0;

  const canStart = () => ready && allowed && !document.hidden;
  const show = () => { clearTimeout(dock); card.classList.add('mula'); };
  const tuck = ms => { clearTimeout(dock); dock = setTimeout(() => card.classList.remove('mula'), ms); };
  const paint = () => {
    if (!allowed) return;
    const label = on ? 'Senyapkan lagu' : 'Main lagu';
    btn.textContent = on ? '🔊' : '🔇';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    if (ready) btn.hidden = false;
    window.laguMain = on;
  };
  const start = () => { if (ready && allowed) { show(); player.setVolume(60); player.playVideo(); } };
  const toggle = () => {
    if (!ready) return;
    disarm();
    userOff = on;
    window.laguSenyap = on;
    resume = false;
    if (on) { player.pauseVideo(); tuck(0); } else start();
  };

  const gestures = ['pointerup', 'touchend', 'click', 'keydown'];
  const first = ev => {
    if (on || !canStart() || (ev.target.closest && ev.target.closest('#btn-lagu, #lagu-yt, #lagu-pilih'))) return;
    start();
  };
  const arm = () => { if (!armed) { armed = true; gestures.forEach(g => document.addEventListener(g, first, true)); } };
  function disarm() { armed = false; gestures.forEach(g => document.removeEventListener(g, first, true)); }

  // Berhenti bila tukar aplikasi, sambung bila kembali
  const follow = () => {
    if (!ready || !allowed) return;
    if (document.hidden) { if (on) { resume = true; player.pauseVideo(); } }
    else if (resume) { resume = false; start(); }
  };
  document.addEventListener('visibilitychange', follow);

  const load = () => {
    if (player || document.getElementById('yt-api')) return;
    const before = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (before) before();
      card.hidden = !allowed;
      player = new YT.Player('lagu-yt-video', {
        host: 'https://www.youtube-nocookie.com', videoId: VIDEO, width: '100%', height: '100%',
        playerVars: { playsinline: 1, loop: 1, playlist: VIDEO, rel: 0, origin: location.origin },
        events: {
          onReady: () => {
            ready = true;
            paint();
            let still = false;
            try { still = sessionStorage.getItem('wedding_lagu') === 'kekal'; sessionStorage.removeItem('wedding_lagu'); } catch (e) {}
            if (still) { window.laguSenyap = true; return; }
            show();
            arm();
            setTimeout(() => { if (canStart() && !on && !userOff) start(); }, 400);
          },
          onStateChange: e => {
            if (e.data === 1) { on = true; userOff = false; window.laguSenyap = false; disarm(); tuck(4000); if (!allowed) player.pauseVideo(); }
            else if (e.data === 2) { on = false; if (!resume && !document.hidden) window.laguSenyap = true; }
            else return;
            paint();
          },
          onError: () => { card.hidden = true; allowed = false; btn.hidden = true; window.laguMain = false; disarm(); }
        }
      });
    };
    document.head.append(Object.assign(document.createElement('script'), { id: 'yt-api', src: 'https://www.youtube.com/iframe_api', async: true }));
  };

  // lagu.js memberitahu sama ada peranti ini guna lagu sendiri
  window.laguKongsi = {
    toggle,
    set(yes) {
      if (allowed === yes) return;
      allowed = yes;
      if (yes) { load(); if (player) card.hidden = false; if (ready) { paint(); show(); arm(); } }
      else { disarm(); resume = false; tuck(0); if (ready && on) player.pauseVideo(); on = false; card.hidden = true; }
    }
  };
})();
