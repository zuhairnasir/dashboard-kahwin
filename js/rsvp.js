// Tab RSVP: jawapan tetamu daripada laman jemputan (jemputan/), dibaca terus daripada Firebase.
(() => {
  const URL_RSVP = 'https://dashboard-kahwin-default-rtdb.asia-southeast1.firebasedatabase.app/rsvp.json';
  const LINK = 'https://zuhairnasir.github.io/dashboard-kahwin/jemputan/';
  const $ = id => document.getElementById(id);
  let list = [];
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

  function paint(ok = true) {
    const yes = list.filter(r => r.hadir);
    $('tab-rsvp-badge').textContent = list.length;
    $('rsvp-hadir').textContent = yes.length;
    $('rsvp-pax').textContent = yes.reduce((n, r) => n + (Number(r.bil) || 0), 0);
    $('rsvp-tidak').textContent = list.length - yes.length;
    const panel = $('rsvp-panel'), q = $('rsvp-cari').value.trim().toLowerCase();
    if (!ok) { panel.replaceChildren(el('p', 'empty', 'RSVP belum dapat dibaca. Peraturan "rsvp" perlu ditambah dalam Firebase dahulu.')); return; }
    const rows = list.filter(r => !q || (r.nama + ' ' + (r.ucapan || '')).toLowerCase().includes(q));
    if (!rows.length) { panel.replaceChildren(el('p', 'empty', list.length ? 'Tiada nama dijumpai.' : 'Belum ada RSVP. Hantar link jemputan kepada tetamu.')); return; }
    const ul = el('ul', 'rsvp-list');
    rows.forEach(r => {
      const li = el('li'), top = el('div', 'rsvp-top');
      top.append(el('b', '', r.nama), el('span', r.hadir ? 'rsvp-ya' : 'rsvp-tak', r.hadir ? `Hadir, ${r.bil} orang` : 'Tidak hadir'),
        el('time', '', new Date(r.at).toLocaleString('ms-MY', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })));
      li.append(top);
      if (r.ucapan) li.append(el('p', '', r.ucapan));
      ul.append(li);
    });
    panel.replaceChildren(ul);
  }

  async function load() {
    try {
      const res = await fetch(URL_RSVP, { cache: 'no-store' });
      if (!res.ok) { paint(false); return; }
      list = Object.values(await res.json() || {}).filter(r => r && r.nama).sort((a, b) => b.at - a.at);
      paint();
    } catch (e) { if (!list.length) paint(false); }
  }

  $('rsvp-cari').addEventListener('input', () => paint());
  $('rsvp-salin').addEventListener('click', e => navigator.clipboard.writeText(LINK).then(() => { e.target.textContent = 'Link disalin'; }, () => { e.target.textContent = LINK; }));
  document.querySelector('[data-tab="rsvp"]').addEventListener('click', load);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  setInterval(() => { if (!document.hidden) load(); }, 60000);
  load();
})();
