// Lagu kami: Berpayung Tuhan versi orkestra, pemain YouTube SORA TUNE.
// Cuba main sendiri bila dibuka; jika pelayar menyekat bunyi, cuba lagi pada sentuhan pertama.
(() => {
  const box = document.getElementById('pemain'), video = document.getElementById('pemain-video');
  if (!box) return;
  const HOST = 'https://www.youtube-nocookie.com', ID = '9aXkWJdL3mg';
  const gestures = ['pointerup', 'touchend', 'click', 'keydown'];
  const f = document.createElement('iframe');
  const send = msg => { try { f.contentWindow.postMessage(JSON.stringify(msg), HOST); } catch (e) {} };
  const play = () => send({ event: 'command', func: 'playVideo', args: [] });
  const disarm = () => gestures.forEach(g => document.removeEventListener(g, play, true));

  f.src = `${HOST}/embed/${ID}?autoplay=1&playsinline=1&rel=0&loop=1&playlist=${ID}&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
  f.title = 'Berpayung Tuhan, versi orkestra oleh SORA TUNE';
  f.allow = 'autoplay; encrypted-media; picture-in-picture';
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.addEventListener('load', () => { send({ event: 'listening', id: 'lagu', channel: 'widget' }); play(); });

  // YouTube memberitahu keadaan pemain: 1 = sedang main
  window.addEventListener('message', ev => {
    if (ev.origin !== HOST || ev.source !== f.contentWindow) return;
    let d; try { d = JSON.parse(ev.data); } catch (e) { return; }
    const state = d.event === 'onStateChange' ? d.info : d.info && d.info.playerState;
    if (state === undefined || state === null) return;
    window.laguMain = state === 1;
    if (state === 1) disarm();
  });

  gestures.forEach(g => document.addEventListener(g, play, true));
  document.getElementById('pemain-tutup').addEventListener('click', () => {
    disarm();
    video.replaceChildren();
    box.hidden = true;
    window.laguMain = false;
  });
  video.appendChild(f);
  box.hidden = false;
})();
