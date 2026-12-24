// Lagu dashboard untuk semua orang, melalui pemain rasmi YouTube di bawah gambar pengantin.
// Main sendiri sebaik dashboard dibuka; jika pelayar menyekat bunyi, mula pada sentuhan pertama.
// YouTube: main sendiri hanya apabila lebih separuh pemain kelihatan.
// Lagu peribadi peranti (lagu.js) diutamakan.
(() => {
  const VIDEO = '9aXkWJdL3mg';
  const card = document.getElementById('lagu-yt'), btn = document.getElementById('btn-lagu');
  if (!card || !btn) return;
  let player = null, ready = false, on = false, allowed = false, resume = false, armed = false, seen = false;

  const paint = () => {
    if (!allowed) return;
    const label = on ? 'Senyapkan lagu' : 'Main lagu';
    btn.textContent = on ? '🔊' : '🎵';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.hidden = !ready;
    window.laguMain = on;
  };
  const start = () => { player.setVolume(60); player.playVideo(); };
  const toggle = () => {
    if (!allowed || !ready) return;
    resume = false;
    disarm();
    window.laguSenyap = on;
    if (on) player.pauseVideo(); else start();
  };

  const auto = () => { if (armed && ready && allowed && !on && seen && !document.hidden) start(); };
  const gestures = ['pointerup', 'touchend', 'click', 'keydown'];
  const first = ev => { if (!(ev.target.closest && ev.target.closest('#btn-lagu, #lagu-yt, #lagu-pilih'))) auto(); };
  const arm = () => { if (!armed) { armed = true; gestures.forEach(g => document.addEventListener(g, first, true)); } };
  function disarm() { armed = false; gestures.forEach(g => document.removeEventListener(g, first, true)); }
  new IntersectionObserver(e => { seen = e[e.length - 1].intersectionRatio > .5; auto(); }, { threshold: [0, .51, 1] }).observe(card.querySelector('.lagu-yt-kotak'));

  // Berhenti bila tukar aplikasi, sambung bila kembali
  document.addEventListener('visibilitychange', () => {
    if (!ready || !allowed) return;
    if (document.hidden) { if (on) { resume = true; player.pauseVideo(); } }
    else if (resume) { resume = false; start(); }
  });

  const load = () => {
    if (player || document.getElementById('yt-api')) return;
    window.onYouTubeIframeAPIReady = () => {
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
            arm();
            auto();
          },
          onStateChange: e => {
            if (e.data === 1) { on = true; window.laguSenyap = false; disarm(); if (!allowed) player.pauseVideo(); }
            else if (e.data === 2) on = false;
            else return;
            paint();
          },
          onError: () => { card.hidden = btn.hidden = true; allowed = on = window.laguMain = false; }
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
      if (yes) { load(); if (player) card.hidden = false; if (ready) { paint(); arm(); auto(); } }
      else { disarm(); resume = false; if (ready && on) player.pauseVideo(); on = false; card.hidden = true; }
    }
  };
})();
