// Lagu kami: Berpayung Tuhan versi orkestra, melalui pemain YouTube SORA TUNE. Dimuat hanya bila ditekan.
(() => {
  const btn = document.getElementById('btn-lagu-kami'), box = document.getElementById('pemain'), video = document.getElementById('pemain-video');
  if (!btn) return;
  const open = () => {
    const f = document.createElement('iframe');
    f.src = 'https://www.youtube-nocookie.com/embed/9aXkWJdL3mg?autoplay=1&playsinline=1&rel=0&loop=1&playlist=9aXkWJdL3mg';
    f.title = 'Berpayung Tuhan, versi orkestra oleh SORA TUNE';
    f.allow = 'autoplay; encrypted-media; picture-in-picture';
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    video.replaceChildren(f);
    box.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    window.laguMain = true; // jangan muat semula dashboard semasa lagu main
  };
  const close = () => {
    video.replaceChildren();
    box.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    window.laguMain = false;
    btn.focus({ preventScroll: true });
  };
  btn.addEventListener('click', () => box.hidden ? open() : close());
  document.getElementById('pemain-tutup').addEventListener('click', close);
})();
