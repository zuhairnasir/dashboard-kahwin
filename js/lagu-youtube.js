// Lagu dashboard untuk semua orang, melalui pemain rasmi YouTube yang duduk di hujung laman.
// Mula hanya bila ikon lagu di atas atau pemain itu sendiri ditekan (YouTube tidak benarkan main sendiri jika pemain tidak kelihatan).
// Lagu peribadi peranti (lagu.js) diutamakan.
(() => {
  const VIDEO = '9aXkWJdL3mg';
  const card = document.getElementById('lagu-yt'), btn = document.getElementById('btn-lagu');
  if (!card || !btn) return;
  let player = null, ready = false, on = false, allowed = false, resume = false;

  const paint = () => {
    if (!allowed) return;
    const label = on ? 'Senyapkan lagu' : 'Main lagu';
    btn.textContent = on ? '🔊' : '🔇';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.hidden = !ready;
    window.laguMain = on;
  };
  const start = () => { player.setVolume(60); player.playVideo(); };
  const toggle = () => {
    if (!allowed || !ready) return;
    resume = false;
    if (on) player.pauseVideo(); else start();
  };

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
          onReady: () => { ready = true; paint(); },
          onStateChange: e => {
            if (e.data === 1) { on = true; if (!allowed) player.pauseVideo(); }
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
      if (yes) { load(); if (player) card.hidden = false; if (ready) paint(); }
      else { resume = false; if (ready && on) player.pauseVideo(); on = false; card.hidden = true; }
    }
  };
})();
