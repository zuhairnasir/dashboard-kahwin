// Lagu peribadi: fail yang dipilih pengguna disimpan dalam peranti ini sahaja (IndexedDB), tidak dimuat naik.
// Main sendiri bila dibuka; jika pelayar menyekat, mula pada sentuhan pertama.
(() => {
  const btn = document.getElementById('btn-lagu'), pick = document.getElementById('lagu-pilih'), drop = document.getElementById('lagu-buang'), file = document.getElementById('lagu-fail');
  if (!btn || !window.indexedDB) return;
  let song = null;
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
    if (!song) return false;
    if (!audio) {
      audio = new Audio(URL.createObjectURL(song));
      audio.loop = true;
      audio.addEventListener('pause', () => { if (on && !document.hidden) { on = false; paint(); } });
    }
    on = true;
    audio.volume = 0;
    try { await audio.play(); if (on) { paint(); fadeTo(0.8); } return true; }
    catch (e) { on = false; paint(); return false; }
  };
  btn.addEventListener('click', () => {
    if (!song) { if (window.laguKongsi) window.laguKongsi.toggle(); return; }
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
    if (await play()) disarm();
    busy = false;
  };
  function disarm() { gestures.forEach(g => document.removeEventListener(g, first, true)); }
  const arm = () => gestures.forEach(g => document.addEventListener(g, first, true));

  // ---- Simpanan dalam peranti ----
  const store = (mode, run) => new Promise((ok, no) => {
    const open = indexedDB.open('wedding_lagu', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('fail');
    open.onerror = () => no(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('fail', mode), q = run(tx.objectStore('fail'));
      tx.oncomplete = () => { db.close(); ok(q.result); };
      tx.onerror = tx.onabort = () => { db.close(); no(tx.error); };
    };
  });
  const say = (text, type) => window.dashboardApp && window.dashboardApp.showToast && window.dashboardApp.showToast(text, type || 'success');
  const label = () => { pick.textContent = song ? '🎵 Tukar lagu' : '🎵 Pilih lagu untuk peranti ini'; drop.hidden = !song; if (window.laguKongsi) window.laguKongsi.set(!song); };
  const reset = () => { on = false; window.laguMain = false; clearInterval(fade); if (audio) { audio.pause(); URL.revokeObjectURL(audio.src); audio = null; } btn.hidden = true; };

  pick.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    if (!/^audio\//.test(f.type) && !/\.(mp3|m4a|aac|wav)$/i.test(f.name)) { say('Pilih fail lagu, contohnya MP3.', 'warning'); return; }
    if (f.size > 30 * 1024 * 1024) { say('Fail terlalu besar. Pilih lagu bawah 30 MB.', 'warning'); return; }
    reset();
    const data = await f.arrayBuffer();
    song = new Blob([data], { type: f.type || 'audio/mpeg' });
    label();
    disarm();
    const playing = await play();
    if (!playing) arm();
    try {
      await store('readwrite', s => s.put({ data, type: song.type, name: f.name }, 'lagu'));
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
      say(`"${f.name}" akan main sendiri di peranti ini.`);
    } catch (e) { say('Lagu main sekarang, tetapi tidak dapat disimpan di peranti ini.', 'warning'); }
  });
  drop.addEventListener('click', async () => {
    reset();
    song = null;
    disarm();
    label();
    try { await store('readwrite', s => s.delete('lagu')); } catch (e) {}
    say('Lagu dibuang dari peranti ini.');
  });

  store('readonly', s => s.get('lagu')).then(saved => {
    if (saved) song = new Blob([saved.data], { type: saved.type });
    label();
    if (!song) return;
    if (stopped()) { btn.hidden = false; remember('off'); paint(); return; }
    arm();
    if (!document.hidden) { busy = true; play().then(ok => { busy = false; if (ok) disarm(); }); }
  }).catch(label);

  // Berhenti bila tukar aplikasi, sambung bila kembali
  document.addEventListener('visibilitychange', () => {
    if (!audio || !on) return;
    if (document.hidden) audio.pause();
    else audio.play().catch(() => { on = false; paint(); });
  });
})();
