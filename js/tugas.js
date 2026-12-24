// Tab Tugas: agihan tugas belah perempuan (Nikah + Sanding). Data dalam appData.tugas, disegerakkan oleh app.js.
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const btn = (cls, text, label, fn) => { const b = el('button', cls, text); b.type = 'button'; if (label) b.setAttribute('aria-label', label); b.addEventListener('click', fn); return b; };
  const kunci = s => String(s || '').trim().toLowerCase();
  const names = s => { const seen = new Set(); return String(s || '').split(/[,\n;]/).map(x => x.replace(/\s+/g, ' ').trim()).filter(x => x && !seen.has(kunci(x)) && seen.add(kunci(x))); };
  const LAIN = '✨ Lain-lain';
  const CADANGAN = [
    ['🙏 Sambut tetamu', ['Sambut tetamu lelaki', 'Sambut tetamu perempuan', 'Jaga meja doorgift', 'Tunjuk tempat duduk tetamu']],
    ['🚗 Parking dan arah', ['Jaga tempat letak kereta', 'Tunjuk arah di simpang masuk', 'Pasang papan tanda dan bunting']],
    ['📜 Akad nikah', ['Uruskan jurunikah dan saksi', 'Simpan dokumen nikah', 'Pegang mas kahwin dan cincin', 'Susun tempat akad']],
    ['👰 Pengantin', ['Pengapit pengantin perempuan', 'Uruskan mak andam dan baju', 'Jaga barang peribadi pengantin']],
    ['🎁 Hantaran', ['Susun dulang hantaran', 'Bawa dulang hantaran']],
    ['🍛 Makanan', ['Hubungi dan pantau katering', 'Tambah lauk dan air', 'Sediakan meja makan beradab', 'Bungkus makanan untuk petugas']],
    ['🎤 Perjalanan majlis', ['Pengacara majlis', 'Bacaan doa', 'Jaga sistem bunyi dan lagu', 'Bantu jurugambar kumpul keluarga']],
    ['🧹 Persiapan dan kemas', ['Pantau khemah, kerusi dan meja', 'Jaga kebersihan tandas', 'Kutip sampah sepanjang majlis', 'Kemas selepas majlis']],
  ];
  const f = { cari: '', orang: '', status: '', ikut: 'bahagian' };
  let edit = null, isi = null, asal = {};
  const app = () => window.dashboardApp;
  const all = () => app().getTugas();
  const orang = t => Array.isArray(t.orang) ? t.orang : [];
  const semuaOrang = () => { const m = new Map(); all().forEach(t => orang(t).forEach(n => { if (!m.has(kunci(n))) m.set(kunci(n), n); })); return [...m.values()].sort((a, b) => a.localeCompare(b, 'ms')); };
  const samakan = list => { const m = new Map(semuaOrang().map(n => [kunci(n), n])); return list.map(n => m.get(kunci(n)) || n); }; // "kak ina" dan "Kak Ina" dikira orang yang sama
  const ubah = (label, id, patch) => app().changeTugas(label, list => list.map(t => t.id === id ? { ...t, ...(typeof patch === 'function' ? patch(t) : patch) } : t)); // patch(t) sentiasa ikut data terkini

  function kumpul(rows) {
    const m = new Map(), papar = new Map(semuaOrang().map(n => [kunci(n), n])), put = (k, t) => { if (!m.has(k)) m.set(k, []); if (!m.get(k).includes(t)) m.get(k).push(t); };
    if (f.ikut === 'orang') {
      const pilih = f.orang && f.orang !== '-' ? kunci(f.orang) : '';
      rows.forEach(t => orang(t).length ? orang(t).forEach(n => { if (!pilih || kunci(n) === pilih) put(papar.get(kunci(n)) || n, t); }) : put('', t));
      return [...m].sort((a, b) => !a[0] - !b[0] || a[0].localeCompare(b[0], 'ms'));
    }
    all().forEach(t => { if (rows.includes(t)) put(t.bahagian || LAIN, t); });
    return [...m];
  }
  const tapis = () => all().filter(t => {
    const q = kunci(f.cari);
    if (q && !kunci([t.kerja, t.bahagian, t.nota, t.masa, ...orang(t)].join(' ')).includes(q)) return false;
    if (f.orang === '-' && orang(t).length) return false;
    if (f.orang && f.orang !== '-' && !orang(t).some(n => kunci(n) === kunci(f.orang))) return false;
    return !f.status || (f.status === 'siap') === !!t.siap;
  });

  function baris(t) {
    const li = el('li', t.siap ? 'siap' : ''); li.dataset.id = t.id;
    const lab = el('label', 'tg-tick'), c = el('input'); c.type = 'checkbox'; c.checked = !!t.siap; c.setAttribute('aria-label', `${t.kerja}, siap`);
    c.addEventListener('change', () => { ubah(`Tugas '${t.kerja}' ${c.checked ? 'siap' : 'belum siap'}`, t.id, { siap: c.checked }); fokus(t.id, '.tg-edit'); });
    lab.append(c);
    const isiB = el('div', 'tg-isi'); isiB.append(el('b', '', t.kerja));
    const info = [f.ikut === 'orang' && (t.bahagian || LAIN), t.masa && `🕐 ${t.masa}`, t.nota].filter(Boolean).join(' · ');
    if (info) isiB.append(el('small', '', info));
    const o = el('div', 'tg-orang');
    orang(t).forEach(n => { const s = el('span', 'tg-nama', n); s.append(btn('', '×', `Buang ${n} daripada ${t.kerja}`, () => { ubah(`Buang ${n} daripada '${t.kerja}'`, t.id, k => ({ orang: orang(k).filter(x => x !== n) })); fokus(t.id, '.tg-tambah'); })); o.append(s); });
    if (isi === t.id) {
      const fm = el('form', 'tg-form'), i = el('input'); i.type = 'text'; i.placeholder = 'Nama, contoh: Kak Ina'; i.setAttribute('list', 'tugas-nama'); i.setAttribute('aria-label', `Nama untuk ${t.kerja}`); i.autocomplete = 'off'; i.maxLength = 120;
      const s = el('button', 'btn btn-primary btn-sm', 'Simpan'); s.type = 'submit';
      const tutup = () => { isi = null; i.blur(); paint(); fokus(t.id, '.tg-tambah'); };
      fm.append(i, s, btn('mini', 'Batal', '', tutup));
      i.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); tutup(); } });
      fm.addEventListener('submit', e => {
        e.preventDefault(); const baru = names(i.value); if (!baru.length) { tutup(); return; }
        isi = null; i.blur(); ubah(`${baru.join(', ')} untuk '${t.kerja}'`, t.id, k => ({ orang: samakan(names([...orang(k), ...baru].join(','))) })); fokus(t.id, '.tg-tambah');
      });
      o.append(fm);
    } else o.append(btn('tg-tambah' + (orang(t).length ? '' : ' kosong'), orang(t).length ? '+ Nama' : '+ Letak nama', `Tambah nama untuk ${t.kerja}`, () => { isi = t.id; paint(); fokus(t.id, '.tg-form input'); }));
    isiB.append(o);
    li.append(lab, isiB, btn('mini tg-edit', 'Edit', `Edit ${t.kerja}`, () => buka(t.id)));
    return li;
  }
  function fokus(id, sel) { const n = document.querySelector(`#tugas-panel li[data-id="${CSS.escape(id)}"] ${sel}`); if (n) n.focus({ preventScroll: true }); }

  function paint() {
    if (!app()) return;
    const list = all(), tanpa = list.filter(t => !orang(t).length).length, siap = list.filter(t => t.siap).length;
    $('tab-tugas-badge').textContent = list.length - siap;
    $('tugas-jumlah').textContent = list.length; $('tugas-ada').textContent = list.length - tanpa; $('tugas-tiada').textContent = tanpa; $('tugas-siap').textContent = siap;
    const ramai = semuaOrang(), sel = $('tugas-orang');
    if (f.orang && f.orang !== '-' && !ramai.some(n => kunci(n) === kunci(f.orang))) f.orang = '';
    sel.replaceChildren(new Option('Semua orang', ''), new Option('Belum ada orang', '-'), ...ramai.map(n => new Option(n, n))); sel.value = f.orang;
    $('tugas-nama').replaceChildren(...ramai.map(n => new Option(n)));
    $('tugas-bahagian').replaceChildren(...[...new Set([...list.map(t => t.bahagian), ...CADANGAN.map(c => c[0])].filter(Boolean))].map(n => new Option(n)));
    document.querySelectorAll('#tugas-ikut button').forEach(b => b.setAttribute('aria-pressed', b.dataset.ikut === f.ikut));
    const panel = $('tugas-panel'), rows = tapis();
    $('tugas-alat').hidden = $('tugas-kepala').hidden = !list.length;
    $('tugas-kira').textContent = `${rows.length} tugas`;
    if (!list.length) {
      const k = el('div', 'panel empty'); k.append(el('h3', '', 'Belum ada tugas'), el('p', '', 'Mula dengan senarai cadangan, kemudian letak nama, ubah atau padam ikut keperluan. Atau tambah tugas satu per satu.'));
      const r = el('div', 'tg-mula'); r.append(btn('btn btn-primary', 'Guna senarai cadangan', '', cadang), btn('btn btn-outline', 'Tambah tugas sendiri', '', () => buka(null))); k.append(r); panel.replaceChildren(k); return;
    }
    if (!rows.length) { panel.replaceChildren(el('p', 'panel empty', 'Tiada tugas yang sepadan.')); return; }
    panel.replaceChildren(...kumpul(rows).map(([nama, ts]) => {
      const s = el('section', 'panel tg-kump'), h = el('div', 'tg-tajuk');
      h.append(el('h2', '', nama || 'Belum ada orang'), el('span', '', `${ts.filter(t => t.siap).length}/${ts.length} siap`));
      if (f.ikut === 'orang') { if (nama) h.append(btn('mini', 'Tukar nama', `Tukar nama ${nama}`, () => tukarNama(nama))); }
      else h.append(btn('mini', '+ Tugas', `Tambah tugas dalam ${nama}`, () => buka(null, nama === LAIN ? '' : nama)));
      const ul = el('ul', 'tg-list'); ul.append(...ts.map(baris)); s.append(h, ul); return s;
    }));
  }

  function cadang() {
    app().changeTugas('Guna senarai cadangan tugas', list => list.length ? list : CADANGAN.flatMap(([bahagian, ks], i) => ks.map((kerja, j) => ({ id: `tgs_c${i}_${j}`, kerja, bahagian, orang: [], masa: '', nota: '', siap: false }))));
    app().showToast('Senarai cadangan dimasukkan. Tekan "Letak nama" untuk agihkan.', 'success', true);
  }
  function tukarNama(lama) {
    const baru = names(prompt(`Tukar nama "${lama}" dalam semua tugas kepada:`, lama) || '')[0];
    if (!baru || baru === lama) return;
    app().changeTugas(`Tukar nama ${lama} kepada ${baru}`, list => list.map(t => orang(t).some(n => kunci(n) === kunci(lama)) ? { ...t, orang: names(orang(t).map(n => kunci(n) === kunci(lama) ? baru : n).join(',')) } : t));
  }

  function buka(id, bahagian = '') {
    edit = id; const t = id ? all().find(x => x.id === id) : { bahagian }; if (!t) return; asal = t;
    $('tugas-modal-title').textContent = id ? 'Edit tugas' : 'Tambah tugas';
    $('tugas-f-kerja').value = t.kerja || ''; $('tugas-f-bahagian').value = t.bahagian || ''; $('tugas-f-orang').value = orang(t).join(', '); $('tugas-f-masa').value = t.masa || ''; $('tugas-f-nota').value = t.nota || '';
    $('tugas-padam').hidden = !id; $('tugas-modal').classList.add('active'); $('tugas-f-kerja').focus();
  }
  const tutupModal = () => { document.activeElement?.blur?.(); $('tugas-modal').classList.remove('active'); };
  $('tugas-form').addEventListener('submit', e => {
    e.preventDefault(); const v = id => $(id).value.trim(), kerja = v('tugas-f-kerja'); if (!kerja) return;
    const d = { kerja, bahagian: v('tugas-f-bahagian'), orang: samakan(names(v('tugas-f-orang'))), masa: v('tugas-f-masa'), nota: v('tugas-f-nota') };
    const id = edit; tutupModal();
    if (id) { const lama = asal; ubah(`Edit tugas '${kerja}'`, id, k => ({ ...Object.fromEntries(['kerja', 'bahagian', 'masa', 'nota'].filter(x => d[x] !== (lama[x] || '')).map(x => [x, d[x]])), ...(d.orang.join() !== orang(lama).join() ? { orang: names([...orang(k).filter(n => d.orang.includes(n) || !orang(lama).includes(n)), ...d.orang].join(',')) } : {}) })); }
    else app().changeTugas(`Tambah tugas '${kerja}'`, list => {
      const t = { id: 'tgs_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...d, siap: false }, k = list.map(x => x.bahagian || '').lastIndexOf(d.bahagian);
      return k < 0 ? [...list, t] : [...list.slice(0, k + 1), t, ...list.slice(k + 1)];
    });
    app().showToast(`Tugas '${kerja}' disimpan`, 'success', true);
  });
  $('tugas-padam').addEventListener('click', () => {
    const t = all().find(x => x.id === edit); if (!t || !confirm(`Padam tugas "${t.kerja}"?`)) return;
    tutupModal(); app().changeTugas(`Padam tugas '${t.kerja}'`, list => list.filter(x => x.id !== t.id)); app().showToast(`Tugas '${t.kerja}' dipadam`, 'info', true);
  });

  function salin(e) {
    const b = e.currentTarget, out = ['*AGIHAN TUGAS NIKAH + SANDING*', 'Ahad, 28 Mac 2027, 11 Pagi – 4 Petang'];
    kumpul(tapis()).forEach(([nama, ts]) => {
      out.push('', `*${nama || 'Belum ada orang'}*`);
      ts.forEach(t => { const x = [t.masa, t.nota].filter(Boolean).join(', '); out.push(`${t.siap ? '✅' : '▫️'} ${t.kerja}${f.ikut === 'orang' ? '' : `: ${orang(t).join(', ') || '(belum ada)'}`}${x ? ` (${x})` : ''}`); });
    });
    const siap = t => { b.textContent = t; setTimeout(() => { b.textContent = 'Salin untuk WhatsApp'; }, 2500); };
    navigator.clipboard.writeText(out.join('\n')).then(() => siap('Sudah disalin'), () => siap('Tidak dapat disalin'));
  }

  $('tugas-tambah').addEventListener('click', () => buka(null));
  $('tugas-salin').addEventListener('click', salin);
  $('tugas-cari').addEventListener('input', e => { f.cari = e.target.value; paint(); });
  $('tugas-orang').addEventListener('change', e => { f.orang = e.target.value; paint(); });
  $('tugas-status').addEventListener('change', e => { f.status = e.target.value; paint(); });
  document.querySelectorAll('#tugas-ikut button').forEach(b => b.addEventListener('click', () => { f.ikut = b.dataset.ikut; isi = null; paint(); }));
  window.renderTugas = paint;
  document.addEventListener('DOMContentLoaded', paint);
})();
