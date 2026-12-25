// Tab RSVP: jawapan tetamu daripada dua laman jemputan, dibaca terus daripada Firebase.
// Nikah + Sanding: repo nikah-sanding, simpanan "rsvp". Bertandang: repo bertandang, simpanan "rsvp-bertandang".
(() => {
  const DB = 'https://dashboard-kahwin-default-rtdb.asia-southeast1.firebasedatabase.app/';
  const MAJLIS = {
    nikah: { nod: 'rsvp', nama: 'Nikah + Sanding', link: 'https://zuhairnasir.github.io/nikah-sanding/', nota: 'Untuk tetamu belah perempuan, 28 Mac 2027.' },
    bertandang: { nod: 'rsvp-bertandang', nama: 'Bertandang', link: 'https://zuhairnasir.github.io/bertandang/', nota: 'Untuk tetamu belah lelaki, 4 April 2027.' }
  };
  const $ = id => document.getElementById(id);
  const UJIAN = 'my1i5i28j0u3vpqw'; // rekod ujian sistem 24 Dis 2026, tidak dikira
  const data = { nikah: { list: [], ok: null }, bertandang: { list: [], ok: null } };
  let pilih = 'nikah';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const pax = list => list.reduce((n, r) => n + (r.hadir ? Number(r.bil) || 0 : 0), 0);

  function paint() {
    $('tab-rsvp-badge').textContent = data.nikah.list.length + data.bertandang.list.length;
    for (const k in MAJLIS) $('rsvp-kira-' + k).textContent = data[k].ok === false ? 'Belum disambung' : `${data[k].list.length} RSVP, ${pax(data[k].list)} orang hadir`;
    document.querySelectorAll('#rsvp-pilih button').forEach(b => b.setAttribute('aria-pressed', b.dataset.majlis === pilih));
    const m = MAJLIS[pilih], { list, ok } = data[pilih], yes = list.filter(r => r.hadir);
    $('rsvp-nota').textContent = m.nota;
    $('rsvp-tajuk').textContent = '💌 Link jemputan ' + m.nama;
    $('rsvp-url').textContent = m.link.replace('https://', '');
    $('rsvp-url').href = $('rsvp-buka').href = m.link;
    $('rsvp-hadir').textContent = yes.length;
    $('rsvp-pax').textContent = pax(list);
    $('rsvp-tidak').textContent = list.length - yes.length;
    const panel = $('rsvp-panel'), q = $('rsvp-cari').value.trim().toLowerCase();
    if (ok === false && !list.length) { panel.replaceChildren(el('p', 'empty', `RSVP ${m.nama} belum dapat dibaca. Semak internet, atau tambah peraturan "${m.nod}" dalam Firebase.`)); return; }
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

  async function ambil(k) {
    try {
      const res = await fetch(DB + MAJLIS[k].nod + '.json', { cache: 'no-store' });
      if (!res.ok) throw 0;
      data[k].list = Object.entries(await res.json() || {}).filter(([id, r]) => id !== UJIAN && r && r.nama).map(([, r]) => r).sort((a, b) => b.at - a.at);
      data[k].ok = true;
    } catch (e) { data[k].ok = false; }
    paint();
  }
  const load = () => Promise.all(Object.keys(MAJLIS).map(ambil));

  $('rsvp-cari').addEventListener('input', paint);
  $('rsvp-pilih').addEventListener('click', e => {
    const b = e.target.closest('[data-majlis]');
    if (!b) return;
    pilih = b.dataset.majlis; $('rsvp-cari').value = ''; $('rsvp-salin').textContent = 'Salin link'; paint();
  });
  $('rsvp-salin').addEventListener('click', e => { const link = MAJLIS[pilih].link; navigator.clipboard.writeText(link).then(() => { e.target.textContent = 'Link disalin'; }, () => { e.target.textContent = link; }); });
  document.querySelector('[data-tab="rsvp"]').addEventListener('click', load);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  setInterval(() => { if (!document.hidden) load(); }, 60000);
  load();
})();
