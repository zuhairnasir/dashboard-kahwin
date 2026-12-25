// Dashboard Perkahwinan Aisyah & Zuhair - app.js
// Dilengkapi:
// 1. Pengelasan teratur: Part Pengantin Lelaki, Part Pengantin Perempuan, & Barangan Bersama
// 2. Butang Tick Interaktif untuk status bayaran pantas
// 3. Penjejak Perjalanan Milestone & Bar Kemajuan Kewangan Visual (Glowing Progress Bar)
// 4. Peti Simpanan Resit & Dokumen berasaskan IndexedDB (gambar resit & invois PDF)

(function() {
  'use strict';

  // --- State Initialization ---
  const STORAGE_KEY = 'wedding_dashboard_aisyah_zuhair_v2';
  const DB_NAME = 'WeddingReceiptsDB';
  const DB_VERSION = 1;
  const STORE_NAME = 'receipts';

  // Butiran majlis: tukar nama, tarikh dan lokasi di sini sahaja
  // hijri ikut takwim Malaysia (1 Syawal 1448H = 10 Mac 2027); boleh berganjak sehari ikut cerapan anak bulan
  const EVENTS = [
    { id: 'tunang', title: 'Pertunangan', iso: '2026-09-05', date: '5 September 2026', hijri: '٢٣ ربيع الأول ١٤٤٨ هـ', hijriRumi: '23 Rabiulawal 1448H', venue: 'Teluk Panglima Garang' },
    { id: 'nikah', title: 'Nikah + Sanding', iso: '2027-03-28', date: '28 Mac 2027', hijri: '١٩ شوال ١٤٤٨ هـ', hijriRumi: '19 Syawal 1448H', mula: '11:00', masa: '11 pagi – 4 petang', venue: 'Teluk Panglima Garang' },
    { id: 'bertandang', title: 'Bertandang', iso: '2027-04-04', date: '4 April 2027', hijri: '٢٦ شوال ١٤٤٨ هـ', hijriRumi: '26 Syawal 1448H', mula: '11:00', masa: '11 pagi – 4 petang', venue: 'Fatimah Grand Hall' }
  ];

  // Selaraskan data yang sudah disimpan dengan butiran majlis di atas
  function syncEvents(data) {
    if (!data) return data;
    (data.phases || []).forEach(p => {
      const e = EVENTS.find(x => x.id === p.id);
      if (!e) return;
      Object.assign(p, { title: e.title, eventDate: e.iso, dateDisplay: e.date, venue: e.venue });
      delete p.time; delete p.timeDisplay; delete p.pax;
    });
    (data.expenses || []).forEach(i => {
      const e = EVENTS.find(x => x.id === i.phase);
      if (e) i.phaseTitle = e.title;
    });
    return data;
  }

  // Masukkan senarai jemputan daripada Excel sekali sahaja. Status kad, kehadiran dan catatan yang
  // sudah diisi dikekalkan, begitu juga tetamu yang ditambah sendiri dalam dashboard.
  function applyGuestList(data) {
    if (!data || !Array.isArray(data.guests) || typeof SENARAI_TETAMU === 'undefined' || data.senaraiTetamu === SENARAI_TETAMU.versi) return false;
    const norm = t => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const pool = new Map(data.guests.map(g => [g.id, g]));
    const claim = test => { for (const [id, g] of pool) if (test(g)) { pool.delete(id); return g; } return null; };
    const rows = SENARAI_TETAMU.tetamu;
    const found = rows.map(r => claim(g => g.id === r.id && [norm(r.nama), norm(r.asal)].includes(norm(g.nama))));
    rows.forEach((r, i) => { if (!found[i]) found[i] = claim(g => g.side === r.side && norm(g.nama) === norm(r.nama)); });
    const used = new Set([...pool.keys(), ...found.filter(Boolean).map(g => g.id)]);
    const list = rows.map((r, i) => {
      const g = found[i];
      const core = { side: r.side, nama: r.nama, pax: r.pax, group: r.group };
      if (g) return { ...g, ...core };
      const id = used.has(r.id) ? r.id + 'x' : r.id;
      return { id, ...core, kad: 'Belum Hantar', attendance: 'Belum Pasti', notes: '' };
    });
    const untouched = g => !norm(g.notes) && (g.attendance || 'Belum Pasti') === 'Belum Pasti' && !norm(g.kad).includes('sudah');
    const drop = new Set(SENARAI_TETAMU.buang.map(b => b.id + '|' + norm(b.nama)));
    pool.forEach(g => { if (!(drop.has(g.id + '|' + norm(g.nama)) && untouched(g)) && !/^jemputan (ayah|ibu)$/.test(norm(g.nama))) list.push(g); });
    data.guests = list;
    data.senaraiTetamu = SENARAI_TETAMU.versi;
    return true;
  }

  let appData = loadInitialData();
  let currentTab = 'all'; // 'all', 'tunang', 'nikah', 'bertandang', 'guests', 'receipts', 'charts'

  // View & Filter states
  let expenseSort = 'manual'; // 'manual' (susunan sendiri), 'baki', 'kos', 'nama'
  let viewMode = 'grouped'; // 'grouped' (Kad Kelompok Kategori) atau 'table' (Jadual Penuh)
  let activePihakFilter = 'all'; // 'all', 'Lelaki', 'Perempuan', 'Kongsi'
  let activeCategoryFilter = 'all'; // 'all' atau nama kategori kumpulan spesifik
  let lastActiveGroupKey = null; // groupKey yang baru ditambah atau diedit
  let expandedGroupCardIds = new Set(); // Menyimpan rekod kad yang sedang terbuka supaya tidak tertutup sendiri

  function getStandardGroupKey(groupTitle, fallbackItem = null) {
    if (fallbackItem && fallbackItem.groupKey && fallbackItem.groupTitle === groupTitle) {
      return fallbackItem.groupKey;
    }
    const match = appData.expenses.find(e => e.groupTitle === groupTitle && e.groupKey);
    if (match) return match.groupKey;
    return (groupTitle || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'group-custom';
  }

  const expenseFilters = {
    search: '',
    category: 'all',
    status: 'all'
  };

  const guestFilters = {
    kat: 'all', // kategori kawan: 'all' atau id dalam KATS
    seg: 'all', // segmen jemputan: 'all' atau id dalam SEGMEN
    search: '',
    side: 'Perempuan',
    kad: 'all',
    attendance: 'all',
    view: 'group',
    sort: 'sendiri'
  };
  const openGuestGroups = new Set(); // kumpulan tetamu yang sedang dibuka

  // Editing state
  let editingExpenseId = null;
  let editingGuestId = null;
  let pendingReceiptExpenseId = null;
  let activeViewingReceiptId = null;


  // Chart instances
  let charts = {};

  // --- IndexedDB Helper for Receipts & Documents ---
  function openReceiptsDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('expenseId', 'expenseId', { unique: false });
          store.createIndex('uploadDate', 'uploadDate', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function dbSaveReceipt(receiptObj) {
    try {
      const db = await openReceiptsDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(receiptObj);
        req.onsuccess = () => resolve(receiptObj);
        req.onerror = () => reject(req.error);
      });
    } catch (err) {
      console.error('IndexedDB save error:', err);
      throw err;
    }
  }

  async function dbGetReceipt(id) {
    try {
      const db = await openReceiptsDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch (err) {
      console.error('IndexedDB get error:', err);
      return null;
    }
  }

  async function dbDeleteReceipt(id) {
    try {
      const db = await openReceiptsDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.delete(id);
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });
    } catch (err) {
      console.error('IndexedDB delete error:', err);
      return false;
    }
  }

  async function dbGetAllReceipts() {
    try {
      const db = await openReceiptsDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    } catch (err) {
      console.error('IndexedDB getAll error:', err);
      return [];
    }
  }

  async function syncReceiptFlags() {
    try {
      const receipts = await dbGetAllReceipts();
      const receiptIds = new Set(receipts.map(r => r.id));
      let changed = false;

      appData.expenses.forEach(e => {
        const has = receiptIds.has(e.id);
        if (e.hasReceipt !== has) {
          e.hasReceipt = has;
          changed = true;
        }
      });

      const badge = document.getElementById('tab-receipts-badge');
      if (badge) badge.textContent = receipts.length;

      if (changed) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
      }
    } catch (e) {
      console.warn('Gagal selaraskan status resit:', e);
    }
  }

  // --- Initial Data Loader ---
  function loadInitialData() {
    let data = null;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        data = JSON.parse(saved);
      }
    } catch (e) {
      console.warn('Gagal membaca LocalStorage, guna data awal.', e);
    }
    if (!data || !data.expenses) {
      const fallback = (typeof window !== 'undefined' && window.INITIAL_WEDDING_DATA) ? window.INITIAL_WEDDING_DATA : (typeof INITIAL_WEDDING_DATA !== 'undefined' ? INITIAL_WEDDING_DATA : {});
      data = JSON.parse(JSON.stringify(fallback));
    }

    // Auto-migration: alihkan dokumen nikah & barangan nikah daripada fasa 'tunang' ke fasa 'nikah'
    if (data && Array.isArray(data.expenses)) {
      let migrated = false;
      data.expenses.forEach(item => {
        if (item.phase === 'tunang') {
          const desc = item.description || '';
          const grp = item.groupTitle || '';
          const isNikahDoc = grp === '📜 Dokumen & Prosedur Nikah' || 
                             item.groupKey === 'dokumen' ||
                             desc.includes('Passport') ||
                             desc.includes('Kursus Perkahwinan') ||
                             desc.includes('Ujian HIV') ||
                             desc.includes('Kebenaran Berkahwin') ||
                             desc.includes('Pendaftaran Nikah') ||
                             desc.includes('Perakuan Nikah') ||
                             desc.includes('Borang Nikah') ||
                             desc.includes('Penghulu') ||
                             desc.includes('Wang Hantaran') ||
                             desc.includes('Gelang Kahwin') ||
                             desc.includes('Kad Jemputan') ||
                             (desc.includes('Photostat I/C') && !desc.includes('Tunang'));

          if (isNikahDoc) {
            item.phase = 'nikah';
            item.phaseTitle = 'Nikah + Sanding';
            if (desc.includes('Wang Hantaran') || desc.includes('Gelang Kahwin')) {
              item.groupTitle = '📜 Upacara Akad & Mas Kahwin';
              item.groupKey = 'akad-nikah';
              item.pihak = 'Lelaki';
            } else if (desc.includes('Kad Jemputan')) {
              item.groupTitle = '💌 Jemputan & Doorgift';
              item.groupKey = 'jemputan';
            } else {
              item.groupTitle = '📜 Dokumen & Prosedur Nikah';
              item.groupKey = 'dokumen';
              if (desc.includes('(L)')) item.pihak = 'Lelaki';
              if (desc.includes('(P)') || desc.includes('Wali')) item.pihak = 'Perempuan';
            }
            migrated = true;
          }
        }
      });
      if (migrated) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch (err) {}
      }
    }

    // Auto-migration: Masukkan semua item perbelanjaan 'sanding' (Sanding Belah Perempuan) ke dalam 'nikah' (Akad Nikah)
    if (data && Array.isArray(data.expenses)) {
      let migratedSanding = false;
      const nikahItems = data.expenses.filter(e => e.phase === 'nikah');

      data.expenses.forEach(item => {
        if (item.phase === 'sanding') {
          item.phase = 'nikah';
          item.phaseTitle = 'Nikah + Sanding';
          if (!item.notes && nikahItems.some(n => n.description === item.description && n.groupTitle === item.groupTitle)) {
            item.notes = 'Untuk Majlis Sanding';
          }
          migratedSanding = true;
        }
      });

      if (migratedSanding) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch (err) {}
      }
    }

    if (data && Array.isArray(data.phases)) data.phases = data.phases.filter(p => p.id !== 'sanding');

    if (data && Array.isArray(data.expenses)) {
      data.expenses.forEach(item => {
        if (item.phase === 'bertandang' && item.description && item.description.includes('800pax')) {
          item.description = item.description.replace('800pax', '500 pax - Fatimah Grand Hall');
        }
      });
      data.expenses = deduplicateExpenses(data.expenses);
    }

    syncEvents(data);
    if (applyGuestList(data)) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (e) {}
    }
    return data;
  }

  function saveData() {
    try {
      if (pendingActivity) logActivity(pendingActivity);
      pendingActivity = null;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
      renderMasterKPI();
      renderMilestoneTracker();
      renderPhaseBanners();
      if (currentTab === 'charts') {
        renderCharts();
      }
      if (typeof queueSync === 'function') {
        queueSync();
      }
    } catch (e) {
      console.error('Gagal menyimpan ke LocalStorage:', e);
      showToast('Amaran: Gagal menyimpan data ke pelayar!', 'error');
    }
  }

  // --- Undo / Redo History System ---
  const undoStack = [];
  const redoStack = [];
  const MAX_HISTORY = 40;

  let pendingActivity = null;

  function pushHistoryState(actionName = 'Perubahan') {
    pendingActivity = actionName;
    try {
      const snapshot = JSON.stringify(appData);
      if (undoStack.length > 0 && undoStack[undoStack.length - 1].data === snapshot) {
        return;
      }
      undoStack.push({
        name: actionName,
        data: snapshot,
        tab: currentTab,
        groupKey: lastActiveGroupKey
      });
      if (undoStack.length > MAX_HISTORY) {
        undoStack.shift();
      }
      redoStack.length = 0;
      updateUndoButtonState();
    } catch (e) {
      console.warn('Gagal rekod history:', e);
    }
  }

  function undoLastAction() {
    if (undoStack.length === 0) {
      showToast('Tiada perubahan untuk dibuat asal.', 'info');
      return;
    }

    const currentSnapshot = JSON.stringify(appData);
    const lastState = undoStack.pop();

    redoStack.push({
      data: currentSnapshot,
      tab: currentTab,
      groupKey: lastActiveGroupKey
    });

    try {
      const keepLog = appData.activity;
      appData = JSON.parse(lastState.data);
      if (keepLog) appData.activity = keepLog;
      logActivity(`Batalkan: ${lastState.name || 'perubahan'}`);
      queueSync();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));

      if (lastState.groupKey) {
        lastActiveGroupKey = lastState.groupKey;
        expandedGroupCardIds.add('card-' + lastState.groupKey);
      }

      updateUndoButtonState();

      const scrollY = window.scrollY;
      renderMasterKPI();
      renderMilestoneTracker();
      renderPhaseBanners();
      window.renderTugas?.();
      if (currentTab === 'guests') {
        renderGuestTable();
      } else if (currentTab === 'tugas' || currentTab === 'rsvp') {
        // sudah dilukis
      } else if (currentTab === 'receipts') {
        renderReceiptsGallery();
      } else if (currentTab === 'charts') {
        renderCharts();
      } else {
        renderExpensesView();
      }
      window.scrollTo({ top: scrollY, behavior: 'instant' });

      showToast(`↩️ '${lastState.name || 'Perubahan'}' sudah dibuat asal`, 'info');
    } catch (e) {
      console.error('Error undo:', e);
      showToast('Gagal melakukan undo.', 'error');
    }
  }

  function redoLastAction() {
    if (redoStack.length === 0) return;
    const nextState = redoStack.pop();
    const currentSnapshot = JSON.stringify(appData);
    undoStack.push({
      data: currentSnapshot,
      tab: currentTab,
      groupKey: lastActiveGroupKey
    });

    try {
      const keepLog = appData.activity;
      appData = JSON.parse(nextState.data);
      if (keepLog) appData.activity = keepLog;
      logActivity('Buat semula perubahan');
      queueSync();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));

      if (nextState.groupKey) {
        lastActiveGroupKey = nextState.groupKey;
        expandedGroupCardIds.add('card-' + nextState.groupKey);
      }

      updateUndoButtonState();

      const scrollY = window.scrollY;
      renderMasterKPI();
      renderMilestoneTracker();
      renderPhaseBanners();
      window.renderTugas?.();
      if (currentTab === 'guests') {
        renderGuestTable();
      } else if (currentTab === 'tugas' || currentTab === 'rsvp') {
        // sudah dilukis
      } else if (currentTab === 'receipts') {
        renderReceiptsGallery();
      } else if (currentTab === 'charts') {
        renderCharts();
      } else {
        renderExpensesView();
      }
      window.scrollTo({ top: scrollY, behavior: 'instant' });

      showToast(`↪️ Perubahan sudah dibuat semula`, 'info');
    } catch (e) {
      console.error('Error redo:', e);
    }
  }

  function updateUndoButtonState() {
    const btnUndo = document.getElementById('btn-undo-header');
    if (btnUndo) {
      if (undoStack.length > 0) {
        btnUndo.disabled = false;
        btnUndo.style.opacity = '1';
        btnUndo.style.cursor = 'pointer';
        const lastAction = undoStack[undoStack.length - 1];
        btnUndo.title = `Buat asal: ${lastAction.name || 'Tindakan terakhir'} (Cmd+Z / Ctrl+Z)`;
      } else {
        btnUndo.disabled = true;
        btnUndo.style.opacity = '0.5';
        btnUndo.style.cursor = 'not-allowed';
        btnUndo.title = 'Tiada perubahan untuk dibuat asal (Cmd+Z)';
      }
    }
    const btnRedo = document.getElementById('btn-redo-header');
    if (btnRedo) {
      if (redoStack.length > 0) {
        btnRedo.disabled = false;
        btnRedo.style.opacity = '1';
        btnRedo.style.display = 'inline-flex';
      } else {
        btnRedo.disabled = true;
        btnRedo.style.opacity = '0.5';
        btnRedo.style.display = 'none';
      }
    }
  }

  // --- Helpers & Standard Group Ordering ---
  const PHASE_DEFAULT_GROUPS = {
    all: [
      "📜 Dokumen & Prosedur Nikah",
      "📜 Upacara Akad & Mas Kahwin",
      "👰 Part Pengantin Perempuan",
      "🤵 Part Pengantin Lelaki",
      "🎁 Barang Hantaran (Lelaki Sediakan)",
      "🎁 Barang Hantaran (Perempuan Sediakan)",
      "🏰 Lokasi, Dewan & Khemah",
      "🍽️ Jamuan & Katering",
      "📸 Fotografi & Media",
      "🎵 Hiburan & PA System",
      "💌 Jemputan & Doorgift",
      "🚙 Penginapan & Logistik",
      "✨ Lain-lain Persiapan"
    ],
    tunang: [
      "👰 Part Pengantin Perempuan",
      "🤵 Part Pengantin Lelaki",
      "🎁 Barang Hantaran (Lelaki Sediakan)",
      "🎁 Barang Hantaran (Perempuan Sediakan)",
      "🏰 Lokasi, Dewan & Khemah",
      "🍽️ Jamuan & Katering",
      "📸 Fotografi & Media",
      "💌 Jemputan & Doorgift",
      "🚙 Penginapan & Logistik",
      "✨ Lain-lain Persiapan"
    ],
    nikah: [
      "📜 Dokumen & Prosedur Nikah",
      "📜 Upacara Akad & Mas Kahwin",
      "👰 Part Pengantin Perempuan",
      "🤵 Part Pengantin Lelaki",
      "🎁 Barang Hantaran (Lelaki Sediakan)",
      "🎁 Barang Hantaran (Perempuan Sediakan)",
      "🏰 Lokasi, Dewan & Khemah",
      "🍽️ Jamuan & Katering",
      "📸 Fotografi & Media",
      "🎵 Hiburan & PA System",
      "💌 Jemputan & Doorgift",
      "🚙 Penginapan & Logistik",
      "✨ Lain-lain Persiapan"
    ],
    bertandang: [
      "🤵 Part Pengantin Lelaki",
      "👰 Part Pengantin Perempuan",
      "🏰 Lokasi, Dewan & Khemah",
      "🍽️ Jamuan & Katering",
      "📸 Fotografi & Media",
      "🎵 Hiburan & PA System",
      "💌 Jemputan & Doorgift",
      "🚙 Penginapan & Logistik",
      "🎁 Barang Hantaran (Lelaki Sediakan)",
      "🎁 Barang Hantaran (Perempuan Sediakan)",
      "✨ Lain-lain Persiapan"
    ]
  };

  function getGroupOrderScore(groupTitle, phase) {
    if (!groupTitle) return 999;
    const targetPhase = (phase && PHASE_DEFAULT_GROUPS[phase]) ? phase : 'all';
    const list = PHASE_DEFAULT_GROUPS[targetPhase] || PHASE_DEFAULT_GROUPS.all;

    const own = appData.groupOrder && appData.groupOrder[targetPhase];
    if (own && own.includes(groupTitle)) return own.indexOf(groupTitle);

    const norm = groupTitle.trim().toLowerCase();
    const idx = list.findIndex(item => {
      const itemNorm = item.trim().toLowerCase();
      if (norm === itemNorm) return true;
      const strippedItem = itemNorm.replace(/^[^\w\s]+/, '').trim();
      const strippedNorm = norm.replace(/^[^\w\s]+/, '').trim();
      return strippedNorm.includes(strippedItem) || strippedItem.includes(strippedNorm);
    });

    return idx !== -1 ? idx : 999;
  }

  function deduplicateExpenses(expenses) {
    if (!Array.isArray(expenses)) return expenses;
    const seen = new Set();
    return expenses.filter(item => {
      const desc = (item.description || '').trim().toLowerCase();
      if (!desc) return true;
      const key = [
        item.phase || '',
        item.groupTitle || '',
        desc,
        Number(item.budget) || 0,
        Number(item.actual) || 0,
        item.pihak || '',
        item.status || '',
        (item.notes || '').trim()
      ].join('||');

      if (seen.has(key)) {
        console.warn('Membuang item pendua tidak sengaja:', item.description);
        return false;
      }
      seen.add(key);
      return true;
    });
  }

  function formatRM(val) {
    const num = Number(val) || 0;
    return 'RM ' + num.toLocaleString('ms-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatFileSize(bytes) {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  function showToast(message, type = 'info', allowUndo = false) {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }

    container.replaceChildren(); // satu makluman pada satu masa
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.classList.add('toast-' + type);
    toast.setAttribute('role', 'status');
    message = String(message).replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '').trim();

    let undoBtnHtml = '';
    if (allowUndo && undoStack.length > 0) {
      undoBtnHtml = `<button type="button" class="toast-undo-btn" onclick="event.stopPropagation(); window.dashboardApp.undoLastAction(); this.closest('.toast').remove();">Buat asal</button>`;
    }

    toast.innerHTML = `<div style="display:flex; align-items:center; gap:8px;"><span>${escapeHtml(message)}</span></div> ${undoBtnHtml}`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, allowUndo ? 4500 : 3200);
  }

  function depositFromNotes(notes) {
    const m = String(notes || '').match(/deposit\s*(?:rm)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/i);
    return m ? Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1) : 0;
  }

  // Status mengikut jumlah yang sudah dibayar
  function syncPaidStatus(item) {
    const { val } = getItemAmounts(item);
    const paid = isShared(item) ? sidePaid({ ...item, status: '' }, 'Lelaki', val) + sidePaid({ ...item, status: '' }, 'Perempuan', val) : Math.min(val, Number(item.dah) || 0);
    if (val > 0) item.status = paid >= val - 0.004 ? 'Selesai' : paid > 0 ? 'Deposit' : 'Belum';
  }
  function clearPaid(item) {
    if (isShared(item)) { item.bayarL = false; item.bayarP = false; item.dahL = 0; item.dahP = 0; }
    else item.dah = 0;
  }

  // --- Helper to calculate item amounts consistently ---
  function getItemAmounts(item) {
    const budget = Number(item.budget) || 0;
    const actual = Number(item.actual) || 0;
    const val = actual > 0 ? actual : budget;
    const isPaid = item.status === 'Selesai';
    let paid = 0;
    let unpaid = 0;

    if (isPaid) {
      paid = val;
      unpaid = 0;
    } else {
      // dah: RM yang sudah dibayar setakat ini. Data lama tanpa dah: baca daripada catatan "Deposit RM 1k".
      const shared = isShared(item);
      const known = shared ? (item.dahL !== undefined || item.dahP !== undefined) : item.dah !== undefined;
      if (!shared && known) paid = Math.min(val, Number(item.dah) || 0);
      else if (!known && item.status === 'Deposit') paid = Math.min(val, depositFromNotes(item.notes));
      unpaid = Math.max(0, Math.round((val - paid) * 100) / 100);
    }

    // Kos bersama: kira daripada bayaran sebenar setiap pihak jika ada dicatat
    if (!isPaid && isShared(item) && traced(item)) {
      paid = sidePaid(item, 'Lelaki', val) + sidePaid(item, 'Perempuan', val);
      unpaid = Math.max(0, Math.round((val - paid) * 100) / 100);
    }

    return { budget, actual, val, paid, unpaid, isPaid };
  }

  // --- Kos bersama dibahagi antara lelaki dan perempuan (50/50 jika tidak ditetapkan) ---
  const isShared = item => item.pihak !== 'Lelaki' && item.pihak !== 'Perempuan';
  function sharePct(item) {
    const n = item.bahagiL === undefined || item.bahagiL === null || item.bahagiL === '' ? 50 : Number(item.bahagiL);
    return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 50;
  }
  function splitShare(item, amount) {
    const L = Math.round(amount * sharePct(item)) / 100;
    return { Lelaki: L, Perempuan: Math.round((amount - L) * 100) / 100 };
  }
  // bayarL/bayarP: bahagian sudah lunas. dahL/dahP: RM yang sudah dibayar setakat ini.
  const halfPaid = (item, side) => item.status === 'Selesai' || !!(side === 'Lelaki' ? item.bayarL : item.bayarP);
  const traced = item => !!(item.bayarL || item.bayarP || Number(item.dahL) > 0 || Number(item.dahP) > 0);
  function sidePaid(item, side, val) {
    const share = splitShare(item, val)[side];
    return halfPaid(item, side) ? share : Math.min(share, Number(side === 'Lelaki' ? item.dahL : item.dahP) || 0);
  }
  const sidePct = (item, side) => side === 'Lelaki' ? sharePct(item) : 100 - sharePct(item);
  const formatPct = n => (Math.round(n * 10) / 10) + '%';
  // Jumlah satu item untuk satu pihak sahaja. Tanpa pihak: jumlah penuh.
  function amountsFor(item, side) {
    const a = getItemAmounts(item);
    if ((side !== 'Lelaki' && side !== 'Perempuan') || item.pihak === side) return a;
    if (!isShared(item)) return { ...a, budget: 0, actual: 0, val: 0, paid: 0, unpaid: 0 };
    const part = n => splitShare(item, n)[side];
    const val = part(a.val);
    const paid = traced(item) || a.isPaid ? sidePaid(item, side, a.val) : part(a.paid);
    return { ...a, budget: part(a.budget), actual: part(a.actual), val, paid, unpaid: Math.max(0, Math.round((val - paid) * 100) / 100) };
  }
  const inParty = (item, side) => side === 'all' || (side === 'Kongsi' ? isShared(item) : item.pihak === side || (isShared(item) && sidePct(item, side) > 0));

  // --- Master KPI Calculations ---
  function calculateMasterStats() {
    let totalBudget = 0;
    let totalActual = 0;
    let totalPaid = 0;
    let completedItems = 0;

    let unpaidLelaki = 0;
    let unpaidPerempuan = 0;
    let unpaidKongsi = 0;
    let paidLelaki = 0;
    let paidPerempuan = 0;
    let paidKongsi = 0;

    appData.expenses.forEach(item => {
      const { budget, actual, val, paid, unpaid, isPaid } = getItemAmounts(item);
      totalBudget += budget;
      totalActual += actual;
      totalPaid += paid;

      const side = item.pihak || 'Kongsi';
      if (isPaid) {
        completedItems += 1;
      }

      if (side === 'Lelaki') {
        paidLelaki += paid;
        unpaidLelaki += unpaid;
      } else if (side === 'Perempuan') {
        paidPerempuan += paid;
        unpaidPerempuan += unpaid;
      } else {
        paidKongsi += paid;
        unpaidKongsi += unpaid;
      }
    });

    const balanceToPay = unpaidLelaki + unpaidPerempuan + unpaidKongsi;
    const totalCost = totalPaid + balanceToPay;
    const paidPercentage = totalCost > 0 ? Math.min(100, Math.round((totalPaid / totalCost) * 100)) : 0;
    const itemsPercentage = appData.expenses.length > 0 ? Math.round((completedItems / appData.expenses.length) * 100) : 0;

    // Guests calculations
    let totalGuests = appData.guests.length;
    let totalPax = 0;
    let confirmedPax = 0;
    let declinedPax = 0;
    let pendingPax = 0;

    appData.guests.forEach(g => {
      const pax = Number(g.pax) || 1;
      totalPax += pax;
      if (g.attendance === 'Akan Hadir' || g.attendance === 'Hadir') {
        confirmedPax += pax;
      } else if (g.attendance === 'Tidak Hadir') {
        declinedPax += pax;
      } else {
        pendingPax += pax;
      }
    });

    return {
      totalBudget,
      totalActual,
      totalPaid,
      totalCost,
      balanceToPay,
      paidPercentage,
      itemsPercentage,
      totalItems: appData.expenses.length,
      completedItems,
      unpaidLelaki,
      unpaidPerempuan,
      unpaidKongsi,
      paidLelaki,
      paidPerempuan,
      paidKongsi,
      totalGuests,
      totalPax,
      confirmedPax,
      declinedPax,
      pendingPax
    };
  }

  // Buang emoji di hadapan tajuk untuk paparan sahaja (data asal tidak diubah)
  function cleanTitle(t) {
    return String(t || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
  }

  // Emoji bahagian, diambil daripada tajuk asal
  function groupIcon(t) {
    if (String(t).includes('Upacara Akad')) return '💍';
    const m = String(t || '').match(/^\p{Extended_Pictographic}\uFE0F?/u);
    return m ? m[0] : '📌';
  }
  const PARTY = {
    Lelaki: { icon: '🤵', label: 'Lelaki', cls: 'c-l' },
    Perempuan: { icon: '👰', label: 'Perempuan', cls: 'c-p' },
    Kongsi: { icon: '🤝', label: 'Bersama', cls: 'c-k' }
  };
  const PHASE_ICON = { tunang: '🌸', nikah: '💍', bertandang: '🏛️' };
  function formatNum(v) {
    return (Number(v) || 0).toLocaleString('ms-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }


  function daysUntil(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const now = new Date();
    return Math.round((new Date(y, m - 1, d) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  }

  // Kiraan hari di laman atas, satu baris bagi setiap majlis
  function renderKira() {
    const list = document.getElementById('hero-kira');
    if (!list) return;
    const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });
    const next = EVENTS.find(e => daysUntil(e.iso) >= 0);
    list.dataset.hari = new Date().toDateString();
    list.replaceChildren(...EVENTS.map(e => {
      const d = daysUntil(e.iso);
      const li = el('li', d < 0 ? 'lepas' : e === next ? 'dekat' : '', '');
      const num = el('span', 'k-hari', '');
      const info = el('span', 'k-info', '');
      const tajuk = el('strong', '', e.title);
      if (d < 0) {
        num.append(el('b', 'k-kata', '✓'));
        info.append(tajuk, el('span', '', 'Selesai'));
      } else {
        num.append(el('b', '', d || 'Hari ini'), el('small', '', d ? 'hari' : ''));
        const hij = el('span', 'jawi', e.hijri.replace(/\s*هـ$/, ''));
        hij.lang = 'ar'; hij.dir = 'rtl'; hij.title = e.hijriRumi;
        const tarikh = el('span', '', e.date);
        if (e.masa) tarikh.append(el('span', 'k-koma', ', '), el('span', 'k-masa', e.masa));
        info.append(tajuk, hij, tarikh);
        if (d > 0) {
          const jam = el('span', 'k-jam', '');
          jam.dataset.t = new Date(`${e.iso}T${e.mula || '00:00'}:00`).getTime();
          info.append(jam);
        }
      }
      li.append(num, info);
      return li;
    }));
    tikKira();
  }

  // Di telefon, kad kiraan duduk di bawah gambar; di skrin besar, di sebelah pengantin
  const telefon = matchMedia('(max-width: 560px)');
  const letakKira = () => {
    const list = document.getElementById('hero-kira');
    if (telefon.matches) document.querySelector('main.wrap').prepend(list); else document.querySelector('.hero-text').append(list);
  };
  letakKira();
  telefon.addEventListener('change', letakKira);

  function tikKira() {
    const list = document.getElementById('hero-kira');
    if (!list || document.hidden) return;
    if (list.dataset.hari !== new Date().toDateString()) return renderKira();
    const z = n => String(n).padStart(2, '0');
    const [j, m, sa] = innerWidth <= 560 ? ['j', 'm', 's'] : [' jam', ' minit', ' saat'];
    list.querySelectorAll('.k-jam').forEach(jam => {
      const s = Math.max(0, Math.floor((jam.dataset.t - Date.now()) / 1000));
      jam.closest('li').querySelector('.k-hari b').textContent = Math.floor(s / 86400);
      jam.textContent = `${z(Math.floor(s / 3600) % 24)}${j} ${z(Math.floor(s / 60) % 60)}${m} ${z(s % 60)}${sa}`;
    });
  }
  setInterval(tikKira, 1000);

  function renderMasterKPI() {
    renderKira();
    renderActivity();
    const badge = document.getElementById('tab-guest-badge');
    if (badge) badge.textContent = appData.guests.length;
  }

  // Dipanggil selepas setiap perubahan data
  function updateHeaderSummary() {
    renderMasterKPI();
  }

  // --- Milestone & Financial Progress Tracker ---
  function renderMilestoneTracker() {
    const grid = document.getElementById('milestone-steps-grid');
    if (!grid) return;
    const pct = items => {
      let paid = 0, val = 0;
      items.forEach(i => { const a = getItemAmounts(i); paid += a.paid; val += a.paid + a.unpaid; });
      return val > 0 ? Math.round(paid / val * 100) : 0;
    };
    const card = (id, title, line1, line2, items) => {
      const done = items.filter(i => i.status === 'Selesai').length;
      const p = pct(items);
      return `<button type="button" class="event ${currentTab === id ? 'on' : ''}" aria-pressed="${currentTab === id}" onclick="window.dashboardApp.switchTab('${id}')">
        <b>${title}</b>
        <span>${line1}</span>
        ${line2 ? `<span>${line2}</span>` : ''}
        <i class="track"><i style="width:${p}%"></i></i>
        <small>${p}% dibayar, ${done}/${items.length} item siap</small>
      </button>`;
    };
    grid.innerHTML = card('all', '📋 Semua majlis', '3 majlis', '', appData.expenses) +
      EVENTS.map(e => card(e.id, PHASE_ICON[e.id] + ' ' + e.title, e.date, e.venue, appData.expenses.filter(x => x.phase === e.id))).join('');
  }

  // Alias untuk serasi dengan panggilan renderMilestones
  function renderMilestones() {
    renderMilestoneTracker();
  }

  // --- Phase Banners Update ---
  function renderPhaseBanners() {
    renderMilestoneTracker();
  }

  // --- Tab Navigation ---
  function switchTab(tabId, targetGroupKey = null) {
    if (tabId === 'sanding') tabId = 'nikah';
    if (currentTab !== tabId) {
      expandedGroupCardIds.clear();
    }
    currentTab = tabId;
    activePihakFilter = 'all'; // reset sub-filter on tab change
    activeCategoryFilter = 'all'; // reset category filter on tab change
    if (targetGroupKey) {
      lastActiveGroupKey = targetGroupKey;
      expandedGroupCardIds.add('card-' + targetGroupKey);
    }

    document.querySelectorAll('.nav-tab-btn').forEach(btn => {
      const isExpenseTab = !['guests', 'rsvp', 'tugas', 'receipts', 'charts'].includes(tabId);
      const on = btn.dataset.tab === tabId || (btn.dataset.tab === 'all' && isExpenseTab);
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-current', on ? 'page' : 'false');
    });

    document.querySelectorAll('.tab-pane').forEach(pane => {
      pane.classList.remove('active');
    });

    document.body.dataset.view = ['guests', 'rsvp', 'tugas', 'receipts', 'charts'].includes(tabId) ? tabId : 'expenses';
    renderMilestoneTracker();

    const targetPane = document.getElementById(`tab-pane-${tabId}`);
    if (targetPane) {
      targetPane.classList.add('active');
    }

    if (tabId === 'rsvp') {
      // dilukis oleh js/rsvp.js
    } else if (tabId === 'tugas') {
      window.renderTugas?.();
    } else if (tabId === 'guests') {
      renderGuestTable();
    } else if (tabId === 'receipts') {
      renderReceiptsGallery();
    } else if (tabId === 'charts') {
      renderCharts();
    } else {
      renderExpensesView();
    }
  }

  // --- Expenses View (Grouped vs Table) ---
  function renderExpensesView() {
    const isAll = currentTab === 'all';
    const activePhaseId = isAll ? null : currentTab;
    const containerId = isAll ? 'all-content-area' : `${activePhaseId}-content-area`;
    const container = document.getElementById(containerId);
    if (!container) return;

    // Bersihkan sebarang item pendua tidak sengaja (akibat klik/submit berulang)
    const prevCount = appData.expenses.length;
    appData.expenses = deduplicateExpenses(appData.expenses);
    if (appData.expenses.length !== prevCount) {
      saveData();
    }

    // Simpan rekod kad yang sedang dibuka di skrin aktif supaya tidak tertutup sendiri semasa render
    const activePane = document.querySelector('.tab-pane.active');
    if (activePane) {
      activePane.querySelectorAll('.group-card:not(.collapsed)').forEach(el => {
        if (el.id) expandedGroupCardIds.add(el.id);
        const gk = el.dataset.groupKey;
        if (gk) {
          expandedGroupCardIds.add(gk);
          expandedGroupCardIds.add('card-' + gk);
        }
      });
    }
    if (lastActiveGroupKey) {
      expandedGroupCardIds.add(lastActiveGroupKey);
      expandedGroupCardIds.add('card-' + lastActiveGroupKey);
      expandedGroupCardIds.add(`card-${isAll ? 'all' : (activePhaseId || 'all')}-${lastActiveGroupKey}`);
    }

    // Get items for current phase
    const phaseItems = isAll ? appData.expenses : appData.expenses.filter(e => e.phase === activePhaseId);

    // Calculate 3-Pillar stats (Lelaki, Perempuan, Kongsi) for current phase
    const pStats = {
      Lelaki: { total: 0, paid: 0, unpaid: 0, count: 0, unpaidCount: 0, shared: 0 },
      Perempuan: { total: 0, paid: 0, unpaid: 0, count: 0, unpaidCount: 0, shared: 0 },
      Kongsi: { total: 0, paid: 0, unpaid: 0, count: 0, unpaidCount: 0 }
    };

    let totalActual = 0;
    let totalPaid = 0;
    let totalUnpaid = 0;
    let totalUnpaidCount = 0;

    phaseItems.forEach(item => {
      const { budget, actual, val, paid, unpaid, isPaid } = getItemAmounts(item);
      totalActual += val;
      totalPaid += paid;
      totalUnpaid += unpaid;
      if (unpaid > 0) totalUnpaidCount += 1;

      ['Lelaki', 'Perempuan', 'Kongsi'].forEach(side => {
        if (!inParty(item, side)) return;
        const m = amountsFor(item, side), p = pStats[side];
        p.total += m.val;
        p.count += 1;
        p.paid += m.paid;
        p.unpaid += m.unpaid;
        if (m.unpaid > 0) p.unpaidCount += 1;
        if (side !== 'Kongsi' && isShared(item)) p.shared += m.val;
      });
    });

    let phaseTitleText = 'Semua Fasa Majlis';
    if (!isAll) {
      if (activePhaseId === 'tunang') phaseTitleText = 'Pertunangan';
      else if (activePhaseId === 'nikah') phaseTitleText = 'Nikah + Sanding';
      else if (activePhaseId === 'bertandang') phaseTitleText = 'Bertandang';
      else {
        const foundPhase = appData.phases ? appData.phases.find(p => p.id === activePhaseId) : null;
        if (foundPhase && foundPhase.title) phaseTitleText = foundPhase.title;
      }
    }

    // Calculate available distinct category groups for current phase and party
    const groupsMapAll = new Map();
    phaseItems.forEach(item => {
      if (!inParty(item, activePihakFilter)) return;
      const grp = item.groupTitle || '✨ Lain-lain Persiapan';
      if (!groupsMapAll.has(grp)) {
        groupsMapAll.set(grp, { title: grp, count: 0, actual: 0, paid: 0 });
      }
      const gObj = groupsMapAll.get(grp);
      gObj.count += 1;
      const val = Number(item.actual) || Number(item.budget) || 0;
      gObj.actual += val;
      if (item.status === 'Selesai') gObj.paid += val;
    });
    const availableGroups = Array.from(groupsMapAll.values());
    availableGroups.sort((a, b) => {
      return getGroupOrderScore(a.title, activePhaseId) - getGroupOrderScore(b.title, activePhaseId);
    });

    // Filter items based on active filters
    const filteredItems = filterExpenseItems(phaseItems);

    const totalAll = totalPaid + totalUnpaid;
    const paidPct = totalAll > 0 ? Math.round(totalPaid / totalAll * 100) : 0;
    const filterOn = activePihakFilter !== 'all' || activeCategoryFilter !== 'all' || expenseFilters.status !== 'all';

    const partyRow = (key, label, cls) => {
      const p = pStats[key];
      const w = p.total > 0 ? Math.round(p.paid / p.total * 100) : 100;
      const on = activePihakFilter === key;
      return `<button type="button" class="party ${cls} ${on ? 'on' : ''}" aria-pressed="${on}" onclick="window.dashboardApp.setPartyFilter('${on ? 'all' : key}')">
        <span class="party-name">${label}</span>
        <span class="party-sum">${formatRM(p.unpaid)}</span>
        <i class="track"><i style="width:${w}%"></i></i>
        <small>${p.unpaidCount} item belum bayar</small>
        <small class="r">${formatRM(p.paid)} sudah bayar</small>
        ${p.shared > 0 ? `<small class="wide">Termasuk ${formatRM(p.shared)} bahagian kos bersama</small>` : ''}
      </button>`;
    };

    const html = `
      <section class="money" aria-label="Ringkasan bayaran ${escapeHtml(phaseTitleText)}">
        <div class="money-main">
          <h2>💳 Baki belum dibayar</h2>
          <p class="big">${formatRM(totalUnpaid)}</p>
          <i class="track thick"><i style="width:${paidPct}%"></i></i>
          <dl>
            <div><dt>✅ Sudah dibayar</dt><dd>${formatRM(totalPaid)} <em>${paidPct}%</em></dd></div>
            <div><dt>🧾 Jumlah kos</dt><dd>${formatRM(totalAll)}</dd></div>
          </dl>
        </div>
        <div class="money-party">
          <h3>👥 Siapa perlu bayar</h3>
          ${partyRow('Lelaki', '🤵 Pihak lelaki', 'c-l')}
          ${partyRow('Perempuan', '👰 Pihak perempuan', 'c-p')}
          ${pStats.Kongsi.total > 0 ? `<button type="button" class="party-shared ${activePihakFilter === 'Kongsi' ? 'on' : ''}" aria-pressed="${activePihakFilter === 'Kongsi'}" onclick="window.dashboardApp.setPartyFilter('${activePihakFilter === 'Kongsi' ? 'all' : 'Kongsi'}')">🤝 Kos bersama ${formatRM(pStats.Kongsi.total)}, sudah dibahagi di atas. <u>${activePihakFilter === 'Kongsi' ? 'Tunjuk semua' : 'Lihat item'}</u></button>` : ''}
        </div>
      </section>

      <div class="tools">
        <label class="search"><span class="vh">Cari item</span>
          <input type="search" id="exp-search-${activePhaseId || 'all'}" value="${escapeHtml(expenseFilters.search)}" placeholder="Cari item atau catatan" oninput="window.dashboardApp.handleSearchChange(this.value)"></label>
        <select aria-label="Bahagian" onchange="window.dashboardApp.setCategoryFilter(this.value)">
          <option value="all">Semua bahagian</option>
          ${availableGroups.map(g => `<option value="${escapeHtml(g.title)}" ${activeCategoryFilter === g.title ? 'selected' : ''}>${groupIcon(g.title)} ${escapeHtml(cleanTitle(g.title))} (${g.count})</option>`).join('')}
        </select>
        <select aria-label="Status bayaran" onchange="window.dashboardApp.handleStatusFilterChange(this.value)">
          <option value="all" ${expenseFilters.status === 'all' ? 'selected' : ''}>Semua status</option>
          <option value="Belum" ${expenseFilters.status === 'Belum' ? 'selected' : ''}>⏳ Belum bayar</option>
          <option value="Deposit" ${expenseFilters.status === 'Deposit' ? 'selected' : ''}>🟣 Deposit</option>
          <option value="Selesai" ${expenseFilters.status === 'Selesai' ? 'selected' : ''}>✅ Sudah bayar</option>
        </select>
        <select aria-label="Susun" onchange="window.dashboardApp.setExpenseSort(this.value)">
          ${[['manual', '↕️ Susunan sendiri'], ['baki', '⬇️ Baki tertinggi'], ['kos', '⬇️ Kos tertinggi'], ['nama', '🔤 Nama A ke Z']].map(o => `<option value="${o[0]}" ${expenseSort === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-primary" onclick="window.dashboardApp.openAddExpenseModal('${activePhaseId || 'nikah'}')">Tambah belanja</button>
      </div>

      <div class="list-head">
        <h2>Senarai belanja</h2>
        <span>${filteredItems.length} item</span>
        ${filterOn ? `<button type="button" class="link" onclick="window.dashboardApp.clearExpenseFilters()">Buang tapisan</button>` : ''}
        <span class="sp"></span>
        ${viewMode === 'grouped' ? `<button type="button" class="link" onclick="window.dashboardApp.expandAllGroups(true)">Buka semua</button>
        <button type="button" class="link" onclick="window.dashboardApp.expandAllGroups(false)">Tutup semua</button>` : ''}
        <button type="button" class="link" onclick="window.dashboardApp.setViewMode('${viewMode === 'grouped' ? 'table' : 'grouped'}')">${viewMode === 'grouped' ? 'Lihat satu senarai' : 'Lihat ikut bahagian'}</button>
      </div>

      <p class="hint">${expenseSort === 'manual' ? 'Tarik ⠿ untuk susun bahagian atau item.' : 'Pilih "Susunan sendiri" untuk tarik dan susun semula.'}</p>

      <div class="expenses-items-wrapper">
        ${renderItemsBlock(filteredItems, isAll)}
      </div>
    `;

    container.innerHTML = html;
  }

  function renderItemsBlock(filteredItems, isAll) {
    if (filteredItems.length === 0) {
      return `<div class="empty"><h3>Tiada item dijumpai</h3><p>Cuba tukar carian atau tapisan, atau tambah item baharu.</p></div>`;
    }
    const manual = expenseSort === 'manual';
    const amt = i => amountsFor(i, activePihakFilter);
    const cost = i => { const a = amt(i); return a.paid + a.unpaid; };
    const sortItems = list => manual ? list : [...list].sort((a, b) =>
      expenseSort === 'baki' ? amt(b).unpaid - amt(a).unpaid
      : expenseSort === 'kos' ? cost(b) - cost(a)
      : String(a.description).localeCompare(String(b.description), 'ms'));
    const sum = list => list.reduce((t, i) => { const a = amt(i); t.budget += a.budget; t.paid += a.paid; t.unpaid += a.unpaid; t.done += i.status === 'Selesai' ? 1 : 0; return t; }, { budget: 0, paid: 0, unpaid: 0, done: 0 });
    const table = (items, showGroup) => {
      const t = sum(items);
      return `
      <table class="items spend">
        <thead><tr>
          <th class="t-grip"><span class="vh">Susun</span></th><th class="t-tick">Siap</th><th class="t-name">Perkara</th>
          <th class="t-party">Pihak</th>
          <th class="num t-cost">Kos (RM)</th><th class="num t-paid">Dah bayar</th><th class="num t-bal">Baki (RM)</th><th class="t-stat">Status</th><th class="t-act"><span class="vh">Tindakan</span></th>
        </tr></thead>
        <tbody data-sortable="items">${renderRowsHTML(sortItems(items), isAll, showGroup)}</tbody>
        <tfoot><tr><td colspan="4">Jumlah ${items.length} item</td><td class="num t-cost">${formatNum(t.paid + t.unpaid)}</td><td class="num t-paid">${formatNum(t.paid)}</td><td class="num t-bal">${formatNum(t.unpaid)}</td><td colspan="2"></td></tr></tfoot>
      </table>`;
    };

    if (viewMode !== 'grouped') return `<div class="panel flat">${table(filteredItems, true)}</div>`;

    const groupsMap = new Map();
    filteredItems.forEach(item => {
      const t = item.groupTitle || '✨ Lain-lain Persiapan';
      if (!groupsMap.has(t)) groupsMap.set(t, []);
      groupsMap.get(t).push(item);
    });
    const ctx = isAll ? 'all' : currentTab;
    const entries = Array.from(groupsMap.entries()).map(e => [...e, sum(e[1])]).sort((a, b) =>
      expenseSort === 'baki' ? b[2].unpaid - a[2].unpaid
      : expenseSort === 'kos' ? (b[2].paid + b[2].unpaid) - (a[2].paid + a[2].unpaid)
      : expenseSort === 'nama' ? cleanTitle(a[0]).localeCompare(cleanTitle(b[0]), 'ms')
      : getGroupOrderScore(a[0], ctx) - getGroupOrderScore(b[0], ctx));
    const searching = !!expenseFilters.search || expenseFilters.status !== 'all' || activeCategoryFilter !== 'all';
    const all = sum(filteredItems);

    return `<div class="panel">
      <div class="g-row g-labels" aria-hidden="true"><span></span><span class="g-name">Perkara</span><span class="g-party">Pihak</span><span class="g-prog">Status</span><span class="num g-cost">Kos (RM)</span><span class="num g-paid">Dah bayar</span><span class="num g-sum">Baki (RM)</span></div>
      <div data-sortable="groups" data-ctx="${ctx}">` + entries.map(([groupTitle, items, t]) => {
      const pct = Math.round(t.done / items.length * 100);
      const groupKey = items[0].groupKey || getStandardGroupKey(groupTitle, items[0]);
      const cardId = `card-${ctx}-${escapeHtml(groupKey)}`;
      const open = searching || expandedGroupCardIds.has(cardId) || expandedGroupCardIds.has(groupKey) || expandedGroupCardIds.has('card-' + groupKey);
      const addArgs = `'${escapeHtml(groupTitle).replace(/'/g, "\\'")}', '${escapeHtml(isAll ? items[0].phase : currentTab)}', '${escapeHtml(items[0].pihak || 'Kongsi')}'`;
      const name = escapeHtml(cleanTitle(groupTitle));
      return `
        <section class="group-card ${open ? '' : 'collapsed'}" id="${cardId}" data-group-key="${escapeHtml(groupKey)}" data-title="${escapeHtml(groupTitle)}">
          <div class="g-bar">
            ${manual ? `<button type="button" class="grip" data-grip aria-label="Susun bahagian ${name}. Guna anak panah atas dan bawah.">⠿</button>` : '<span class="grip"></span>'}
            <button type="button" class="group-head g-row" aria-expanded="${open}" onclick="window.dashboardApp.toggleGroupCard(this)">
              <span class="chev" aria-hidden="true"></span>
              <span class="g-name"><span class="ico" aria-hidden="true">${groupIcon(groupTitle)}</span>${name}</span>
              <span class="g-prog"><i class="track"><i style="width:${pct}%"></i></i>${t.done}/${items.length}</span>
              <span class="num g-cost">${formatNum(t.paid + t.unpaid)}</span>
              <span class="num g-paid">${formatNum(t.paid)}</span>
              <span class="num g-sum">${t.unpaid > 0 ? formatNum(t.unpaid) : (t.paid > 0 ? '✅ Selesai' : '0.00')}</span>
            </button>
          </div>
          <div class="group-card-body">
            ${table(items, false)}
            <button type="button" class="add-row" onclick="window.dashboardApp.openAddExpenseModalWithGroup(${addArgs})">➕ Tambah item dalam ${name}</button>
          </div>
        </section>`;
    }).join('') + `</div>
      <div class="g-row g-total"><span></span><span>Jumlah semua</span><span>${all.done}/${filteredItems.length} siap</span><span class="num g-cost">${formatNum(all.paid + all.unpaid)}</span><span class="num g-paid">${formatNum(all.paid)}</span><span class="num g-sum">${formatNum(all.unpaid)}</span></div>
    </div>`;
  }

  function renderRowsHTML(items, isAll, showGroupInRow = false) {
    const api = 'window.dashboardApp';
    return items.map(item => {
      const { val, paid, unpaid, isPaid } = amountsFor(item, activePihakFilter);
      const full = getItemAmounts(item).val;
      const shared = isShared(item);
      const parts = shared ? splitShare(item, full) : null;
      const isDeposit = item.status === 'Deposit';
      const p = PARTY[item.pihak] || PARTY.Kongsi;
      const name = escapeHtml(item.description);
      const st = isPaid ? 'paid' : isDeposit ? 'dep' : 'due';
      const opt = (v, t, on) => `<option value="${v}" ${on ? 'selected' : ''}>${t}</option>`;
      return `
        <tr class="${isPaid ? 'is-paid' : ''}" data-id="${item.id}" data-phase="${escapeHtml(item.phase || '')}" data-grouptitle="${escapeHtml(item.groupTitle || '')}">
          <td class="t-grip">${expenseSort === 'manual' ? `<button type="button" class="grip" data-grip aria-label="Susun ${name}. Guna anak panah atas dan bawah.">⠿</button>` : ''}</td>
          <td class="t-tick"><button type="button" class="tick-btn ${isPaid ? 'ticked' : ''}" aria-pressed="${isPaid}" aria-label="${isPaid ? 'Tandakan belum' : 'Tandakan siap'}: ${name}" onclick="${api}.quickToggleStatus('${item.id}')"></button></td>
          <td class="t-name"><b>${name}</b>${isAll ? `<small>${PHASE_ICON[item.phase] || ''} ${escapeHtml((EVENTS.find(e => e.id === item.phase) || {}).title || item.phaseTitle || '')}</small>` : ''}${showGroupInRow ? `<small>${groupIcon(item.groupTitle)} ${escapeHtml(cleanTitle(item.groupTitle || item.category))}</small>` : ''}${item.notes ? `<small class="note">📝 ${escapeHtml(item.notes)}</small>` : ''}${shared ? `<span class="split">${['Lelaki', 'Perempuan'].map(side => {
            const ok = halfPaid(item, side), dah = sidePaid(item, side, full), pct = formatPct(sidePct(item, side));
            const state = ok ? '✅ selesai' : dah > 0 ? `🟣 dah ${formatNum(dah)}` : '⏳ belum';
            return `<button type="button" class="half ${ok ? 'ok' : dah > 0 ? 'some' : ''}" aria-pressed="${ok}" aria-label="Bahagian ${side.toLowerCase()} ${pct}, ${formatRM(parts[side])}, ${ok ? 'sudah bayar' : dah > 0 ? 'sudah bayar ' + formatRM(dah) : 'belum bayar'}: ${name}" onclick="${api}.toggleHalfPaid('${item.id}', '${side}')"><span>${PARTY[side].icon} ${pct}</span><b>${full > 0 ? formatNum(parts[side]) : '-'}</b><em>${state}</em></button>`;
          }).join('')}</span>` : ''}</td>
          <td class="t-party">${p.icon} ${p.label}${shared ? `<button type="button" class="split-edit" onclick="${api}.openSplit('${item.id}')" aria-label="Bahagi kos ${name}">⚖️ Bahagi</button>` : ''}</td>
          <td class="num t-cost" data-l="Kos">${formatNum(val)}${shared && val !== full ? `<small>dari ${formatNum(full)}</small>` : ''}</td>
          <td class="num t-paid" data-l="Dah bayar"><button type="button" class="pay ${paid > 0 ? 'has' : ''}" onclick="${api}.openSplit('${item.id}')" aria-label="Catat bayaran ${name}, sudah bayar ${formatRM(paid)}">${paid > 0 ? formatNum(paid) : '➕ Catat'}</button></td>
          <td class="num t-bal ${val > 0 && unpaid === 0 ? 'zero' : ''}" data-l="Baki">${val > 0 ? formatNum(unpaid) : '-'}</td>
          <td class="t-stat"><select class="stat ${st}" aria-label="Status ${name}" onchange="${api}.setExpenseStatus('${item.id}', this.value)">
            ${opt('Belum', '⏳ Belum', !isPaid && !isDeposit)}${opt('Deposit', '🟣 Deposit', isDeposit)}${opt('Selesai', '✅ Selesai', isPaid)}</select></td>
          <td class="t-act">
            <button type="button" class="ib" aria-label="Ubah ${name}" title="Ubah" onclick="${api}.openEditExpenseModal('${item.id}')">✏️</button>
            <details class="more"><summary aria-label="Tindakan lain untuk ${name}"></summary>
              <div class="menu">
                <button type="button" onclick="${api}.handleReceiptAction('${item.id}')">${item.hasReceipt ? '🧾 Lihat resit' : '📎 Muat naik resit'}</button>
                <button type="button" class="danger" onclick="${api}.deleteExpense('${item.id}')">🗑️ Padam</button>
              </div>
            </details>
          </td>
        </tr>`;
    }).join('');
  }

  // --- Sub-Filter Handlers ---
  function setPartyFilter(party) {
    activePihakFilter = party;
    activeCategoryFilter = 'all';
    renderExpensesView();
  }

  function clearExpenseFilters() {
    activePihakFilter = 'all';
    activeCategoryFilter = 'all';
    expenseFilters.status = 'all';
    expenseFilters.search = '';
    renderExpensesView();
  }

  function setCategoryFilter(cat) {
    activeCategoryFilter = cat;
    renderExpensesView();
  }

  function expandAllGroups(expand) {
    const activePane = document.querySelector('.tab-pane.active') || document;
    const cards = activePane.querySelectorAll('.group-card');
    cards.forEach(card => {
      const groupKey = card.dataset.groupKey;
      card.querySelector('.group-head')?.setAttribute('aria-expanded', String(expand));
      if (expand) {
        card.classList.remove('collapsed');
        if (card.id) expandedGroupCardIds.add(card.id);
        if (groupKey) {
          expandedGroupCardIds.add(groupKey);
          expandedGroupCardIds.add('card-' + groupKey);
        }
        const icon = card.querySelector('.group-collapse-icon');
        if (icon) icon.textContent = '▼';
      } else {
        card.classList.add('collapsed');
        if (card.id) expandedGroupCardIds.delete(card.id);
        if (groupKey) {
          expandedGroupCardIds.delete(groupKey);
          expandedGroupCardIds.delete('card-' + groupKey);
        }
        const icon = card.querySelector('.group-collapse-icon');
        if (icon) icon.textContent = '▶';
      }
    });
    if (!expand) {
      expandedGroupCardIds.clear();
      lastActiveGroupKey = null;
    }
  }

  function toggleGroupCard(headerEl) {
    const card = headerEl.closest('.group-card');
    if (!card) return;
    const isCollapsed = card.classList.contains('collapsed');
    headerEl.setAttribute('aria-expanded', String(isCollapsed));
    const groupKey = card.dataset.groupKey;
    if (isCollapsed) {
      card.classList.remove('collapsed');
      if (card.id) expandedGroupCardIds.add(card.id);
      if (groupKey) {
        expandedGroupCardIds.add(groupKey);
        expandedGroupCardIds.add('card-' + groupKey);
      }
      const icon = card.querySelector('.group-collapse-icon');
      if (icon) icon.textContent = '▼';
    } else {
      card.classList.add('collapsed');
      if (card.id) expandedGroupCardIds.delete(card.id);
      if (groupKey) {
        expandedGroupCardIds.delete(groupKey);
        expandedGroupCardIds.delete('card-' + groupKey);
      }
      const icon = card.querySelector('.group-collapse-icon');
      if (icon) icon.textContent = '▶';
    }
  }

  function setViewMode(mode) {
    viewMode = mode;
    renderExpensesView();
  }

  function filterExpenseItems(phaseItems) {
    return phaseItems.filter(item => {
      if (activeCategoryFilter !== 'all' && (item.groupTitle || '✨ Lain-lain Persiapan') !== activeCategoryFilter) {
        return false;
      }
      if (!inParty(item, activePihakFilter)) {
        return false;
      }
      if (expenseFilters.search) {
        const q = expenseFilters.search.toLowerCase();
        const matchDesc = (item.description || '').toLowerCase().includes(q);
        const matchNotes = (item.notes || '').toLowerCase().includes(q);
        const matchCat = (item.category || '').toLowerCase().includes(q);
        const matchGrp = (item.groupTitle || '').toLowerCase().includes(q);
        if (!matchDesc && !matchNotes && !matchCat && !matchGrp) return false;
      }
      if (expenseFilters.status !== 'all') {
        if (expenseFilters.status === 'Selesai' && item.status !== 'Selesai') return false;
        if (expenseFilters.status === 'Belum' && item.status !== 'Belum') return false;
        if (expenseFilters.status === 'Deposit' && item.status !== 'Deposit') return false;
      }
      return true;
    });
  }

  function handleSearchChange(val) {
    expenseFilters.search = (val || '').trim();
    const itemsWrap = document.querySelector('.tab-pane.active .expenses-items-wrapper');
    if (itemsWrap) {
      const isAll = currentTab === 'all';
      const activePhaseId = isAll ? null : currentTab;
      const phaseItems = isAll ? appData.expenses : appData.expenses.filter(e => e.phase === activePhaseId);
      const filtered = filterExpenseItems(phaseItems);
      itemsWrap.innerHTML = renderItemsBlock(filtered, isAll);
    } else {
      renderExpensesView();
    }
  }

  function handleStatusFilterChange(val) {
    expenseFilters.status = val;
    renderExpensesView();
  }

  // --- Quick Status Toggles ---
  function quickToggleStatus(expenseId) {
    const item = appData.expenses.find(e => e.id === expenseId);
    if (!item) return;

    pushHistoryState(item.status === 'Selesai' ? `Tukar status '${item.description}' ke Belum` : `Tanda selesai '${item.description}'`);

    const groupKey = item.groupKey || getStandardGroupKey(item.groupTitle || '', item);
    lastActiveGroupKey = groupKey;
    expandedGroupCardIds.add('card-' + groupKey);

    const scrollY = window.scrollY;

    if (item.status === 'Selesai') {
      // Bayaran separa yang pernah dicatat dikekalkan
      item.status = 'Belum';
      if (item.bayarL && item.bayarP) { item.bayarL = false; item.bayarP = false; }
      if (!isShared(item) && Number(item.dah) >= getItemAmounts(item).val) item.dah = 0;
      syncPaidStatus(item);
      showToast(`'${item.description}' ditukar ke ${item.status === 'Deposit' ? 'Deposit' : 'Belum Bayar'}.`, 'info', true);
    } else {
      item.status = 'Selesai';
      if ((!item.actual || item.actual === 0) && item.budget > 0) {
        item.actual = item.budget;
      }
      showToast(`'${item.description}' ditandakan Selesai Bayar! ✅`, 'success', true);
    }

    saveData();
    renderExpensesView();
    renderPhaseBanners();
    updateHeaderSummary();
    renderMilestoneTracker();
    window.scrollTo({ top: scrollY, behavior: 'instant' });
  }

  // --- Status terus dari senarai ---
  // Tanda bahagian satu pihak dalam kos bersama. Bila dua-dua sudah bayar, item terus jadi Selesai.
  function toggleHalfPaid(id, side) {
    const item = appData.expenses.find(e => e.id === id);
    if (!item) return;
    const now = { Lelaki: halfPaid(item, 'Lelaki'), Perempuan: halfPaid(item, 'Perempuan') };
    now[side] = !now[side];
    const who = side === 'Lelaki' ? 'lelaki' : 'perempuan';
    pushHistoryState(`${now[side] ? 'Tanda bayar' : 'Buang tanda bayar'} bahagian ${who} '${item.description}'`);
    const wasDone = item.status === 'Selesai';
    item.bayarL = now.Lelaki;
    item.bayarP = now.Perempuan;
    if (side === 'Lelaki' && item.dahL) item.dahL = 0;
    if (side === 'Perempuan' && item.dahP) item.dahP = 0;
    if (now.Lelaki && now.Perempuan) {
      item.status = 'Selesai';
      if (!Number(item.actual) && item.budget > 0) item.actual = item.budget;
    } else {
      if (wasDone) item.status = 'Belum';
      syncPaidStatus(item);
    }
    saveData();
    const y = window.scrollY;
    renderExpensesView();
    updateHeaderSummary();
    renderMilestoneTracker();
    window.scrollTo({ top: y, behavior: 'instant' });
    showToast(now.Lelaki && now.Perempuan ? `'${item.description}' sudah dibayar penuh ✅` : `Bahagian ${who} '${item.description}': ${now[side] ? 'sudah bayar' : 'belum bayar'}.`, 'success', true);
  }

  // ---- Tetingkap "Bahagi kos" ----
  let splitId = null;
  let splitPctL = 50;
  const el = id => document.getElementById(id);
  const num = id => Math.max(0, parseFloat(el(id).value) || 0);
  const money = n => n ? String(Math.round(n * 100) / 100) : '';

  function openSplit(id) {
    const item = appData.expenses.find(e => e.id === id);
    if (!item) return;
    splitId = id;
    splitPctL = sharePct(item);
    const { val } = getItemAmounts(item);
    el('split-name').textContent = item.description;
    el('split-total').value = money(val);
    el('split-paid-l').value = money(sidePaid(item, 'Lelaki', val));
    el('split-paid-p').value = money(sidePaid(item, 'Perempuan', val));
    const shared = isShared(item);
    el('split-title').textContent = shared ? 'Bahagi kos dan bayaran' : 'Catat bayaran';
    el('split-icon').textContent = (PARTY[item.pihak] || PARTY.Kongsi).icon;
    el('split-shared').hidden = !shared;
    el('split-single').hidden = shared;
    el('split-paid-one').value = money(getItemAmounts(item).paid);
    paintSplit();
    openModal('split-modal');
  }

  function paintSplit(skip) {
    const total = num('split-total'), s = splitShare({ bahagiL: splitPctL }, total);
    const set = (id, v) => { if (id !== skip) el(id).value = v; };
    const round = n => String(Math.round(n * 100) / 100);
    set('split-pct-l', round(splitPctL)); set('split-pct-p', round(100 - splitPctL));
    set('split-rm-l', total ? round(s.Lelaki) : ''); set('split-rm-p', total ? round(s.Perempuan) : '');
    ['l', 'p'].forEach(k => { el('split-rm-' + k).disabled = !total; });
    document.querySelectorAll('#split-presets button').forEach(b => b.setAttribute('aria-pressed', Math.abs(Number(b.dataset.l) - splitPctL) < 0.005));
    [['l', s.Lelaki], ['p', s.Perempuan], ['one', total]].forEach(([k, share]) => {
      const left = Math.round((share - num('split-paid-' + k)) * 100) / 100;
      el('split-left-' + k).textContent = !total ? 'Isi jumlah kos dahulu' : left > 0 ? `Baki ${formatRM(left)}` : left < 0 ? `Terlebih ${formatRM(-left)}` : '✅ Selesai';
    });
  }

  function handleSplitInput(ev) {
    const id = ev.target.id, total = num('split-total');
    const clamp = n => Math.min(100, Math.max(0, n));
    if (id === 'split-pct-l') splitPctL = clamp(num(id));
    else if (id === 'split-pct-p') splitPctL = 100 - clamp(num(id));
    else if (id === 'split-rm-l' && total) splitPctL = clamp(num(id) / total * 100);
    else if (id === 'split-rm-p' && total) splitPctL = 100 - clamp(num(id) / total * 100);
    paintSplit(id);
  }

  function saveSplit(ev) {
    ev.preventDefault();
    const item = appData.expenses.find(e => e.id === splitId);
    if (!item) { closeModal('split-modal'); return; }
    pushHistoryState(`${isShared(item) ? 'Bahagi kos' : 'Catat bayaran'} '${item.description}'`);
    const total = num('split-total'), before = getItemAmounts(item).val;
    if (Math.abs(total - before) > 0.004) { item.actual = total; if (!total) item.budget = 0; }
    if (!isShared(item)) {
      if (item.status === 'Selesai') item.status = 'Belum';
      item.dah = total > 0 ? Math.min(total, num('split-paid-one')) : 0;
      syncPaidStatus(item);
    } else item.bahagiL = Math.round(splitPctL * 1e6) / 1e6;
    if (isShared(item) && total > 0) {
      const s = splitShare(item, total);
      const full = { L: num('split-paid-l') >= s.Lelaki - 0.004, P: num('split-paid-p') >= s.Perempuan - 0.004 };
      item.bayarL = full.L && s.Lelaki > 0; item.bayarP = full.P && s.Perempuan > 0;
      item.dahL = full.L ? 0 : num('split-paid-l'); item.dahP = full.P ? 0 : num('split-paid-p');
      if (item.status === 'Selesai') item.status = 'Belum';
      syncPaidStatus(item);
    }
    saveData();
    closeModal('split-modal');
    const y = window.scrollY;
    renderExpensesView();
    updateHeaderSummary();
    renderMilestoneTracker();
    window.scrollTo({ top: y, behavior: 'instant' });
    showToast(`'${item.description}' disimpan ✅`, 'success', true);
  }

  function initSplit() {
    el('split-form').addEventListener('input', handleSplitInput);
    el('split-form').addEventListener('submit', saveSplit);
    el('split-form').addEventListener('click', ev => {
      const b = ev.target.closest('[data-l], [data-full]');
      if (!b) return;
      if (b.dataset.l) splitPctL = Number(b.dataset.l);
      else el('split-paid-' + b.dataset.full).value = el(b.dataset.full === 'one' ? 'split-total' : 'split-rm-' + b.dataset.full).value;
      paintSplit();
    });
    // Kemas format nombor selepas selesai menaip
    el('split-form').addEventListener('change', () => paintSplit());
  }

  // Borang: status dan "Dah bayar" sentiasa sepadan
  function linkPaidField(ev) {
    const f = id => document.getElementById('modal-exp-' + id);
    const cost = parseFloat(f('actual').value) || 0, paid = parseFloat(f('paid').value) || 0, id = ev.target.id;
    if (f('pihak').value === 'Kongsi') return;
    if (id === 'modal-exp-status') f('paid').value = f('status').value === 'Selesai' ? money(cost) : f('status').value === 'Belum' ? '' : paid >= cost ? '' : f('paid').value;
    else if (id === 'modal-exp-actual' && f('status').value === 'Selesai') f('paid').value = money(cost);
    else if (id === 'modal-exp-paid') f('status').value = paid > 0 && cost > 0 && paid >= cost ? 'Selesai' : paid > 0 ? 'Deposit' : 'Belum';
  }

  // Borang: tunjuk pembahagian hanya untuk kos bersama
  function updateSplitPreview() {
    const v = id => document.getElementById(id).value;
    const wrap = document.getElementById('modal-exp-split');
    wrap.hidden = v('modal-exp-pihak') !== 'Kongsi';
    document.getElementById('modal-exp-paid-wrap').hidden = !wrap.hidden;
    const s = splitShare({ bahagiL: v('modal-exp-share') }, parseFloat(v('modal-exp-actual')) || 0);
    document.getElementById('modal-exp-split-out').textContent = `🤵 Lelaki ${formatRM(s.Lelaki)}   👰 Perempuan ${formatRM(s.Perempuan)}`;
  }

  function setExpenseStatus(id, status) {
    const item = appData.expenses.find(e => e.id === id);
    if (!item || item.status === status) return;
    if (status === 'Selesai') { quickToggleStatus(id); return; }
    if (status === 'Deposit') { renderExpensesView(); openSplit(id); return; } // catat berapa yang sudah dibayar
    pushHistoryState(`Tukar status '${item.description}' ke Belum`);
    item.status = 'Belum';
    clearPaid(item);
    saveData();
    const y = window.scrollY;
    renderExpensesView();
    updateHeaderSummary();
    renderMilestoneTracker();
    window.scrollTo({ top: y, behavior: 'instant' });
showToast(`Status '${item.description}' ditukar ke Belum.`, 'success', true);
  }

  function setExpenseSort(v) {
    expenseSort = v;
    renderExpensesView();
  }

  // --- Tarik dan susun: tetikus, sentuhan dan papan kekunci ---
  // Susunan baharu mengisi slot asal item yang kelihatan, jadi item yang ditapis tidak terusik.
  function commitOrder(list, label) {
    if (list.dataset.sortable === 'gst-orang' || list.dataset.sortable === 'gst-kumpulan') return commitGuestOrder(list, label);
    if (list.dataset.sortable === 'items') {
      const ids = [...list.children].map(r => r.dataset.id);
      const set = new Set(ids);
      const slots = [];
      appData.expenses.forEach((e, i) => { if (set.has(e.id)) slots.push(i); });
      if (slots.every((s, k) => appData.expenses[s].id === ids[k])) return;
      pushHistoryState(label);
      const byId = new Map(appData.expenses.map(e => [e.id, e]));
      slots.forEach((s, k) => { appData.expenses[s] = byId.get(ids[k]); });
    } else {
      const ctx = list.dataset.ctx;
      const seen = [...list.children].map(c => c.dataset.title);
      const inCtx = appData.expenses.filter(e => ctx === 'all' || e.phase === ctx).map(e => e.groupTitle || '✨ Lain-lain Persiapan');
      const full = [...new Set(inCtx)].sort((a, b) => getGroupOrderScore(a, ctx) - getGroupOrderScore(b, ctx));
      const slots = full.map((t, i) => seen.includes(t) ? i : -1).filter(i => i >= 0);
      if (slots.every((s, k) => full[s] === seen[k])) return;
      pushHistoryState(label);
      slots.forEach((s, k) => { full[s] = seen[k]; });
      appData.groupOrder = { ...(appData.groupOrder || {}), [ctx]: full };
    }
    saveData();
    showToast('Susunan disimpan.', 'success', true);
  }

  // Tetamu: orang mengikut kedudukan dalam appData.guests, kumpulan dalam groupOrder['tetamu_...']
  function commitGuestOrder(list, label) {
    if (list.dataset.sortable === 'gst-orang') {
      const ids = [...list.children].map(x => x.dataset.id), set = new Set(ids), slots = [];
      appData.guests.forEach((g, i) => { if (set.has(g.id)) slots.push(i); });
      if (slots.every((at, k) => appData.guests[at].id === ids[k])) return;
      pushHistoryState(label);
      const byId = new Map(appData.guests.map(g => [g.id, g]));
      slots.forEach((at, k) => { appData.guests[at] = byId.get(ids[k]); });
    } else {
      const nampak = [...list.children].map(x => x.dataset.kunci), penuh = JSON.parse(list.dataset.penuh);
      const slots = penuh.map((k, i) => nampak.includes(k) ? i : -1).filter(i => i >= 0);
      if (slots.every((at, k) => penuh[at] === nampak[k])) return;
      pushHistoryState(label);
      slots.forEach((at, k) => { penuh[at] = nampak[k]; });
      appData.groupOrder = { ...(appData.groupOrder || {}), [list.dataset.ctx]: penuh };
      guestFilters.sort = 'sendiri';
      document.getElementById('guest-sort').value = 'sendiri';
    }
    saveData();
    const y = scrollY;
    renderGuestTable();
    scrollTo({ top: y, behavior: 'instant' });
    showToast('Susunan disimpan.', 'success', true);
  }

  // Kumpulan atau tempat dilepaskan di kategori, tempat atau segmen lain
  function commitPindahKumpulan(kunci, dari, ke, sebelum, habis) {
    const side = guestFilters.side, nama = kunci.slice(2), induk = kunci[0] === 'i';
    const ahli = guestGroups(appData.guests.filter(g => g.side === side && segOf(g) === dari.seg)).filter(gr => {
      if (!induk) return gr.key === nama;
      const x = susunOf(side, gr.name, gr.seg);
      return x.induk === nama && x.kat === dari.kat;
    });
    if (!ahli.length) return renderGuestTable();
    const papar = induk ? nama : ahli[0].name, k = kats().find(q => q.id === ke.kat), q = segList(side).find(x => x.id === ke.seg);
    pushHistoryState(`Pindah ${papar}`);
    const buka = induk && openInduk.delete([side, dari.seg, dari.kat, nama].join('|'));
    ahli.forEach(gr => {
      simpanSusun(side, gr.name, ke.kat, induk ? nama : ke.tempat);
      if (ke.seg !== dari.seg) gr.list.forEach(g => { g.seg = ke.seg; });
    });
    if (buka) openInduk.add([side, ke.seg, ke.kat, nama].join('|'));
    if (!habis) {
      const penuh = JSON.parse(ke.penuh).filter(x => x !== kunci);
      penuh.splice(sebelum ? penuh.indexOf(sebelum) + 1 : 0, 0, kunci);
      appData.groupOrder = { ...(appData.groupOrder || {}), [ke.ctx]: penuh };
      guestFilters.sort = 'sendiri';
      el('guest-sort').value = 'sendiri';
    } else if ((appData.groupOrder || {})[ke.ctx]) {
      appData.groupOrder = { ...appData.groupOrder, [ke.ctx]: [...appData.groupOrder[ke.ctx].filter(x => x !== kunci), kunci] };
    }
    saveData();
    lukisSemula();
    showToast(`${papar} kini di bawah ${ke.tempat || (ke.seg !== dari.seg || !k ? q.nama : k.nama)}.`, 'success', true);
  }
  function commitPindahOrang(id, card) {
    const g = appData.guests.find(x => x.id === id), contoh = appData.guests.find(x => x.side === guestFilters.side && guestGroupName(x).toLowerCase() === card.dataset.guestGroup && segOf(x) === card.dataset.guestSeg);
    if (!g || !contoh) return renderGuestTable();
    const nama = guestGroupName(contoh);
    pushHistoryState(`Pindah ${g.nama} ke ${nama}`);
    g.group = nama; g.seg = segOf(contoh); g.cabang = '';
    saveData();
    lukisSemula();
    showToast(`${g.nama} dipindahkan ke ${nama}.`, 'success', true);
  }
  function lukisSemula() {
    const y = scrollY;
    renderGuestTable();
    scrollTo({ top: y, behavior: 'instant' });
  }

  // Seret dalam tab Tetamu: boleh merentasi kategori, tempat, segmen dan kumpulan
  function seretTetamu() {
    const panel = el('guest-panel'), B = document.body.classList;
    let d = null, raf = 0;
    const kotak = n => n.getBoundingClientRect(), dalam = (rc, y) => y >= rc.top && y < rc.bottom, nampak = n => n.getClientRects().length > 0;
    const tanda = n => { if (d.ke === n) return; d.ke?.classList.remove('lepas'); d.ke = n; n?.classList.add('lepas'); };
    const sisip = list => {
      const adik = [...list.children].find(x => x !== d.el && kotak(x).top + kotak(x).height / 2 > d.y);
      if (adik ? d.el.nextElementSibling !== adik : list.lastElementChild !== d.el) { adik ? adik.before(d.el) : list.append(d.el); d.gerak = true; }
    };
    const julat = list => { const h = list.previousElementSibling, r = kotak(list); return { top: h && !h.dataset.sortable && nampak(h) ? kotak(h).top : r.top, bottom: r.bottom }; };
    const letak = () => {
      if (d.jenis === 'orang') {
        const kepala = [...panel.querySelectorAll('.group-card > .g-bar')].find(b => nampak(b) && !b.parentElement.contains(d.el) && dalam(kotak(b), d.y));
        tanda(kepala ? kepala.parentElement : null);
        const ind = !kepala && [...panel.querySelectorAll('.ind:not(.buka) > .g-bar')].find(b => dalam(kotak(b), d.y));
        if (ind !== d.atas) { d.atas = ind || null; d.sejak = performance.now(); }
        if (kepala || ind) return;
        const senarai = [...d.table.querySelectorAll('tbody[data-sortable]')].find(t => { const r = julat(t); return dalam(r, d.y); });
        if (senarai) sisip(senarai);
        return;
      }
      const satu = d.jenis === 'kumpulan';
      if (satu) {
        const ind = [...panel.querySelectorAll('.ind')].find(n => {
          if (n.contains(d.el)) return false;
          const r = kotak(n.querySelector('.g-bar')), q = r.height * .25;
          return d.y >= r.top + q && d.y < r.bottom - q;
        });
        tanda(ind || null);
        if (ind) return;
      }
      const senarai = [...panel.querySelectorAll(satu ? '.ind-body, .kt-list' : '.kt-list')].filter(n => n.classList.contains('kt-list') || nampak(n)).filter(n => dalam(julat(n), d.y));
      const pilih = senarai.find(n => n.classList.contains('ind-body') && dalam(kotak(n), d.y)) || senarai.find(n => n.classList.contains('kt-list'));
      if (pilih) sisip(pilih);
    };
    const detik = () => {
      if (!d) return;
      // Skrin hanya bergerak bila penunjuk sengaja ditarik ke tepi, dan perlahan
      const lebar = innerWidth > 860, naik = (lebar ? 135 : 95) - d.y, turun = d.y - (innerHeight - (lebar ? 60 : 105)), jauh = d.y - d.mula;
      const v = naik > 0 && jauh < -40 ? -Math.min(8, 2 + naik / 8) : turun > 0 && jauh > 40 ? Math.min(8, 2 + turun / 8) : 0;
      if (v) { scrollBy({ top: v, behavior: 'instant' }); letak(); }
      // Berhenti sekejap di atas UiTM yang tertutup: ia terbuka
      if (d.atas && performance.now() - d.sejak > 450) {
        const ind = d.atas.parentElement;
        ind.classList.add('buka');
        ind.querySelector('.ind-body').hidden = false;
        d.atas = null;
      }
      raf = requestAnimationFrame(detik);
    };
    const tamat = jadi => {
      if (!d) return;
      const { el: n, asal, sebelah, ke, gerak, jenis } = d;
      cancelAnimationFrame(raf);
      // Sauh: benda yang dilepaskan (atau tempat ia masuk) kekal di titik skrin yang sama
      const sauh = jadi && ke ? ke : n, { kunci, id } = sauh.dataset, seg = (sauh === n ? n.parentElement : sauh.parentElement).dataset.seg, tinggi = kotak(sauh).top;
      const cari = () => id ? panel.querySelector(`tr[data-id="${CSS.escape(id)}"]`) : [...panel.querySelectorAll('[data-kunci]')].find(x => x.dataset.kunci === kunci && x.parentElement.dataset.seg === seg);
      const kekal = () => {
        document.body.style.minHeight = '';
        const x = cari();
        if (x && nampak(x)) scrollBy({ top: kotak(x).top - tinggi, behavior: 'instant' });
      };
      tanda(null);
      n.classList.remove('dragging');
      B.remove('is-sorting', 'seret-kumpulan', 'seret-tempat', 'seret-orang');
      d = null;
      if (!jadi) { sebelah ? sebelah.before(n) : asal.append(n); renderGuestTable(); return kekal(); }
      simpanSeret(n, asal, ke, gerak, jenis);
      kekal();
    };
    const simpanSeret = (n, asal, ke, gerak, jenis) => {
      if (jenis === 'orang') {
        if (ke) return commitPindahOrang(n.dataset.id, ke);
        const baru = n.parentElement;
        if (baru !== asal) return commitLabelOrang(n.dataset.id, baru);
        if (gerak) commitGuestOrder(asal, `Susun ${n.querySelector('.t-name b').textContent}`);
        return;
      }
      if (ke) return commitPindahKumpulan(n.dataset.kunci, asal.dataset, ke.querySelector('.ind-body').dataset, null, true);
      const baru = n.parentElement;
      if (baru !== asal) commitPindahKumpulan(n.dataset.kunci, asal.dataset, baru.dataset, n.previousElementSibling?.dataset.kunci);
      else if (gerak) commitGuestOrder(asal, `Susun ${n.dataset.kunci.slice(2)}`);
    };
    const commitLabelOrang = (id, list) => {
      const g = appData.guests.find(x => x.id === id), ids = [...list.children].map(x => x.dataset.id), set = new Set(ids), slots = [];
      pushHistoryState(`Tukar label ${g.nama}`);
      g.cabang = list.dataset.label;
      appData.guests.forEach((x, i) => { if (set.has(x.id)) slots.push(i); });
      const byId = new Map(appData.guests.map(x => [x.id, x]));
      slots.forEach((at, k) => { appData.guests[at] = byId.get(ids[k]); });
      saveData();
      lukisSemula();
      showToast(g.cabang ? `${g.nama} kini di bawah ${g.cabang}.` : `Label ${g.nama} dibuang.`, 'success', true);
    };
    panel.addEventListener('pointerdown', e => {
      const grip = e.target.closest('[data-grip]');
      if (!grip || e.button > 0 || d) return;
      e.preventDefault();
      const n = grip.closest('tr, .group-card, .ind'), jenis = n.matches('tr') ? 'orang' : n.matches('.ind') ? 'tempat' : 'kumpulan', atas = kotak(grip).top;
      d = { el: n, jenis, asal: n.parentElement, sebelah: n.nextElementSibling, table: n.closest('table'), id: e.pointerId, y: e.clientY, mula: e.clientY, gerak: false, ke: null, atas: null };
      document.body.style.minHeight = document.documentElement.scrollHeight + 'px'; // halaman tidak memendek semasa kumpulan ditutup
      B.add('is-sorting', 'seret-' + jenis);
      n.classList.add('dragging');
      // Elemen berpindah dalam halaman; pegang penunjuk pada dokumen supaya sentuhan tidak terputus
      try { document.documentElement.setPointerCapture(e.pointerId); } catch {}
      scrollBy({ top: kotak(grip).top - atas, behavior: 'instant' });
      raf = requestAnimationFrame(detik);
    });
    document.addEventListener('pointermove', e => { if (d && e.pointerId === d.id) { d.y = e.clientY; letak(); } });
    document.addEventListener('pointerup', e => { if (d && e.pointerId === d.id) tamat(true); });
    document.addEventListener('pointercancel', e => { if (d && e.pointerId === d.id) tamat(false); });
    document.addEventListener('keydown', e => { if (d && e.key === 'Escape') { e.stopPropagation(); tamat(false); } }, true);
  }

  function initSorting() {
    let drag = null, raf = 0;
    const place = () => {
      const { el, list } = drag;
      for (const sib of list.children) {
        if (sib === el) continue;
        const r = sib.getBoundingClientRect(), mid = r.top + r.height / 2;
        const before = sib.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING;
        if (before && drag.y > mid) { sib.after(el); drag.moved = true; }
        else if (!before && drag.y < mid) { sib.before(el); drag.moved = true; break; }
      }
    };
    const tick = () => {
      if (!drag) return;
      const edge = 110, v = drag.y < edge ? -9 : drag.y > innerHeight - 70 ? 9 : 0;
      if (v) { window.scrollBy(0, v); place(); }
      raf = requestAnimationFrame(tick);
    };
    const end = commit => {
      if (!drag) return;
      const { el, list, label, home } = drag;
      cancelAnimationFrame(raf);
      el.classList.remove('dragging');
      list.classList.remove('sorting');
      document.body.classList.remove('is-sorting');
      if (commit && drag.moved) commitOrder(list, label);
      else if (!commit) home ? home.before(el) : list.append(el);
      drag = null;
    };
    const label = el => el.dataset.kunci ? `Susun ${el.dataset.kunci.slice(2)}` : el.dataset.title ? `Susun ${cleanTitle(el.dataset.title)}` : `Susun ${el.querySelector('.t-name b')?.textContent || 'item'}`;

    document.addEventListener('pointerdown', e => {
      const grip = e.target.closest('[data-grip]');
      if (!grip || e.button > 0 || drag || grip.closest('#guest-panel')) return;
      const el = grip.closest('tr, .group-card'), list = el.parentElement;
      e.preventDefault();
      drag = { el, list, id: e.pointerId, y: e.clientY, moved: false, label: label(el), home: el.nextElementSibling };
      list.classList.add('sorting');
      document.body.classList.add('is-sorting');
      el.classList.add('dragging');
      if (list.dataset.sortable === 'groups') window.scrollBy(0, el.getBoundingClientRect().top + 26 - e.clientY);
      raf = requestAnimationFrame(tick);
    });
    document.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.id) { drag.y = e.clientY; place(); } });
    document.addEventListener('pointerup', e => { if (drag && e.pointerId === drag.id) end(true); });
    document.addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) end(false); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') return end(false);
      const grip = e.target.closest?.('[data-grip]');
      if (!grip || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const el = grip.closest('tr, .group-card, .ind'), sib = e.key === 'ArrowUp' ? el.previousElementSibling : el.nextElementSibling;
      const { kunci, id } = el.dataset;
      if (!sib) {
        // Di hujung kategori: teruskan ke kategori sebelah
        if (!kunci || !el.parentElement.matches('.kt-list')) return;
        const semua = [...document.querySelectorAll('#guest-panel .kt-list')], asal = el.parentElement, ke = semua[semua.indexOf(asal) + (e.key === 'ArrowUp' ? -1 : 1)];
        if (!ke) return;
        commitPindahKumpulan(kunci, asal.dataset, ke.dataset, e.key === 'ArrowUp' ? ke.lastElementChild?.dataset.kunci : null);
      } else {
        e.key === 'ArrowUp' ? sib.before(el) : sib.after(el);
        commitOrder(el.parentElement, label(el));
      }
      const kini = grip.isConnected ? grip : [...document.querySelectorAll('#guest-panel [data-kunci], #guest-panel tr[data-id]')].find(x => kunci ? x.dataset.kunci === kunci : x.dataset.id === id)?.querySelector('[data-grip]');
      kini?.focus();
    });
  }

  function moveExpenseItem(expenseId, direction) {
    const item = appData.expenses.find(e => e.id === expenseId);
    if (!item) return;

    const groupTitle = item.groupTitle || '✨ Lain-lain Persiapan';
    const phase = item.phase;
    
    const groupItems = appData.expenses.filter(e => (e.groupTitle || '✨ Lain-lain Persiapan') === groupTitle && e.phase === phase);
    const currIdxInGroup = groupItems.findIndex(e => e.id === expenseId);
    if (currIdxInGroup === -1) return;

    pushHistoryState(`Alih '${item.description}' ${direction === 'up' ? 'ke atas' : 'ke bawah'}`);

    if (direction === 'up' && currIdxInGroup > 0) {
      const neighbor = groupItems[currIdxInGroup - 1];
      swapExpenseItems(item.id, neighbor.id);
    } else if (direction === 'down' && currIdxInGroup < groupItems.length - 1) {
      const neighbor = groupItems[currIdxInGroup + 1];
      swapExpenseItems(item.id, neighbor.id);
    } else {
      return;
    }

    const groupKey = item.groupKey || getStandardGroupKey(item.groupTitle || '', item);
    lastActiveGroupKey = groupKey;
    expandedGroupCardIds.add('card-' + groupKey);

    saveData();
    const scrollY = window.scrollY;
    renderExpensesView();
    window.scrollTo({ top: scrollY, behavior: 'instant' });
    showToast(`Turutan '${item.description}' dialih.`, 'info', true);
  }

  function swapExpenseItems(idA, idB) {
    const idxA = appData.expenses.findIndex(e => e.id === idA);
    const idxB = appData.expenses.findIndex(e => e.id === idB);
    if (idxA !== -1 && idxB !== -1) {
      const temp = appData.expenses[idxA];
      appData.expenses[idxA] = appData.expenses[idxB];
      appData.expenses[idxB] = temp;
    }
  }

  // --- Receipt Storage & Modal Handling ---
  async function handleReceiptAction(expenseId) {
    const item = appData.expenses.find(e => e.id === expenseId);
    if (!item) return;

    if (item.hasReceipt) {
      openReceiptModal(expenseId);
    } else {
      triggerUploadReceipt(expenseId);
    }
  }

  function triggerUploadReceipt(expenseId) {
    pendingReceiptExpenseId = expenseId;
    const fileInput = document.getElementById('receipt-upload-input');
    if (fileInput) {
      fileInput.value = '';
      fileInput.click();
    }
  }

  async function openReceiptModal(expenseIdOrReceiptId) {
    let receipt = await dbGetReceipt(expenseIdOrReceiptId);
    let item = appData.expenses.find(e => e.id === expenseIdOrReceiptId);

    if (!receipt && item) {
      showToast('Tiada fail resit dijumpai untuk item ini.', 'info');
      return;
    }

    if (!receipt) {
      showToast('Resit tidak dijumpai.', 'error');
      return;
    }

    activeViewingReceiptId = receipt.id;

    const titleEl = document.getElementById('receipt-modal-title');
    const imgWrap = document.getElementById('receipt-modal-img-wrap');
    const metaEl = document.getElementById('receipt-modal-meta');
    const downloadBtn = document.getElementById('btn-download-receipt');
    const deleteBtn = document.getElementById('btn-delete-receipt');

    const desc = receipt.expenseDesc || (item ? item.description : 'Resit Bayaran');
    if (titleEl) titleEl.textContent = `Pratonton Resit: ${desc}`;

    // Render Preview
    if (imgWrap) {
      const isPdf = (receipt.fileType && receipt.fileType.includes('pdf')) || (receipt.fileName && receipt.fileName.toLowerCase().endsWith('.pdf'));
      if (isPdf) {
        imgWrap.innerHTML = `
          <div style="padding:40px; text-align:center;">
            <div style="font-size:3.5rem; margin-bottom:8px;">📄</div>
            <p style="font-weight:700; color:var(--text-dark);">${escapeHtml(receipt.fileName)}</p>
            <p style="font-size:0.8rem; color:var(--text-muted); margin-top:4px;">Dokumen PDF (${formatFileSize(receipt.fileSize)})</p>
          </div>
        `;
      } else {
        imgWrap.innerHTML = `
          <img src="${receipt.fileData}" alt="${escapeHtml(desc)}" style="max-width:100%; max-height:460px; object-fit:contain; border-radius:6px; box-shadow:0 4px 14px rgba(0,0,0,0.08);">
        `;
      }
    }

    // Render Metadata
    if (metaEl) {
      const phaseStr = receipt.phase || (item ? item.phaseTitle : 'Umum');
      const amtStr = receipt.amount ? formatRM(receipt.amount) : (item ? formatRM(item.actual || item.budget) : '-');
      metaEl.innerHTML = `
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap:8px;">
          <div><strong>📌 Perkara:</strong> ${escapeHtml(desc)}</div>
          <div><strong>💰 Jumlah Bayaran:</strong> ${amtStr}</div>
          <div><strong>🗓️ Fasa Majlis:</strong> ${escapeHtml(phaseStr)}</div>
          <div><strong>📁 Nama Fail:</strong> ${escapeHtml(receipt.fileName || 'resit.jpg')} (${formatFileSize(receipt.fileSize)})</div>
          <div><strong>⏰ Dimuat Naik:</strong> ${receipt.uploadDate || '-'}</div>
          ${receipt.notes ? `<div style="grid-column: 1 / -1;"><strong>📝 Catatan:</strong> ${escapeHtml(receipt.notes)}</div>` : ''}
        </div>
      `;
    }

    // Configure Download
    if (downloadBtn) {
      downloadBtn.href = receipt.fileData;
      downloadBtn.download = receipt.fileName || 'resit_kahwin.jpg';
    }

    // Configure Delete
    if (deleteBtn) {
      deleteBtn.onclick = () => deleteReceiptForExpense(receipt.id);
    }

    openModal('receipt-modal');
  }

  async function deleteReceiptForExpense(receiptId) {
    if (!confirm('Adakah anda pasti ingin memadam resit ini?')) return;

    await dbDeleteReceipt(receiptId);
    
    // Unmark expense if associated
    const item = appData.expenses.find(e => e.id === receiptId);
    if (item) {
      item.hasReceipt = false;
      saveData();
    }

    await syncReceiptFlags();
    closeModal('receipt-modal');
    showToast('Resit telah dipadam.', 'info');

    if (currentTab === 'receipts') {
      renderReceiptsGallery();
    } else {
      renderExpensesView();
    }
  }

  // --- Peti Resit & Dokumen Tab ---
  async function renderReceiptsGallery() {
    const container = document.getElementById('receipts-gallery-container');
    if (!container) return;

    const receipts = await dbGetAllReceipts();
    const badge = document.getElementById('tab-receipts-badge');
    if (badge) badge.textContent = receipts.length;

    if (receipts.length === 0) {
      container.innerHTML = `
        <div class="empty"><h3>Belum ada resit</h3><p>Simpan resit deposit, invois katering atau dewan dan dokumen nikah di sini. Fail disimpan dalam peranti ini sahaja.</p>
        <button class="btn btn-primary" onclick="window.dashboardApp.promptUploadGeneralReceipt()">Muat naik resit pertama</button></div>
      `;
      return;
    }

    let galleryHtml = `<div class="receipts-gallery-grid">`;

    receipts.forEach(r => {
      const isPdf = (r.fileType && r.fileType.includes('pdf')) || (r.fileName && r.fileName.toLowerCase().endsWith('.pdf'));
      const desc = r.expenseDesc || 'Dokumen / Resit';
      const phaseTitle = r.phase || 'Umum';

      galleryHtml += `
        <div class="receipt-card">
          <div class="receipt-thumb-wrap" onclick="window.dashboardApp.openReceiptModal('${r.id}')">
            ${isPdf 
              ? `<div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%;"><span style="font-size:3rem;">📄</span><span style="font-size:0.75rem; font-weight:700; color:var(--primary); margin-top:4px;">DOKUMEN PDF</span></div>` 
              : `<img src="${r.fileData}" alt="${escapeHtml(desc)}" class="receipt-thumb-img">`
            }
          </div>
          <div class="receipt-card-body">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
              <span class="tag-pill" style="font-size:0.72rem;">${escapeHtml(phaseTitle)}</span>
              <span style="font-size:0.72rem; color:var(--text-muted);">${r.uploadDate ? r.uploadDate.split(',')[0] : ''}</span>
            </div>
            <h4 style="font-size:0.92rem; font-weight:700; color:var(--text-dark); margin-bottom:4px; line-height:1.3;">
              ${escapeHtml(desc)}
            </h4>
            <div style="font-size:0.85rem; font-weight:700; color:var(--emerald-dark); margin-bottom:8px;">
              ${r.amount ? formatRM(r.amount) : '-'}
            </div>
            <div style="font-size:0.74rem; color:var(--text-muted); margin-bottom:12px;">
              ${escapeHtml(r.fileName || 'fail')} • ${formatFileSize(r.fileSize)}
            </div>
            <div style="display:flex; gap:6px; margin-top:auto;">
              <button class="btn btn-outline btn-sm" style="flex:1;" onclick="window.dashboardApp.openReceiptModal('${r.id}')">
                Lihat
              </button>
              <a href="${r.fileData}" download="${r.fileName || 'resit.jpg'}" class="btn btn-outline btn-sm" style="padding:4px 10px;" title="Muat Turun">
                Simpan
              </a>
              <button class="btn btn-outline btn-sm" style="color:#ef4444; padding:4px 10px;" onclick="window.dashboardApp.deleteReceiptForExpense('${r.id}')" title="Padam">
                Padam
              </button>
            </div>
          </div>
        </div>
      `;
    });

    galleryHtml += `</div>`;
    container.innerHTML = galleryHtml;
  }

  function promptUploadGeneralReceipt() {
    const select = document.getElementById('receipt-target-select');
    if (select) {
      select.innerHTML = '<option value="__general__">📄 Dokumen Umum / Surat / Borang Nikah</option>';
      appData.expenses.forEach(e => {
        const opt = document.createElement('option');
        opt.value = e.id;
        opt.textContent = `[${e.phaseTitle || e.phase}] ${e.description} (${formatRM(e.actual || e.budget)})`;
        select.appendChild(opt);
      });
    }

    const form = document.getElementById('upload-receipt-form');
    if (form) form.reset();

    const amtInput = document.getElementById('receipt-amount-input');
    if (select && amtInput) {
      select.onchange = () => {
        const item = appData.expenses.find(e => e.id === select.value);
        if (item) {
          amtInput.value = item.actual || item.budget || '';
        } else {
          amtInput.value = '';
        }
      };
    }

    openModal('upload-receipt-modal');
  }

  async function handleUploadReceiptFormSubmit(e) {
    e.preventDefault();

    const select = document.getElementById('receipt-target-select');
    const fileInput = document.getElementById('upload-receipt-file-input');
    const amtInput = document.getElementById('receipt-amount-input');
    const notesInput = document.getElementById('receipt-notes-input');

    if (!fileInput || !fileInput.files || !fileInput.files[0]) {
      alert('Sila pilih fail resit atau dokumen terlebih dahulu.');
      return;
    }

    const file = fileInput.files[0];
    const targetId = select.value;
    const isGeneral = targetId === '__general__';
    const item = !isGeneral ? appData.expenses.find(exp => exp.id === targetId) : null;

    const reader = new FileReader();
    reader.onload = async function(evt) {
      const dataUrl = evt.target.result;
      const receiptId = isGeneral ? 'doc_' + Date.now() + Math.random().toString(36).slice(2, 6) : targetId;

      const receiptRecord = {
        id: receiptId,
        expenseId: isGeneral ? null : targetId,
        expenseDesc: item ? item.description : (notesInput.value.trim() || file.name),
        phase: item ? (item.phaseTitle || item.phase) : 'Dokumen Umum',
        amount: parseFloat(amtInput.value) || (item ? (item.actual || item.budget) : 0),
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
        fileData: dataUrl,
        notes: notesInput.value.trim(),
        uploadDate: new Date().toLocaleString('ms-MY')
      };

      await dbSaveReceipt(receiptRecord);

      if (item) {
        item.hasReceipt = true;
        saveData();
      }

      await syncReceiptFlags();
      closeModal('upload-receipt-modal');
      showToast('Resit / Dokumen berjaya dimuat naik & disimpan! 📁', 'success');

      if (currentTab === 'receipts') {
        renderReceiptsGallery();
      } else {
        renderExpensesView();
      }
    };
    reader.readAsDataURL(file);
  }

  // --- Quick Kad & RSVP Toggles for Guests ---
  function quickToggleKad(guestId) {
    const g = appData.guests.find(item => item.id === guestId);
    if (!g) return;

    pushHistoryState(`Tukar status kad '${g.nama}'`);

    if (g.kad && g.kad.toLowerCase().includes('sudah')) {
      g.kad = 'Belum Hantar';
      showToast(`Kad untuk ${g.nama} ditukar ke Belum Hantar.`, 'info', true);
    } else {
      g.kad = 'Sudah Hantar';
      showToast(`Kad untuk ${g.nama} ditukar ke Sudah Hantar! ✉️`, 'success', true);
    }

    saveData();
    renderGuestTable();
  }

  function updateGuestAttendance(guestId, newStatus) {
    const g = appData.guests.find(item => item.id === guestId);
    if (!g) return;

    pushHistoryState(`Tukar kehadiran '${g.nama}' ke ${newStatus}`);

    g.attendance = newStatus;
    saveData();
    renderGuestTable();
    showToast(`Status kehadiran ${g.nama} dikemaskini: ${newStatus}`, 'success', true);
  }

  // --- Segmen jemputan: siapa yang menjemput, ikut keutamaan. g.seg disimpan bila dipilih sendiri; selain itu diteka daripada nama kumpulan ---
  const SEGMEN = {
    Lelaki: [
      { id: 'zuhair', icon: '🤵', nama: 'Zuhair', ket: 'Kawan dan rakan kerja' },
      { id: 'ayahibu', icon: '🏠', nama: 'Ayah & Ibu', ket: 'Keluarga dan jemputan ayah ibu', teka: /\b(ayah|ibu|keluarga zuhair)\b/i },
      { id: 'surau', icon: '🕌', nama: 'Surau/La-Cottage', ket: 'Jiran dan ahli surau', teka: /surau|cottage/i },
      { id: 'aisyah', icon: '💐', nama: 'Keluarga Aisyah', ket: 'Rombongan pengantin perempuan', teka: /pengantin perempuan|keluarga aisyah/i }
    ],
    Perempuan: [
      { id: 'aisyah', icon: '👰', nama: 'Aisyah', ket: 'Kawan, sekolah dan rakan kerja' },
      { id: 'family', icon: '🏡', nama: 'Family', ket: 'Keluarga dan saudara-mara', teka: /famil|keluarga|saudara|sepupu|\b(ibu|ayah|mak|abah|umi|ummi|jiran|surau)\b/i }
    ]
  };
  // Perubahan pengguna disimpan dalam appData.segmen: { 'Lelaki_zuhair': { side, id, nama, icon, urut, buang } }
  function segList(side) {
    const asal = SEGMEN[side] || SEGMEN.Lelaki, ubah = Object.values(appData.segmen || {}).filter(x => x && x.side === side && x.id);
    const kena = (x, i) => { const u = ubah.find(o => o.id === x.id); return u ? { ...x, nama: u.nama, icon: u.icon, urut: u.urut, buang: u.buang } : { ...x, urut: i }; };
    return asal.map(kena).concat(ubah.filter(u => !asal.some(x => x.id === u.id)).map(u => ({ ...u, ket: '' })))
      .filter(x => !x.buang).sort((a, b) => a.urut - b.urut || (a.id < b.id ? -1 : 1));
  }
  const segUtama = side => (SEGMEN[side] || SEGMEN.Lelaki)[0].id; // segmen asas, tidak boleh dibuang
  const segTeka = (side, group) => segList(side).find(x => x.teka && x.teka.test(group || ''))?.id || segUtama(side);
  const segOf = g => segList(g.side).some(x => x.id === g.seg) ? g.seg : segTeka(g.side, g.group);

  // --- Susunan kumpulan: kategori (kawan kerja / belajar) dan induk (UiTM, UUM...) ---
  // Susunan asal di sini; perubahan pengguna dalam appData.susunan: { kunci: { side, nama, kat, induk } }
  const KAT_ASAL = [
    { id: 'kerja', icon: '💼', nama: 'Kawan kerja' },
    { id: 'belajar', icon: '🎓', nama: 'Kawan belajar' },
    { id: 'keluarga', icon: '👨‍👩‍👧', nama: 'Keluarga' },
    { id: 'lain', icon: '🤝', nama: 'Kawan lain' }
  ];
  // Perubahan kategori: appData.katKawan = { id: { id, nama, icon, urut, buang } }
  const kats = () => {
    const u = appData.katKawan || {};
    return KAT_ASAL.map((k, i) => ({ ...k, urut: i, ...(u[k.id] || {}) })).concat(Object.values(u).filter(k => k && k.id && !KAT_ASAL.some(a => a.id === k.id)))
      .filter(k => !k.buang).sort((a, b) => a.urut - b.urut);
  };
  const SUSUN_ASAL = { Lelaki: {}, Perempuan: {} };
  [['Lelaki', 'kerja', 'UiTM', 'JAnA,TRU,UiTM Badminton,Konvo UiTM,UiTM Press,JPI,HEP,PTj,Pendaftar'],
    ['Lelaki', 'belajar', 'JKPS', 'JKPS TaG,JKPS TM,JKPS Grantt'],
    ['Lelaki', 'kerja', '', 'AIA,HLA,4 Fingers,SQS Group'],
    ['Lelaki', 'belajar', 'SAMBEST', 'SAMBEST,Cikgu Sambest'],
    ['Lelaki', 'belajar', 'SAMSMEL', 'SAMSMEL,Cikgu SAMSMEL'],
    ['Lelaki', 'belajar', 'STAM', 'STAM,Ex-STAM'],
    ['Lelaki', 'belajar', 'UUM', 'UUM,Lecturer UUM'],
    ['Lelaki', 'belajar', '', 'Master UKM'],
    ['Lelaki', 'lain', 'Putra Perdana', 'Putra Perdana,Gegey Gegok PP'],
    ['Perempuan', 'kerja', '', 'SKSL,SRITI,DSG'],
    ['Perempuan', 'belajar', '', 'SAMBEST,IPG,UNISZA,SKKB,SAMTTAR,PDPP,SRAKB']
  ].forEach(([side, kat, induk, list]) => list.split(',').forEach(n => { SUSUN_ASAL[side][n.toLowerCase()] = { kat, induk }; }));
  const susunKey = (side, nama) => side + '_' + [...nama.trim().toLowerCase()].map(c => /[a-z0-9]/.test(c) ? c : '-' + c.codePointAt(0).toString(36) + '-').join('');
  function susunOf(side, nama, seg) {
    const u = (appData.susunan || {})[susunKey(side, nama)], utama = seg === segUtama(side);
    const a = u || (utama && SUSUN_ASAL[side]?.[nama.trim().toLowerCase()]) || { kat: utama ? 'lain' : '', induk: '' };
    const kat = a.kat || '';
    return { kat: kat && !kats().some(k => k.id === kat) ? 'lain' : kat, induk: a.induk || '' };
  }
  // Kumpulan yang sudah dibuat tetapi belum ada tetamu
  const kumpulanKosong = side => Object.values(appData.susunan || {}).filter(x => x && x.side === side && x.kosong
    && !appData.guests.some(g => g.side === side && guestGroupName(g).toLowerCase() === x.nama.toLowerCase()))
    .map(x => ({ ...x, seg: segList(side).some(q => q.id === x.seg) ? x.seg : segUtama(side) }));
  function simpanSusun(side, nama, kat, induk, lagi = {}) {
    appData.susunan = { ...(appData.susunan || {}), [susunKey(side, nama)]: { side, nama, kat, induk, ...lagi } };
  }
  const katOf = g => susunOf(g.side, guestGroupName(g), segOf(g)).kat;
  const indukOf = g => susunOf(g.side, guestGroupName(g), segOf(g)).induk;
  const senaraiInduk = side => [...new Set(guestGroups(appData.guests.filter(g => g.side === side)).map(gr => susunOf(side, gr.name, gr.seg).induk).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ms'));
  const openInduk = new Set();
  const giliranKey = (...bahagian) => 'tetamu' + susunKey('', bahagian.join('|'));
  const giliran = (...bahagian) => (appData.groupOrder || {})[giliranKey(...bahagian)] || [];
  const dudukan = (senarai, kunci) => { const i = senarai.indexOf(kunci); return i < 0 ? 9999 : i; };
  // Nama kumpulan atau tempat bertukar: bawa susunannya sekali
  function tukarGiliran(side, dari, ke) {
    const o = { ...(appData.groupOrder || {}) };
    let ubah = false;
    Object.keys(o).filter(k => k.startsWith('tetamu') && Array.isArray(o[k]) && o[k].includes(dari)).forEach(k => {
      if (!k.startsWith('tetamu' + susunKey('', side))) return;
      o[k] = o[k].filter(x => x !== ke).map(x => x === dari ? ke : x);
      ubah = true;
    });
    if (dari[0] === 'i') segList(side).forEach(q => { const a = giliranKey(side, q.id, 'i', dari.slice(2)); if (o[a]) { o[giliranKey(side, q.id, 'i', ke.slice(2))] = o[a]; delete o[a]; ubah = true; } });
    if (ubah) appData.groupOrder = o;
  }

  function renderKategori(list) {
    const box = document.getElementById('guest-kat'), ada = kats().map(k => ({ ...k, l: list.filter(g => katOf(g) === k.id) })).filter(k => k.l.length);
    if (!ada.some(k => k.id === guestFilters.kat)) guestFilters.kat = 'all';
    box.hidden = ada.length < 2;
    const b = (id, t, l) => `<button type="button" data-kat="${id}" aria-pressed="${guestFilters.kat === id}">${t}${l ? ` <span>${l.reduce((n, g) => n + (Number(g.pax) || 0), 0)} pax</span>` : ''}</button>`;
    box.innerHTML = b('all', 'Semua') + ada.map(k => b(k.id, `${k.icon} ${escapeHtml(k.nama)}`, k.l)).join('');
  }

  // --- Tambah / tukar nama / buang dalam satu senarai pendek (kategori, tempat, label) ---
  let senarai = null;
  function bukaSenarai(cfg) {
    senarai = { ...cfg, rows: cfg.rows.map(x => ({ ...x, asal: x.nama })) };
    el('senarai-title').textContent = cfg.tajuk;
    el('senarai-ket').textContent = cfg.ket || '';
    if (cfg.tambah || !senarai.rows.length) senarai.rows.push({ id: '', nama: '', n: 0, baru: true });
    lukisSenarai();
    openModal('senarai-modal');
    if (cfg.tambah || senarai.rows.length === 1) el('senarai-rows').querySelector('li:last-child input').focus();
  }
  function lukisSenarai() {
    el('senarai-rows').innerHTML = senarai.rows.map((x, i) => `<li data-i="${i}"${x.buang ? ' class="buang"' : ''}><input type="text" class="form-control" maxlength="40" value="${escapeHtml(x.nama)}" placeholder="${escapeHtml(senarai.contoh)}" aria-label="Nama"${x.buang ? ' disabled' : ' required'}>
      ${x.tetap ? '<i></i>' : `<button type="button" data-buang aria-label="${x.buang ? 'Batal buang' : 'Buang'} ${escapeHtml(x.nama || 'baris ini')}">${x.buang ? '↩️' : '🗑️'}</button>`}
      <small>${x.buang ? 'Akan dibuang. ' + (x.n ? senarai.bilaBuang : '') : x.baru ? 'Baharu' : `${x.n} ${senarai.unit}`}</small></li>`).join('');
  }
  function simpanSenarai(e) {
    e.preventDefault();
    const keep = senarai.rows.filter(x => !x.buang), nama = keep.map(x => x.nama.trim().toLowerCase());
    if (nama.some((n, i) => !n || nama.indexOf(n) !== i)) return showToast('Setiap satu perlu nama yang berbeza.', 'warning');
    senarai.rows.forEach(x => { x.nama = x.nama.trim(); });
    closeModal('senarai-modal');
    senarai.siap(senarai.rows);
  }

  // --- Semak susunan semua kumpulan / ubah satu kumpulan ---
  let susunDraf = null;
  function bukaSusun(side, satu, tambahSeg, tambahKat) {
    const semua = guestGroups(appData.guests.filter(g => g.side === side));
    const rows = semua.filter(gr => !satu || (gr.key === satu.key && gr.seg === satu.seg)).map(gr => ({ key: gr.key, seg: gr.seg, segBaru: gr.seg, name: gr.name, nama: gr.name, n: gr.list.length, pax: gr.pax, ...susunOf(side, gr.name, gr.seg) }));
    if (!satu) kumpulanKosong(side).forEach(x => rows.push({ key: x.nama.toLowerCase(), seg: x.seg, segBaru: x.seg, name: x.nama, nama: x.nama, n: 0, pax: 0, ...susunOf(side, x.nama, x.seg) }));
    susunDraf = { side, satu: !!satu, baru: [], kats: kats(), katUbah: false, rows };
    const pos = id => { const i = susunDraf.kats.findIndex(k => k.id === id); return i < 0 ? 9 : i; }, segPos = id => segList(side).findIndex(x => x.id === id);
    rows.sort((a, b) => segPos(a.seg) - segPos(b.seg) || pos(a.kat) - pos(b.kat) || !a.induk - !b.induk || a.induk.localeCompare(b.induk, 'ms') || b.pax - a.pax);
    el('susun-title').textContent = satu ? 'Ubah kumpulan' : 'Tambah atau ubah kumpulan';
    el('susun-side').textContent = SIDE_NAMA[side];
    el('susun-alat').hidden = !!satu;
    lukisSusun();
    openModal('susun-modal');
    if (tambahSeg) tambahKumpulan(tambahSeg, tambahKat); else el('susun-modal').querySelector('.modal-content').scrollTop = 0;
  }
  function tambahKumpulan(seg, kat) {
    const side = susunDraf.side, segId = seg || (guestFilters.seg !== 'all' ? guestFilters.seg : segUtama(side));
    susunDraf.rows.unshift({ key: '', seg: segId, segBaru: segId, name: '', nama: '', n: 0, pax: 0, kat: kat || (segId === segUtama(side) ? 'lain' : ''), induk: '', baru: true });
    lukisSusun();
    const input = document.querySelector('#susun-rows [data-i="0"] [data-f=nama]');
    input.scrollIntoView({ block: 'center' });
    input.focus();
  }
  function indukDraf() {
    const { side, rows, baru, satu } = susunDraf;
    return [...new Set([...(satu ? senaraiInduk(side) : []), ...baru, ...rows.map(x => x.induk).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'ms'));
  }
  function lukisSusun() {
    const { side, rows, satu } = susunDraf, induk = indukDraf();
    const opt = (v, t, now) => `<option value="${escapeHtml(v)}"${v === now ? ' selected' : ''}>${escapeHtml(t)}</option>`;
    const siapa = x => `<select class="form-control" data-f="segBaru" aria-label="Jemputan siapa">${segList(side).map(q => opt(q.id, `${q.icon} ${q.nama}`, x.segBaru)).join('')}</select>`;
    const kat = x => `<select class="form-control" data-f="kat" aria-label="Kategori ${escapeHtml(x.name)}">${susunDraf.kats.map(k => opt(k.id, `${k.icon} ${k.nama}`, x.kat)).join('')}${opt('', 'Tiada kategori', x.kat)}${opt('__kat', '➕ Kategori baharu', '')}</select>`;
    const ind = x => `<select class="form-control" data-f="induk" aria-label="Di bawah ${escapeHtml(x.name)}">${opt('', satu ? 'Tiada, berdiri sendiri' : 'Berdiri sendiri', x.induk)}${induk.map(n => opt(n, (satu ? '' : 'Bawah ') + n, x.induk)).join('')}${opt('__baru', '➕ Tempat baharu', '')}</select>`;
    if (satu) {
      el('susun-rows').innerHTML = rows.map((x, i) => `<div data-i="${i}">
        <div class="form-group"><label class="form-label" for="sus-nama">Nama kumpulan</label><input type="text" class="form-control" id="sus-nama" data-f="nama" maxlength="50" value="${escapeHtml(x.nama)}" required><small>Bertukar untuk semua ${x.n} jemputan.</small></div>
        <div class="form-group"><span class="form-label">Jemputan siapa</span>${siapa(x)}</div>
        <div class="form-group"><span class="form-label">Kategori</span>${kat(x)}</div>
        <div class="form-group"><span class="form-label">Letak di bawah</span>${ind(x)}<small>Contoh: JAnA di bawah UiTM.</small></div></div>`).join('');
      return;
    }
    let seg = null;
    el('susun-rows').innerHTML = '<ul class="sus">' + rows.map((x, i) => {
      const q = segList(side).find(k => k.id === x.seg), tajuk = !x.baru && x.seg !== seg ? `<li class="sus-seg">${q.icon} ${escapeHtml(q.nama)}</li>` : '';
      if (!x.baru) seg = x.seg;
      return `${tajuk}<li data-i="${i}" class="${x.baru ? 'baru' : ''}${x.buang ? ' buang' : ''}"><div class="sus-nama"><input type="text" class="form-control" data-f="nama" maxlength="50" value="${escapeHtml(x.nama)}" placeholder="Nama kumpulan baharu" aria-label="Nama kumpulan"${x.buang ? ' disabled' : ' required'}>${x.n ? '' : `<button type="button" data-susbuang aria-label="${x.buang ? 'Batal buang' : 'Buang'} ${escapeHtml(x.nama || 'kumpulan baharu')}">${x.buang ? '↩️' : '🗑️'}</button>`}</div>
        ${kat(x)}${ind(x)}${x.baru ? siapa(x) : ''}<small>${x.buang ? 'Akan dibuang.' : x.n ? `${x.n} jemputan, ${x.pax} pax` : x.baru ? 'Kumpulan baharu' : 'Belum ada tetamu'}</small></li>`;
    }).join('') + '</ul>';
  }
  function urusTempat() {
    const d = susunDraf;
    bukaSenarai({ tajuk: 'Tempat', ket: 'Tempat menghimpunkan beberapa kumpulan. Contoh: JAnA dan TRU di bawah UiTM.', contoh: 'Contoh: UiTM', unit: 'kumpulan', bilaBuang: 'Kumpulan di bawahnya berdiri sendiri.',
      rows: indukDraf().map(n => ({ id: n, nama: n, n: d.rows.filter(x => x.induk === n).length })),
      siap: rows => {
        const tukar = new Map(rows.filter(x => x.id).map(x => [x.id, x.buang ? '' : x.nama]));
        d.rows.forEach(x => { if (tukar.has(x.induk)) x.induk = tukar.get(x.induk); });
        d.indukTukar = [...(d.indukTukar || []), ...[...tukar].filter(([a, b]) => b && a !== b)];
        d.baru = rows.filter(x => !x.buang).map(x => x.nama);
        lukisSusun();
      } });
  }
  function urusKategori() {
    const d = susunDraf;
    bukaSenarai({ tajuk: 'Kategori', ket: 'Kategori dipakai untuk kedua-dua majlis.', contoh: 'Contoh: Jiran', unit: 'kumpulan di majlis ini', bilaBuang: 'Kumpulannya pindah ke kategori umum.',
      rows: d.kats.map(k => ({ id: k.id, nama: k.nama, icon: k.icon, tetap: k.id === 'lain', n: d.rows.filter(x => x.kat === k.id).length })),
      siap: rows => {
        const lama = d.kats;
        d.kats = rows.filter(x => !x.buang).map(x => ({ id: x.id || 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), nama: x.nama, icon: x.icon || '📌' }));
        d.katBuang = [...(d.katBuang || []), ...lama.filter(k => !d.kats.some(q => q.id === k.id))];
        d.katUbah = true;
        d.rows.forEach(x => { if (x.kat && !d.kats.some(k => k.id === x.kat)) x.kat = 'lain'; });
        lukisSusun();
      } });
  }
  function simpanSusunan(e) {
    e.preventDefault();
    const { side, satu } = susunDraf, rows = susunDraf.rows.filter(x => !(x.baru && x.buang)), asal = JSON.stringify(appData);
    rows.forEach(x => { x.nama = x.nama.trim(); });
    const hidup = rows.filter(x => !x.buang), low = x => x.nama.toLowerCase();
    if (hidup.some(x => !x.nama)) return showToast('Setiap kumpulan perlu nama.', 'warning');
    if (!satu) {
      const kembar = hidup.find(x => (x.baru || low(x) !== x.key) && hidup.some(y => y !== x && low(y) === low(x)));
      if (kembar) return showToast(`Nama ${kembar.nama} sudah ada. Guna nama lain.`, 'warning');
    }
    const x0 = rows[0], twin = satu && low(x0) !== x0.key && appData.guests.find(g => g.side === side && guestGroupName(g).toLowerCase() === low(x0));
    if (twin && !confirm(`Kumpulan "${guestGroupName(twin)}" sudah ada. Gabungkan "${x0.name}" ke dalamnya?`)) return;
    pushHistoryState(satu ? `Ubah kumpulan '${x0.name}'` : 'Ubah kumpulan tetamu');
    if (susunDraf.katUbah) {
      const map = {};
      susunDraf.kats.forEach((k, i) => { map[k.id] = { id: k.id, nama: k.nama, icon: k.icon, urut: i }; });
      (susunDraf.katBuang || []).forEach(k => { map[k.id] = { id: k.id, nama: k.nama, icon: k.icon, urut: 99, buang: true }; });
      appData.katKawan = { ...(appData.katKawan || {}), ...map };
    }
    (susunDraf.indukTukar || []).forEach(([a, b]) => tukarGiliran(side, 'i|' + a, 'i|' + b));
    // Ambil ahli dahulu, kemudian baru tukar nama, supaya dua nama yang bertukar tidak bercampur
    const ahli = new Map(rows.map(x => [x, x.n ? appData.guests.filter(g => g.side === side && guestGroupName(g).toLowerCase() === x.key && segOf(g) === x.seg) : []]));
    const lama = new Map(rows.map(x => [x, x.baru ? null : susunOf(side, x.name, x.seg)]));
    const bukaNama = rows.filter(x => x.key && openGuestGroups.has(side + x.key));
    rows.forEach(x => {
      const tukarNama = x.nama !== x.name, segKe = twin ? segOf(twin) : x.segBaru, nama = twin ? guestGroupName(twin) : x.nama;
      if (!x.baru && low(x) !== x.key && !x.n) buangSusun(side, x.name);
      if (x.buang) return buangSusun(side, x.name);
      if (tukarNama && x.name) tukarGiliran(side, 'g|' + x.key, 'g|' + nama.toLowerCase());
      if (tukarNama || segKe !== x.seg) ahli.get(x).forEach(g => { g.group = nama; g.seg = segKe; });
      const l = lama.get(x);
      if (!twin && (!x.n || tukarNama || segKe !== x.seg || l.kat !== x.kat || l.induk !== x.induk)) simpanSusun(side, nama, x.kat, x.induk, x.n ? {} : { kosong: true, seg: segKe });
    });
    bukaNama.forEach(x => openGuestGroups.delete(side + x.key));
    bukaNama.forEach(x => openGuestGroups.add(side + (twin ? guestGroupName(twin) : x.nama).toLowerCase()));
    if (satu) {
      const segKe = twin ? segOf(twin) : x0.segBaru, sus = susunOf(side, twin ? guestGroupName(twin) : x0.nama, segKe);
      if (guestFilters.seg !== 'all') guestFilters.seg = segKe;
      if (guestFilters.kat !== 'all') guestFilters.kat = sus.kat || 'all';
      if (sus.induk) openInduk.add([side, segKe, sus.kat, sus.induk].join('|'));
    }
    closeModal('susun-modal');
    if (el('guest-modal').classList.contains('active')) {
      const kini = el('modal-gst-group').value.toLowerCase(), baru = rows.find(x => x.baru && !x.buang), pilih = baru || rows.find(x => x.key && x.key === kini && !x.buang), cab = borangCabang();
      if (pilih) { fillSegmen(pilih.segBaru); fillGroup(pilih.nama); if (!baru) fillCabang(cab); } else fillGroup('', borangKat);
    }
    if (JSON.stringify(appData) !== asal) { saveData(); showToast('Kumpulan disimpan.', 'success', true); }
    renderGuestTable();
  }
  function buangSusun(side, nama) {
    const map = { ...(appData.susunan || {}) };
    delete map[susunKey(side, nama)];
    appData.susunan = map;
  }

  function renderSegmen(inTab) {
    const box = document.getElementById('guest-seg'), jum = inTab.reduce((n, g) => n + (Number(g.pax) || 0), 0) || 1;
    const rows = segList(guestFilters.side).map((x, i) => {
      const list = inTab.filter(g => segOf(g) === x.id);
      return { ...x, i, n: list.length, pax: list.reduce((n, g) => n + (Number(g.pax) || 0), 0), kad: list.filter(guestSent).length };
    });
    if (!rows.some(x => x.id === guestFilters.seg)) guestFilters.seg = 'all';
    box.innerHTML = `<div class="sg-bar" aria-hidden="true">${rows.filter(x => x.pax).map(x => `<i class="s${x.i % 6}${guestFilters.seg !== 'all' && guestFilters.seg !== x.id ? ' pudar' : ''}" style="flex-grow:${x.pax}"></i>`).join('')}</div>
      <div class="sg-kad" data-n="${rows.length}">${rows.map(x => `<button type="button" class="s${x.i % 6}" data-seg="${x.id}" aria-pressed="${guestFilters.seg === x.id}">
        <span class="sg-nama"><em aria-hidden="true">${x.icon}</em><b>${escapeHtml(x.nama)}</b></span>
        <span class="sg-pax"><strong>${x.pax}</strong> pax <i>${Math.round(x.pax / jum * 100)}%</i></span>
        <span class="sg-info">${x.n ? `${x.n} jemputan, ${x.kad}/${x.n} kad dihantar` : 'Belum ada, tekan untuk tambah'}</span></button>`).join('')}</div>
      <button type="button" class="link sg-urus" data-urus="${guestFilters.side}">✏️ Tambah atau ubah segmen</button>`;
  }

  // --- Urus segmen: tambah, tukar nama, susun, buang. Hanya disimpan bila tekan Simpan ---
  const SEG_IKON = ['🤵', '👰', '🏠', '🏡', '🕌', '💐', '👨‍👩‍👧', '👵', '🧕', '🤝', '💼', '🎓', '🏘️', '⚽', '⭐'];
  const SIDE_NAMA = { Lelaki: '🏛️ Bertandang (belah lelaki)', Perempuan: '💍 Nikah + Sanding (belah perempuan)' };
  let draf = null;

  function bukaUrusSegmen(side, tambah) {
    draf = { side, rows: segList(side).map(x => ({ id: x.id, nama: x.nama, icon: x.icon })), baru: '' };
    document.getElementById('segmen-side').textContent = SIDE_NAMA[side];
    if (tambah) tambahDraf(); else lukisDraf();
    openModal('segmen-modal');
    if (tambah) document.querySelector('#segmen-rows li:last-child input').focus();
  }
  function tambahDraf() {
    const id = 'sg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    draf.rows.push({ id, nama: '', icon: '⭐', baru: true });
    draf.baru = id;
    lukisDraf();
  }
  function lukisDraf() {
    const kira = id => appData.guests.filter(g => g.side === draf.side && segOf(g) === id).length;
    const utama = segUtama(draf.side), ke = draf.rows.find(x => x.id === utama).nama;
    document.getElementById('segmen-rows').innerHTML = draf.rows.map((x, i) => {
      const n = kira(x.id), nm = escapeHtml(x.nama || 'segmen baharu');
      return `<li data-id="${x.id}"${x.buang ? ' class="buang"' : ''}>
        <select data-f="icon" aria-label="Ikon ${nm}"${x.buang ? ' disabled' : ''}>${[...new Set([x.icon, ...SEG_IKON])].map(k => `<option${k === x.icon ? ' selected' : ''}>${k}</option>`).join('')}</select>
        <input type="text" class="form-control" data-f="nama" maxlength="30" value="${escapeHtml(x.nama)}" placeholder="Contoh: Pak Long" aria-label="Nama segmen"${x.buang ? ' disabled' : ' required'}>
        <span class="sr-btn"><button type="button" data-a="up" aria-label="Naikkan ${nm}"${i ? '' : ' disabled'}>↑</button><button type="button" data-a="down" aria-label="Turunkan ${nm}"${i < draf.rows.length - 1 ? '' : ' disabled'}>↓</button>${x.id === utama ? '<i></i>' : `<button type="button" data-a="buang" aria-label="${x.buang ? 'Batal buang' : 'Buang'} ${nm}">${x.buang ? '↩️' : '🗑️'}</button>`}</span>
        <small>${x.buang ? (n ? `Akan dibuang. ${n} jemputan pindah ke ${escapeHtml(ke)}.` : 'Akan dibuang.') : `${n} jemputan`}</small></li>`;
    }).join('');
  }
  function simpanSegmen(e) {
    e.preventDefault();
    const { side, rows } = draf, keep = rows.filter(x => !x.buang);
    const nama = keep.map(x => x.nama.trim().toLowerCase());
    if (nama.some((n, i) => !n || nama.indexOf(n) !== i)) return showToast('Setiap segmen perlu nama yang berbeza.', 'warning');
    pushHistoryState('Ubah segmen jemputan');
    // Kunci segmen semasa setiap tetamu supaya tiada yang bertukar tempat
    const buang = new Set(rows.filter(x => x.buang).map(x => x.id));
    appData.guests.forEach(g => { if (g.side === side && buang.has(segOf(g))) g.seg = segUtama(side); });
    const map = { ...(appData.segmen || {}) };
    rows.forEach((x, i) => {
      const k = side + '_' + x.id;
      if (x.buang && x.baru) return;
      map[k] = { side, id: x.id, nama: x.buang ? (map[k]?.nama || x.id) : x.nama.trim(), icon: x.icon, urut: i };
      if (x.buang) map[k].buang = true;
    });
    appData.segmen = map;
    saveData();
    closeModal('segmen-modal');
    if (document.getElementById('guest-modal').classList.contains('active')) {
      const was = el('modal-gst-seg').value, grp = el('modal-gst-group').value;
      fillSegmen(keep.some(x => x.id === draf.baru) ? draf.baru : was);
      fillGroup(el('modal-gst-seg').value === was ? grp : '', borangKat);
    }
    renderGuestTable();
    showToast('Segmen jemputan disimpan.', 'success', true);
  }

  function pilihSegmen(id) {
    const list = appData.guests.filter(g => g.side === guestFilters.side && segOf(g) === id);
    guestFilters.seg = guestFilters.seg === id ? 'all' : id;
    // Segmen dengan satu kumpulan sahaja terus dibuka
    const groups = guestGroups(list);
    if (guestFilters.seg === id && groups.length === 1) openGuestGroups.add(guestFilters.side + groups[0].key);
    renderGuestTable();
    document.querySelector(`#guest-seg [data-seg="${id}"]`)?.focus({ preventScroll: true });
    if (guestFilters.seg !== id) return;
    if (!list.length) return openAddGuestModal('', id);
    // Di telefon senarai berada di bawah skrin: bawa terus ke situ
    const head = document.querySelector('#guest-panel .sg-bahagian');
    if (head && head.getBoundingClientRect().top > innerHeight * .75) {
      const y = scrollY + head.getBoundingClientRect().top - (document.querySelector('.topbar, header')?.offsetHeight || 90) - 60;
      scrollTo({ top: y, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }

  // --- Guests Table Rendering ---
  function renderGuestTable() {
    const semua = appData.guests.filter(g => g.side === guestFilters.side);
    renderSegmen(semua);
    const segTab = guestFilters.seg === 'all' ? semua : semua.filter(g => segOf(g) === guestFilters.seg);
    renderKategori(segTab);
    const inTab = guestFilters.kat === 'all' ? segTab : segTab.filter(g => katOf(g) === guestFilters.kat);
    const pax = list => list.reduce((n, g) => n + (Number(g.pax) || 0), 0);
    const by = a => pax(inTab.filter(g => a.includes(g.attendance || 'Belum Pasti')));
    const stats = { totalGuests: inTab.length, totalPax: pax(inTab), confirmedPax: by(['Akan Hadir', 'Hadir']), declinedPax: by(['Tidak Hadir']), pendingPax: by(['Belum Pasti']) };
    document.querySelectorAll('#guest-tabs button').forEach(b => {
      const list = appData.guests.filter(g => g.side === b.dataset.side);
      const on = b.dataset.side === guestFilters.side;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
      b.querySelector('small').textContent = `${list.length} jemputan, ${pax(list)} pax`;
    });

    const elGstTotal = document.getElementById('gst-kpi-total');
    const elGstPax = document.getElementById('gst-kpi-pax');
    const elGstConfirmed = document.getElementById('gst-kpi-confirmed');
    const elGstDeclined = document.getElementById('gst-kpi-declined');
    const elGstPending = document.getElementById('gst-kpi-pending');

    if (elGstTotal) elGstTotal.textContent = stats.totalGuests;
    if (elGstPax) elGstPax.textContent = stats.totalPax;
    if (elGstConfirmed) elGstConfirmed.textContent = stats.confirmedPax;
    if (elGstDeclined) elGstDeclined.textContent = stats.declinedPax;
    if (elGstPending) elGstPending.textContent = stats.pendingPax;

    // Filter guests
    let filtered = inTab.filter(g => {
      if (guestFilters.kad !== 'all') {
        if (guestFilters.kad === 'Sudah Hantar' && !g.kad.includes('Sudah')) return false;
        if (guestFilters.kad === 'Belum Hantar' && !g.kad.includes('Belum')) return false;
      }

      if (guestFilters.attendance !== 'all' && g.attendance !== guestFilters.attendance) {
        return false;
      }

      if (guestFilters.search) {
        const q = guestFilters.search.toLowerCase();
        const matchName = (g.nama || '').toLowerCase().includes(q);
        const matchGroup = (g.group || '').toLowerCase().includes(q);
        const matchNotes = (g.notes || '').toLowerCase().includes(q);
        if (!matchName && !matchGroup && !matchNotes && !cabangOf(g).toLowerCase().includes(q) && !indukOf(g).toLowerCase().includes(q)) return false;
      }

      return true;
    });

    const panel = document.getElementById('guest-panel');
    if (!panel) return;
    const grouped = guestFilters.view === 'group';
    const searching = !!guestFilters.search;
    const narrowed = searching || guestFilters.kad !== 'all' || guestFilters.attendance !== 'all';
    const groups = guestGroups(filtered);

    document.getElementById('guest-filtered-count').textContent = (grouped ? `${groups.length} kumpulan, ` : '')
      + (narrowed ? `${filtered.length} daripada ${inTab.length} jemputan` : `${inTab.length} jemputan`) + `, ${pax(filtered)} pax`;
    const viewBtn = document.getElementById('guest-view-btn');
    viewBtn.textContent = grouped ? 'Lihat satu senarai' : 'Lihat ikut kumpulan';
    const openBtn = document.getElementById('guest-open-btn');
    const isOpen = gr => searching || openGuestGroups.has(guestFilters.side + gr.key);
    openBtn.hidden = !grouped || searching || !groups.length;
    openBtn.textContent = groups.some(gr => isOpen(gr) || openInduk.has([guestFilters.side, gr.seg, susunOf(guestFilters.side, gr.name, gr.seg).kat, susunOf(guestFilters.side, gr.name, gr.seg).induk].join('|'))) ? 'Tutup semua' : 'Buka semua';
    document.getElementById('guest-sort').hidden = !grouped;

    if (!filtered.length) {
      const segNow = segList(guestFilters.side).find(x => x.id === guestFilters.seg);
      panel.className = 'panel';
      panel.innerHTML = segNow && !inTab.length
        ? `<div class="empty sg-kosong"><p>Belum ada jemputan <b>${escapeHtml(segNow.nama)}</b>. Tambah nama baharu, atau buka satu kumpulan dan pindahkan ke sini.</p><button type="button" class="btn btn-primary" data-segadd="${segNow.id}">Tambah jemputan ${escapeHtml(segNow.nama)}</button></div>`
        : `<div class="empty sg-kosong"><p>Tiada tetamu dijumpai${segNow ? ` dalam segmen ${escapeHtml(segNow.nama)}` : ''}. Cuba tukar carian atau tapisan.</p>${segNow ? '<button type="button" class="link" data-segall>Cari dalam semua segmen</button>' : ''}</div>`;
      return;
    }

    const baris = list => {
      const c = cabangList(list);
      const badan = (l, label = '') => `<tbody data-sortable="gst-orang" data-label="${escapeHtml(label)}">${l.map((g, i) => guestRow(g, i, false)).join('')}</tbody>`;
      if (!c.length) return badan(list);
      return [...c, ''].map(n => [n, list.filter(g => cabangOf(g) === n)]).filter(x => x[1].length).map(([n, l]) =>
        `<tbody><tr class="cb-head"><td colspan="7"><b>${n ? '🔖 ' + escapeHtml(n) : 'Belum dilabel'}</b> <span>${l.length} jemputan, ${pax(l)} pax</span></td></tr></tbody>${badan(l, n)}`).join('');
    };
    const table = (list, showGroup) => `<table class="items guests ${showGroup ? '' : 'in-group'}">
      <thead><tr><th class="g-no">Bil</th><th class="t-name">Nama</th><th class="g-pax">Pax</th><th class="g-kad">Kad jemputan</th><th class="g-att">Kehadiran</th><th class="t-act"><span class="vh">Tindakan</span></th>${showGroup ? '' : '<th class="t-grip"><span class="vh">Susun</span></th>'}</tr></thead>
      ${showGroup ? `<tbody>${list.map((g, i) => guestRow(g, i, true)).join('')}</tbody>` : baris(list)}</table>`;

    if (!grouped) { panel.className = 'panel flat'; panel.innerHTML = table(segList(guestFilters.side).flatMap(x => filtered.filter(g => segOf(g) === x.id)), true); return; }

    const sorters = {
      pax: (a, b) => b.pax - a.pax || a.name.localeCompare(b.name, 'ms'),
      nama: (a, b) => a.name.localeCompare(b.name, 'ms', { numeric: true }),
      kad: (a, b) => (b.list.length - b.sent) - (a.list.length - a.sent) || b.pax - a.pax
    };
    const susunCmp = sorters[guestFilters.sort] || sorters.pax;
    groups.sort(susunCmp);
    // Kategori > induk > kumpulan
    const kosongList = narrowed ? [] : kumpulanKosong(guestFilters.side).filter(x => guestFilters.kat === 'all' || susunOf(x.side, x.nama, x.seg).kat === guestFilters.kat);
    const jumlah = l => { const n = l.reduce((a, gr) => ({ n: a.n + gr.list.length, pax: a.pax + gr.pax, sent: a.sent + gr.sent, yes: a.yes + gr.yes, no: a.no + gr.no }), { n: 0, pax: 0, sent: 0, yes: 0, no: 0 }); return n; };
    const ikutGiliran = (l, kunci, ...ctx) => {
      if (guestFilters.sort !== 'sendiri') return l;
      const g = giliran(...ctx);
      return g.length ? l.sort((a, b) => dudukan(g, kunci(a)) - dudukan(g, kunci(b))) : l;
    };
    // Senarai penuh (termasuk yang sedang ditapis) supaya yang tersembunyi tidak hilang tempat
    const senaraiAtribut = (nampak, ...ctx) => `data-sortable="gst-kumpulan" data-ctx="${giliranKey(...ctx)}" data-penuh="${escapeHtml(JSON.stringify([...(guestFilters.sort === 'sendiri' ? giliran(...ctx) : []), ...nampak].filter((x, i, a) => a.indexOf(x) === i).concat(guestFilters.sort === 'sendiri' ? [] : giliran(...ctx).filter(x => !nampak.includes(x)))))}"`;
    const pemegang = nama => `<button type="button" class="grip" data-grip aria-label="Seret untuk susun ${escapeHtml(nama)}, atau guna anak panah atas dan bawah" title="Seret untuk susun atau pindah">⠿</button>`;
    const pokok = (mine, segId, lukis) => {
      const side = guestFilters.side;
      mine.forEach(gr => Object.assign(gr, susunOf(side, gr.name, gr.seg)));
      const semuaK = [...kats(), { id: '', icon: '📁', nama: 'Tiada kategori' }].map(k => ({ ...k, l: mine.filter(gr => gr.kat === k.id) })), kk = semuaK.filter(k => k.l.length);
      const guna = segId === segUtama(side) || kk.length > 1;
      return semuaK.map(k => {
        const tempat = (nampak, jenis, nama, induk) => `${senaraiAtribut(nampak, side, segId, jenis, nama)} data-seg="${segId}" data-kat="${k.id}" data-tempat="${escapeHtml(induk)}"`;
        // Kategori kosong hanya muncul semasa menyeret, sebagai tempat melepaskan
        if (!k.l.length) return guna && k.id ? `<div class="kt-head kt-kosong"><b>${k.icon} ${escapeHtml(k.nama)}</b><span>Lepaskan di sini</span></div><div class="kt-list" ${tempat([], 'k', k.id, '')}></div>` : '';
        const t = jumlah(k.l), items = new Map();
        k.l.forEach(gr => { const id = gr.induk ? 'i|' + gr.induk : 'g|' + gr.key; if (!items.has(id)) items.set(id, { induk: gr.induk, l: [] }); items.get(id).l.push(gr); });
        const susun = [...items].map(([kunci, x]) => { const j = jumlah(x.l); return { ...x, kunci, j, name: x.induk || x.l[0].name, pax: j.pax, sent: j.sent, list: { length: j.n } }; }).sort(susunCmp);
        ikutGiliran(susun, x => x.kunci, side, segId, 'k', k.id);
        const kepala = kk.length > 1 || k.id ? `<div class="kt-head"><b>${k.icon} ${escapeHtml(k.nama)}</b><span>${t.n} jemputan, ${t.pax} pax</span></div>` : '';
        return kepala + `<div class="kt-list" ${tempat(susun.map(x => x.kunci), 'k', k.id, '')}>` + susun.map(x => {
          if (!x.induk) return lukis(x.l[0]);
          ikutGiliran(x.l, gr => 'g|' + gr.key, side, segId, 'i', x.induk);
          const id = [side, segId, k.id, x.induk].join('|'), open = searching || openInduk.has(id), nm = escapeHtml(x.induk);
          return `<div class="ind ${open ? 'buka' : ''}" data-kunci="${escapeHtml(x.kunci)}"><div class="g-bar"><button type="button" class="ind-head g-row" data-induk="${escapeHtml(id)}" aria-expanded="${open}"><span class="chev" aria-hidden="true"></span><span class="g-name">${nm}<small>${x.l.length > 1 ? x.l.map(gr => escapeHtml(gr.name)).join(', ') : escapeHtml(x.l[0].name)}</small></span>
            <span class="gq num">${x.j.n}<i class="on-phone"> jemputan</i></span><span class="gp num">${x.j.pax}<i class="on-phone"> pax</i></span>
            <span class="gk"><i class="track"><i style="width:${Math.round(x.j.sent / x.j.n * 100)}%"></i></i>${x.j.sent}/${x.j.n}<i class="on-phone"> kad</i></span>
            <span class="gh">${[x.j.yes && `✅ ${x.j.yes} hadir`, x.j.no && `❌ ${x.j.no} tidak`].filter(Boolean).join('  ') || '❓ Belum pasti'}</span></button>${pemegang(x.induk)}</div><div class="ind-body"${open ? '' : ' hidden'} ${tempat(x.l.map(gr => 'g|' + gr.key), 'i', x.induk, x.induk)}>${x.l.map(lukis).join('')}</div></div>`;
        }).join('') + '</div>';
      }).join('');
    };
    panel.className = 'sg-senarai';
    panel.innerHTML = (guestFilters.seg === 'all' ? '' : '<button type="button" class="link sg-semua" data-segall>Papar semua segmen</button>') + segList(guestFilters.side).map((seg, si) => {
      const mine = groups.filter(gr => gr.seg === seg.id);
      if (!mine.length) return '';
      const jp = mine.reduce((n, gr) => n + gr.pax, 0), jn = mine.reduce((n, gr) => n + gr.list.length, 0);
      return `<section class="sg-bahagian s${si % 6}" aria-label="${escapeHtml(seg.nama)}"><div class="sg-tajuk"><em aria-hidden="true">${seg.icon}</em><div><h2>${escapeHtml(seg.nama)}</h2><span>${escapeHtml(seg.ket || '')}</span></div><p><b>${jp}</b> pax<small>${jn} jemputan</small></p><button type="button" class="mini" data-segadd="${seg.id}" aria-label="Tambah tetamu ${escapeHtml(seg.nama)}">+ Tetamu</button></div>
        <div class="panel gst"><div class="g-row g-labels" aria-hidden="true"><span></span><span class="g-name">Kumpulan</span><span class="gq num">Jemputan</span><span class="gp num">Pax</span><span class="gk">Kad dihantar</span><span class="gh">Kehadiran</span></div>`
      + pokok(mine, seg.id, gr => {
        const open = isOpen(gr), n = gr.list.length, name = escapeHtml(gr.name), key = escapeHtml(gr.key);
        const rsvp = [gr.yes && `✅ ${gr.yes} hadir`, gr.no && `❌ ${gr.no} tidak`].filter(Boolean).join('  ') || '❓ Belum pasti';
        return `<section class="group-card ${open ? '' : 'collapsed'}" data-guest-group="${key}" data-guest-seg="${gr.seg}" data-kunci="g|${key}">
          <div class="g-bar"><button type="button" class="group-head g-row" data-gact="toggle" aria-expanded="${open}">
            <span class="chev" aria-hidden="true"></span><span class="g-name">${name}</span>
            <span class="gq num">${n}<i class="on-phone"> jemputan</i></span>
            <span class="gp num">${gr.pax}<i class="on-phone"> pax</i></span>
            <span class="gk"><i class="track"><i style="width:${Math.round(gr.sent / n * 100)}%"></i></i>${gr.sent}/${n}<i class="on-phone"> kad</i></span>
            <span class="gh">${rsvp}</span>
          </button>${pemegang(gr.name)}</div>
          ${open ? `<div class="group-card-body">${labelNow?.id === guestFilters.side + gr.seg + '|' + gr.key ? papanLabel(gr) : `<div class="cb-buka"><button type="button" class="btn btn-outline" data-gact="rename">✏️ Ubah kumpulan ini</button>${n > 1 ? `<button type="button" class="btn btn-outline" data-gact="label">🔖 Asingkan ikut dari siapa</button>` : ''}</div>${table(gr.list, false)}`}
            <div class="g-acts">
              <button type="button" class="link" data-gact="add">➕ Tambah tetamu</button>
              ${gr.sent < n ? `<button type="button" class="link" data-gact="sent">💌 Tanda ${gr.sent ? 'baki ' + (n - gr.sent) : 'semua ' + n} kad dihantar</button>` : ''}
            </div></div>` : ''}
        </section>`;
      }) + (kosongList.some(x => x.seg === seg.id) ? `<div class="kosong"><span>Belum ada tetamu:</span>${kosongList.filter(x => x.seg === seg.id).map(x => `<button type="button" class="mini" data-segadd="${seg.id}" data-kumpulan="${escapeHtml(x.nama)}">+ ${escapeHtml(x.nama)}</button>`).join('')}</div>` : '') + '</div></section>';
    }).join('');
    kiraLabel();
  }

  // --- Label "Dari siapa" (g.cabang): pecahan di dalam satu kumpulan ---
  const cabangOf = g => (g.cabang || '').trim();
  const cabangList = list => [...new Set(list.map(cabangOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ms'));
  const CADANG_LABEL = ['Keluarga Abang Ghani', 'Keluarga Abang Apong', 'Kawan Poli', 'Kawan Maxis', 'Lain-lain'];
  const labelExtra = {}; // label yang baru dibuat tetapi belum dipakai: { side|kumpulan: [nama] }
  const labelKey = (side, group) => side + '|' + group.toLowerCase();
  function labelPilihan(side, group) {
    const ada = cabangList(appData.guests.filter(g => g.side === side && guestGroupName(g).toLowerCase() === group.toLowerCase()));
    const out = [...ada];
    [...(labelExtra[labelKey(side, group)] || []), ...(/^jemputan ayah$/i.test(group) ? CADANG_LABEL : [])].forEach(n => { if (!out.some(x => x.toLowerCase() === n.toLowerCase())) out.push(n); });
    return out;
  }
  function urusLabel(side, group, tambah, siap) {
    const ahli = appData.guests.filter(g => g.side === side && guestGroupName(g).toLowerCase() === group.toLowerCase()), ada = [...new Set([...cabangList(ahli), ...(labelExtra[labelKey(side, group)] || [])])];
    bukaSenarai({ tajuk: 'Dari siapa', ket: `Label untuk ${group}.`, contoh: 'Contoh: Kawan Poli', unit: 'nama', bilaBuang: 'Namanya tidak dibuang, cuma tiada label.', tambah,
      rows: ada.map(n => ({ id: n, nama: n, n: ahli.filter(g => cabangOf(g) === n).length })),
      siap: rows => {
        const tukar = new Map(rows.filter(x => x.id && (x.buang || x.nama !== x.id)).map(x => [x.id, x.buang ? '' : x.nama])), kena = ahli.filter(g => tukar.has(cabangOf(g)));
        labelExtra[labelKey(side, group)] = rows.filter(x => !x.buang).map(x => x.nama);
        if (kena.length) {
          pushHistoryState(`Ubah label ${group}`);
          kena.forEach(g => { g.cabang = tukar.get(cabangOf(g)); });
          saveData();
          showToast('Label disimpan.', 'success', true);
        }
        renderGuestTable();
        siap?.(rows, tukar);
      } });
  }
  let labelNow = null; // { id, pilih:Set } semasa menanda ramai tetamu

  function papanLabel(gr) {
    const ada = cabangList(gr.list), P = labelNow.pilih;
const semuaLabel = labelPilihan(guestFilters.side, gr.name);
    return `<div class="cb"><p class="cb-ket"><b>1.</b> Tanda nama yang sama asalnya. <b>2.</b> Pilih label di bawah.</p>
      <ul>${[...gr.list].sort((a, b) => !!cabangOf(a) - !!cabangOf(b)).map(g => `<li><label><input type="checkbox" value="${g.id}"${P.has(g.id) ? ' checked' : ''}><span>${escapeHtml(g.nama)}${cabangOf(g) ? `<small>🔖 ${escapeHtml(cabangOf(g))}</small>` : ''}</span><i>${escapeHtml(g.pax)} pax</i></label></li>`).join('')}</ul>
      <div class="cb-bar"><p id="cb-kira" role="status"></p>
        <div class="cb-chip">${semuaLabel.map(n => `<button type="button" data-gact="cap" data-label="${escapeHtml(n)}">${escapeHtml(n)}</button>`).join('')}${ada.length ? '<button type="button" class="buang" data-gact="cap" data-label="">Buang label</button>' : ''}<button type="button" class="buang" data-gact="uruslabel">✏️ Tambah / ubah label</button></div>
        <div class="cb-baru"><input type="text" class="form-control" id="cb-baru" maxlength="40" placeholder="Taip label baharu" aria-label="Label baharu"><button type="button" class="btn btn-primary" data-gact="cap">Letak label</button><button type="button" class="btn btn-outline" data-gact="label">Siap</button></div></div></div>`;
  }
  function kiraLabel() {
    const el = document.getElementById('cb-kira');
    if (!el || !labelNow) return;
    const l = appData.guests.filter(g => labelNow.pilih.has(g.id));
    el.textContent = l.length ? `${l.length} nama dipilih, ${l.reduce((n, g) => n + (Number(g.pax) || 0), 0)} pax` : 'Belum pilih nama';
  }

  const guestGroupName = g => (g.group || '').trim() || 'Keluarga / Sahabat';
  const guestSent = g => (g.kad || '').toLowerCase().includes('sudah');
  function guestGroups(list) {
    const map = new Map();
    list.forEach(g => {
      const name = guestGroupName(g), key = name.toLowerCase(), seg = segOf(g), mk = seg + '|' + key;
      if (!map.has(mk)) map.set(mk, { key, seg, name, list: [], pax: 0, sent: 0, yes: 0, no: 0 });
      const gr = map.get(mk), n = Number(g.pax) || 0;
      gr.list.push(g);
      gr.pax += n;
      if (guestSent(g)) gr.sent += 1;
      if (g.attendance === 'Akan Hadir' || g.attendance === 'Hadir') gr.yes += n;
      if (g.attendance === 'Tidak Hadir') gr.no += n;
    });
    return [...map.values()];
  }

  function guestRow(g, idx, showGroup) {
    const sent = guestSent(g);
    const cls = g.attendance === 'Akan Hadir' || g.attendance === 'Hadir' ? 'rsvp-hadir' : g.attendance === 'Tidak Hadir' ? 'rsvp-tidak' : 'rsvp-pasti';
    const opt = (v, t) => `<option value="${v}" ${g.attendance === v ? 'selected' : ''}>${t}</option>`;
    return `
        <tr data-id="${g.id}">
          <td class="g-no">${idx + 1}</td>
          <td class="t-name"><b>${escapeHtml(g.nama)}</b>${showGroup ? `<small>${indukOf(g) && indukOf(g).toLowerCase() !== guestGroupName(g).toLowerCase() ? escapeHtml(indukOf(g)) + ', ' : ''}${escapeHtml(guestGroupName(g))}${cabangOf(g) ? ', 🔖 ' + escapeHtml(cabangOf(g)) : ''}</small>` : ''}${g.notes ? `<small class="note">📝 ${escapeHtml(g.notes)}</small>` : ''}</td>
          <td class="g-pax">${escapeHtml(g.pax)}<span> pax</span></td>
          <td class="g-kad"><button type="button" class="kad ${sent ? 'sent' : ''}" aria-pressed="${sent}" onclick="window.dashboardApp.quickToggleKad('${g.id}')">${sent ? '💌 Sudah hantar' : '⏳ Belum hantar'}</button></td>
          <td class="g-att"><select aria-label="Kehadiran ${escapeHtml(g.nama)}" class="rsvp-select ${cls}" onchange="window.dashboardApp.updateGuestAttendance('${g.id}', this.value)">
            ${opt('Belum Pasti', '❓ Belum pasti')}${opt('Akan Hadir', '✅ Sah hadir')}${opt('Tidak Hadir', '❌ Tidak hadir')}${opt('Hadir', '🎉 Hadir hari majlis')}</select></td>
          <td class="t-act">
            <button type="button" class="ib" aria-label="Ubah ${escapeHtml(g.nama)}" title="Ubah" onclick="window.dashboardApp.openEditGuestModal('${g.id}')">✏️</button>
            <button type="button" class="ib" aria-label="Padam ${escapeHtml(g.nama)}" title="Padam" onclick="window.dashboardApp.deleteGuest('${g.id}')">🗑️</button>
          </td>${showGroup ? '' : `<td class="t-grip"><button type="button" class="grip" data-grip aria-label="Seret untuk susun ${escapeHtml(g.nama)}, atau guna anak panah atas dan bawah" title="Seret untuk susun atau pindah">⠿</button></td>`}
        </tr>`;
  }

  function handleGuestGroupClick(ev) {
    const btn = ev.target.closest('[data-gact]');
    if (!btn) return;
    const card = btn.closest('[data-guest-group]'), key = card.dataset.guestGroup, seg = card.dataset.guestSeg, side = guestFilters.side, id = side + key;
    const members = appData.guests.filter(g => g.side === side && guestGroupName(g).toLowerCase() === key && segOf(g) === seg);
    if (!members.length) return;
    const name = guestGroupName(members[0]);
    if (btn.dataset.gact === 'toggle') {
      const shut = openGuestGroups.has(id), top = btn.getBoundingClientRect().top;
      shut ? openGuestGroups.delete(id) : openGuestGroups.add(id);
      renderGuestTable();
      // Baris yang ditekan kekal di tempatnya
      const head = [...document.querySelectorAll('#guest-panel [data-guest-group]')].find(s => s.dataset.guestGroup === key && s.dataset.guestSeg === seg)?.querySelector('.group-head');
      if (head) { window.scrollBy({ top: head.getBoundingClientRect().top - top, behavior: 'instant' }); head.focus({ preventScroll: true }); }
    } else if (btn.dataset.gact === 'add') openAddGuestModal(name, seg);
    else if (btn.dataset.gact === 'uruslabel') urusLabel(side, name, false);
    else if (btn.dataset.gact === 'label') {
      const lid = side + seg + '|' + key;
      labelNow = labelNow?.id === lid ? null : { id: lid, pilih: new Set() };
      renderGuestTable();
      [...document.querySelectorAll('#guest-panel [data-guest-group]')].find(s => s.dataset.guestGroup === key && s.dataset.guestSeg === seg)?.querySelector(labelNow ? '.cb input' : '[data-gact=label]')?.focus({ preventScroll: true });
    } else if (btn.dataset.gact === 'cap') {
      const pilih = members.filter(g => labelNow.pilih.has(g.id)), input = document.getElementById('cb-baru');
      let label = 'label' in btn.dataset ? btn.dataset.label : input.value.trim();
      if (!pilih.length) return showToast('Tanda sekurang-kurangnya satu nama dahulu.', 'warning');
      if (!label && !('label' in btn.dataset)) { showToast('Taip nama label dahulu.', 'warning'); return input.focus(); }
      label = cabangList(members).find(n => n.toLowerCase() === label.toLowerCase()) || label;
      pushHistoryState(label ? `Label '${label}' untuk ${pilih.length} tetamu` : `Buang label ${pilih.length} tetamu`);
      pilih.forEach(g => { g.cabang = label; });
      labelNow.pilih.clear();
      saveData();
      renderGuestTable();
      showToast(label ? `${pilih.length} nama dilabel ${label}.` : `Label ${pilih.length} nama dibuang.`, 'success', true);
    }
    else if (btn.dataset.gact === 'sent') {
      const left = members.filter(g => !guestSent(g));
      pushHistoryState(`Tanda kad dihantar untuk kumpulan '${name}'`);
      left.forEach(g => { g.kad = 'Sudah Hantar'; });
      saveData();
      renderGuestTable();
      showToast(`${left.length} kad ${name} ditanda sudah dihantar 💌`, 'success', true);
    } else if (btn.dataset.gact === 'rename') bukaSusun(side, { key, seg });
  }

  function toggleAllGuestGroups() {
    const side = guestFilters.side, nampak = guestGroups(appData.guests.filter(g => g.side === side && (guestFilters.seg === 'all' || segOf(g) === guestFilters.seg) && (guestFilters.kat === 'all' || katOf(g) === guestFilters.kat)));
    const keys = nampak.map(gr => side + gr.key), induk = nampak.map(gr => ({ gr, x: susunOf(side, gr.name, gr.seg) })).filter(o => o.x.induk).map(o => [side, o.gr.seg, o.x.kat, o.x.induk].join('|'));
    const tutup = keys.some(k => openGuestGroups.has(k)) || induk.some(k => openInduk.has(k));
    induk.forEach(k => tutup ? openInduk.delete(k) : openInduk.add(k));
    // Induk dibuka dahulu supaya senarai tidak terlalu panjang; tanpa induk, buka kumpulan terus
    keys.forEach(k => tutup ? openGuestGroups.delete(k) : !induk.length && openGuestGroups.add(k));
    renderGuestTable();
  }

  // --- Borang tetamu: tempat dikunci, hanya ditukar melalui "Pindah" ---
  const BARU = '__baru';
  const borangSide = () => el('modal-gst-side').value;
  const segNama = id => segList(borangSide()).find(x => x.id === id);
  function borangGroup() {
    const v = el('modal-gst-group').value;
    return v === BARU ? (el('modal-gst-group-baru').value.trim() || segNama(el('modal-gst-seg').value).nama) : v;
  }
  function fillSegmen(value) {
    const side = borangSide(), sel = el('modal-gst-seg');
    el('modal-gst-majlis').textContent = SIDE_NAMA[side];
    sel.innerHTML = segList(side).map(x => `<option value="${x.id}">${x.icon} ${escapeHtml(x.nama)}</option>`).join('');
    sel.value = segList(side).some(x => x.id === value) ? value : segUtama(side);
  }
  // Dua langkah: kategori dahulu, kemudian kumpulan di dalamnya sahaja
  let borangKat = null; // null = belum dipilih
  function fillGroup(value, kat) {
    const side = borangSide(), seg = el('modal-gst-seg').value, sel = el('modal-gst-group');
    const names = [...guestGroups(appData.guests.filter(g => g.side === side && segOf(g) === seg)).map(gr => gr.name), ...kumpulanKosong(side).filter(x => x.seg === seg).map(x => x.nama)].sort((a, b) => a.localeCompare(b, 'ms'));
    const same = names.find(n => n.toLowerCase() === (value || '').toLowerCase());
    const katN = n => susunOf(side, n, seg).kat, indN = n => susunOf(side, n, seg).induk;
    const ada = [...kats(), { id: '', icon: '📁', nama: 'Tiada kategori' }].map(k => ({ ...k, n: names.filter(n => katN(n) === k.id).length }));
    // Segmen kawan (Zuhair/Aisyah) memakai kategori; segmen lain terus ke kumpulan
    const guna = seg === segUtama(side) || ada.filter(k => k.n).length > 1;
    const pilihan = guna ? ada.filter(k => k.id || k.n) : [];
    borangKat = !guna ? '*' : same ? katN(same) : pilihan.some(k => k.id === kat) ? kat : pilihan.some(k => k.id === guestFilters.kat) ? guestFilters.kat : null;
    el('gst-kat-box').hidden = !guna;
    el('gst-kat').innerHTML = pilihan.map(k => `<button type="button" data-kat="${k.id}" aria-pressed="${k.id === borangKat}">${k.icon} ${escapeHtml(k.nama)}</button>`).join('');
    const nampak = names.filter(n => borangKat === '*' || katN(n) === borangKat), tempat = [...new Set(nampak.map(indN).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ms'));
    const o = l => l.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
    const sendiri = nampak.filter(n => !indN(n));
    sel.disabled = borangKat === null;
    sel.innerHTML = borangKat === null ? '<option value="">Pilih kategori dahulu</option>'
      : (nampak.length > 1 ? '<option value="">Pilih kumpulan</option>' : '') + tempat.map(t => `<optgroup label="${escapeHtml(t)}">${o(nampak.filter(n => indN(n) === t))}</optgroup>`).join('')
        + (tempat.length && sendiri.length ? `<optgroup label="Lain">${o(sendiri)}</optgroup>` : o(sendiri)) + `<option value="${BARU}">➕ Kumpulan baharu</option>`;
    sel.value = same || (borangKat === null || nampak.length > 1 ? '' : nampak[0] || BARU);
    el('modal-gst-group-baru').value = '';
    groupBerubah();
  }
  function groupBerubah() {
    const baru = el('modal-gst-group').value === BARU;
    el('gst-baru').hidden = !baru;
    el('modal-gst-group-baru').placeholder = `Kosongkan untuk guna "${segNama(el('modal-gst-seg').value).nama}"`;
    fillCabang(borangCabang());
  }
  // "Dari siapa" hanya keluar untuk kumpulan yang memakainya
  function borangCabang() {
    const v = el('modal-gst-cabang').value;
    return v === BARU ? el('modal-gst-cabang-baru').value.trim() : v;
  }
  function fillCabang(value) {
    const side = borangSide(), group = borangGroup().toLowerCase(), sel = el('modal-gst-cabang');
    const list = [...new Set([...labelPilihan(side, group), ...(value ? [value] : [])])];
    sel.innerHTML = '<option value="">Belum dilabel</option>' + list.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('') + `<option value="${BARU}">➕ Label baharu</option>`;
    sel.value = value || '';
    el('modal-gst-cabang-baru').value = '';
    el('modal-gst-cabang-baru').hidden = true;
    el('gst-cabang').hidden = !list.length && !/^jemputan /.test(group);
  }
  function kunciTempat(kunci) {
    el('gst-tetap').hidden = !kunci;
    el('gst-pilih').hidden = kunci;
    if (!kunci) return;
    const x = segNama(el('modal-gst-seg').value);
    el('gst-tempat').innerHTML = `<b>${escapeHtml(borangGroup())}</b><span>${SIDE_NAMA[borangSide()].replace(/ \(.*/, '')}, jemputan ${escapeHtml(x.nama)}</span>`;
  }

  // --- Helper to populate groupTitle select options based on phase ---
  function populateGroupTitleOptions(selectedTitle = '', phase = null) {
    const select = document.getElementById('modal-exp-grouptitle');
    if (!select) return;

    const currentPhase = phase || document.getElementById('modal-exp-phase')?.value || 'tunang';
    const baseList = PHASE_DEFAULT_GROUPS[currentPhase] || PHASE_DEFAULT_GROUPS.tunang;

    const allGroups = new Set(baseList);

    // Also collect any existing groupTitles in appData.expenses for that phase
    appData.expenses.forEach(e => {
      if (e.phase === currentPhase && e.groupTitle) {
        allGroups.add(e.groupTitle);
      }
    });

    if (selectedTitle) allGroups.add(selectedTitle);

    const groupArr = Array.from(allGroups);
    select.innerHTML = groupArr.map(g => `
      <option value="${escapeHtml(g)}" ${g === selectedTitle ? 'selected' : ''}>${escapeHtml(cleanTitle(g))}</option>
    `).join('');

    if (selectedTitle && groupArr.includes(selectedTitle)) {
      select.value = selectedTitle;
    } else if (groupArr.length > 0) {
      select.value = groupArr[0];
    }
  }

  function handleModalPhaseChange(newPhase) {
    const currentGroup = document.getElementById('modal-exp-grouptitle')?.value || '';
    populateGroupTitleOptions(currentGroup, newPhase);
    handleModalGroupChange(document.getElementById('modal-exp-grouptitle')?.value);
  }

  function handleModalGroupChange(groupTitle) {
    const pihakSelect = document.getElementById('modal-exp-pihak');
    if (!pihakSelect || !groupTitle) return;

    if (groupTitle.includes('Perempuan')) {
      pihakSelect.value = 'Perempuan';
    } else if (groupTitle.includes('Lelaki')) {
      pihakSelect.value = 'Lelaki';
    } else {
      pihakSelect.value = 'Kongsi';
    }
  }

  // --- CRUD Modals for Expenses ---
  function openAddExpenseModal(presetPhase = null) {
    editingExpenseId = null;
    document.getElementById('expense-modal-title').textContent = 'Tambah Perbelanjaan Baharu';
    const submitBtn = document.querySelector('#expense-form button[type="submit"]');
    if (submitBtn) submitBtn.textContent = 'Simpan Perbelanjaan';

    const banner = document.getElementById('modal-group-preset-banner');
    if (banner) banner.style.display = 'none';

    const phaseSelect = document.getElementById('modal-exp-phase');
    let targetPhase = 'tunang';
    if (presetPhase && presetPhase !== 'all') {
      targetPhase = (presetPhase === 'sanding') ? 'nikah' : presetPhase;
    } else if (currentTab !== 'all' && currentTab !== 'guests' && currentTab !== 'receipts' && currentTab !== 'charts') {
      targetPhase = (currentTab === 'sanding') ? 'nikah' : currentTab;
    }
    phaseSelect.value = targetPhase;

    populateGroupTitleOptions('', targetPhase);

    document.getElementById('modal-exp-desc').value = '';
    document.getElementById('modal-exp-category').value = '';
    document.getElementById('modal-exp-paid').value = '';
    document.getElementById('modal-exp-actual').value = '';

    document.getElementById('modal-exp-share').value = 50;
    // Auto-set pihak based on initial selected group
    handleModalGroupChange(document.getElementById('modal-exp-grouptitle')?.value);

    document.getElementById('modal-exp-status').value = 'Belum';
    document.getElementById('modal-exp-notes').value = '';

    const fileInput = document.getElementById('modal-exp-file');
    if (fileInput) fileInput.value = '';
    const statusWrap = document.getElementById('modal-exp-receipt-status');
    if (statusWrap) statusWrap.style.display = 'none';

    openModal('expense-modal');
  }

  function openAddExpenseModalWithGroup(presetGroupTitle, presetPhase = null, presetPihak = null) {
    const targetPhase = presetPhase && presetPhase !== 'all' ? presetPhase : (currentTab !== 'all' ? currentTab : 'tunang');
    openAddExpenseModal(targetPhase);

    if (presetGroupTitle) {
      document.getElementById('expense-modal-title').textContent = `Tambah item: ${cleanTitle(presetGroupTitle)}`;
      const submitBtn = document.querySelector('#expense-form button[type="submit"]');
      if (submitBtn) submitBtn.textContent = 'Simpan Item';
      populateGroupTitleOptions(presetGroupTitle, targetPhase);
      const groupSelect = document.getElementById('modal-exp-grouptitle');
      if (groupSelect) groupSelect.value = presetGroupTitle;

      const banner = document.getElementById('modal-group-preset-banner');
      if (banner) {
        banner.style.display = 'flex';
        document.getElementById('modal-group-preset-name').textContent = cleanTitle(presetGroupTitle);
      }
    }

    const pihakSelect = document.getElementById('modal-exp-pihak');
    if (presetPihak && presetPihak !== 'all') {
      pihakSelect.value = presetPihak;
    } else if (presetGroupTitle) {
      if (presetGroupTitle.includes('Perempuan')) pihakSelect.value = 'Perempuan';
      else if (presetGroupTitle.includes('Lelaki')) pihakSelect.value = 'Lelaki';
      else pihakSelect.value = 'Kongsi';
    }
    updateSplitPreview();
  }

  function openEditExpenseModal(expenseId) {
    const item = appData.expenses.find(e => e.id === expenseId);
    if (!item) return;

    editingExpenseId = expenseId;
    document.getElementById('expense-modal-title').textContent = 'Kemaskini Perbelanjaan';
    const submitBtn = document.querySelector('#expense-form button[type="submit"]');
    if (submitBtn) submitBtn.textContent = 'Kemaskini Perbelanjaan';

    const banner = document.getElementById('modal-group-preset-banner');
    if (banner) banner.style.display = 'none';

    document.getElementById('modal-exp-phase').value = item.phase || 'tunang';
    populateGroupTitleOptions(item.groupTitle || '', item.phase || 'tunang');
    if (document.getElementById('modal-exp-grouptitle')) {
      document.getElementById('modal-exp-grouptitle').value = item.groupTitle || '✨ Lain-lain Persiapan';
    }

    document.getElementById('modal-exp-desc').value = item.description || '';
    document.getElementById('modal-exp-category').value = item.category || '';
    document.getElementById('modal-exp-paid').value = money(getItemAmounts(item).paid);
    document.getElementById('modal-exp-actual').value = money(getItemAmounts(item).val);
    document.getElementById('modal-exp-pihak').value = item.pihak || 'Kongsi';
    document.getElementById('modal-exp-share').value = sharePct(item);
    document.getElementById('modal-exp-status').value = item.status || 'Belum';
    document.getElementById('modal-exp-notes').value = item.notes || '';

    const fileInput = document.getElementById('modal-exp-file');
    if (fileInput) fileInput.value = '';

    const statusWrap = document.getElementById('modal-exp-receipt-status');
    if (statusWrap) {
      if (item.hasReceipt) {
        statusWrap.style.display = 'block';
        statusWrap.innerHTML = `✅ Sudah ada resit tersimpan. <a href="#" style="color:#1d4ed8; text-decoration:underline; font-weight:700;" onclick="event.preventDefault(); window.dashboardApp.openReceiptModal('${item.id}')">Lihat Resit</a>`;
      } else {
        statusWrap.style.display = 'none';
      }
    }

    openModal('expense-modal');
  }

  let isSavingExpense = false;

  async function handleSaveExpense(e) {
    if (e) e.preventDefault();
    if (isSavingExpense) return;
    isSavingExpense = true;

    try {
      const desc = document.getElementById('modal-exp-desc').value.trim();
      if (!desc) {
        alert('Sila masukkan perkara/penerangan perbelanjaan.');
        return;
      }

      const phase = document.getElementById('modal-exp-phase').value;
      const category = document.getElementById('modal-exp-category').value.trim() || 'Persiapan';
      const cost = Math.max(0, parseFloat(document.getElementById('modal-exp-actual').value) || 0);
      const paidInput = Math.max(0, parseFloat(document.getElementById('modal-exp-paid').value) || 0);
      const before = editingExpenseId ? appData.expenses.find(x => x.id === editingExpenseId) : null;
      const same = before && Math.abs(getItemAmounts(before).val - cost) < 0.005;
      const budget = same ? Number(before.budget) || 0 : before && cost ? Number(before.budget) || 0 : cost;
      const actual = same ? Number(before.actual) || 0 : cost;
      const pihak = document.getElementById('modal-exp-pihak').value;
      const status = document.getElementById('modal-exp-status').value;
      const notes = document.getElementById('modal-exp-notes').value.trim();
      const share = sharePct({ bahagiL: document.getElementById('modal-exp-share').value });

      const phaseObj = appData.phases.find(p => p.id === phase);
      const phaseTitle = phaseObj ? phaseObj.title : phase;

      // Determine group title from form selection or fallback
      const modalGroup = document.getElementById('modal-exp-grouptitle')?.value.trim();
      let groupTitle = modalGroup || '✨ Lain-lain Persiapan';

      if (!modalGroup) {
        if (pihak === 'Lelaki') {
          groupTitle = desc.toLowerCase().includes('hantaran') ? '🎁 Barang Hantaran (Lelaki Sediakan)' : '🤵 Part Pengantin Lelaki';
        } else if (pihak === 'Perempuan') {
          groupTitle = desc.toLowerCase().includes('hantaran') ? '🎁 Barang Hantaran (Perempuan Sediakan)' : '👰 Part Pengantin Perempuan';
        } else {
          if (category.toLowerCase().includes('katering') || desc.toLowerCase().includes('makan')) groupTitle = '🍽️ Jamuan & Katering';
          else if (category.toLowerCase().includes('lokasi') || desc.toLowerCase().includes('dewan') || desc.toLowerCase().includes('kemah')) groupTitle = '🏰 Lokasi, Dewan & Khemah';
          else if (category.toLowerCase().includes('foto') || desc.toLowerCase().includes('photo')) groupTitle = '📸 Fotografi & Media';
          else if (category.toLowerCase().includes('kad') || desc.toLowerCase().includes('jemputan')) groupTitle = '💌 Jemputan & Doorgift';
          else groupTitle = '🤝 Kos Bersama & Majlis';
        }
      }

      const existingItem = editingExpenseId ? appData.expenses.find(e => e.id === editingExpenseId) : null;
      const groupKey = getStandardGroupKey(groupTitle, existingItem);

      let targetExpenseId = editingExpenseId;

      if (editingExpenseId) {
        pushHistoryState(`Kemaskini '${desc}'`);
        const idx = appData.expenses.findIndex(e => e.id === editingExpenseId);
        if (idx !== -1) {
          appData.expenses[idx] = {
            ...appData.expenses[idx],
            phase,
            phaseTitle,
            category,
            groupTitle,
            groupKey,
            description: desc,
            budget,
            actual,
            pihak,
            status,
            notes
          };
          const saved = appData.expenses[idx];
          if (pihak === 'Kongsi' && (share !== 50 || saved.bahagiL !== undefined)) saved.bahagiL = share;
          if (pihak === 'Kongsi') {
            if (!isShared(existingItem)) {
              // Bayaran sedia ada ikut pihak yang membayarnya
              const dah = getItemAmounts(existingItem).paid;
              saved.bayarL = false; saved.bayarP = false;
              saved.dahL = existingItem.pihak === 'Lelaki' ? dah : 0;
              saved.dahP = existingItem.pihak === 'Perempuan' ? dah : 0;
              saved.dah = 0;
              if (status !== 'Selesai') syncPaidStatus(saved);
            } else if (status === 'Belum' && existingItem.status !== 'Belum') clearPaid(saved);
          } else {
            if (isShared(existingItem) && traced(existingItem)) { saved.bayarL = false; saved.bayarP = false; saved.dahL = 0; saved.dahP = 0; }
            if (status !== 'Selesai' && (paidInput > 0 || status === 'Belum') && (paidInput > 0 || saved.dah !== undefined)) { saved.dah = status === 'Belum' ? 0 : paidInput; syncPaidStatus(saved); }
          }
          showToast(`Item '${desc}' berjaya dikemaskini! ✅`, 'success', true);
        }
      } else {
        pushHistoryState(`Tambah '${desc}'`);
        targetExpenseId = 'exp_' + Date.now() + Math.random().toString(36).slice(2, 6);
        const newExpenseItem = {
          id: targetExpenseId,
          phase,
          phaseTitle,
          category,
          groupTitle,
          groupKey,
          description: desc,
          budget,
          actual,
          pihak,
          status,
          notes,
          hasReceipt: false
        };
        if (pihak === 'Kongsi' && share !== 50) newExpenseItem.bahagiL = share;
        if (pihak !== 'Kongsi' && status === 'Deposit' && paidInput > 0) { newExpenseItem.dah = paidInput; syncPaidStatus(newExpenseItem); }

        // Cari item terakhir dalam kumpulan & fasa yang sama supaya item baharu berada di list bawah (bukan di atas)
        let lastIndexInGroup = -1;
        for (let i = appData.expenses.length - 1; i >= 0; i--) {
          const item = appData.expenses[i];
          if (item.phase === phase && (item.groupTitle === groupTitle || item.groupKey === groupKey)) {
            lastIndexInGroup = i;
            break;
          }
        }

        if (lastIndexInGroup !== -1) {
          // Masukkan item baru tepat di bawah item terakhir kumpulan tersebut
          appData.expenses.splice(lastIndexInGroup + 1, 0, newExpenseItem);
        } else {
          // Jika kumpulan belum ada dalam fasa ini, masukkan di bahagian bawah senarai fasa atau di hujung array
          let lastIndexInPhase = -1;
          for (let i = appData.expenses.length - 1; i >= 0; i--) {
            if (appData.expenses[i].phase === phase) {
              lastIndexInPhase = i;
              break;
            }
          }
          if (lastIndexInPhase !== -1) {
            appData.expenses.splice(lastIndexInPhase + 1, 0, newExpenseItem);
          } else {
            appData.expenses.push(newExpenseItem);
          }
        }

        showToast(`✅ Berjaya Disimpan! Item "${desc}" telah ditambah ke bahagian bawah "${groupTitle}".`, 'success', true);
      }

      // Check if a receipt file was uploaded in modal
      const fileInput = document.getElementById('modal-exp-file');
      if (fileInput && fileInput.files && fileInput.files[0]) {
        const file = fileInput.files[0];
        const reader = new FileReader();
        reader.onload = async function(evt) {
          const receiptRecord = {
            id: targetExpenseId,
            expenseId: targetExpenseId,
            expenseDesc: desc,
            phase: phaseTitle,
            amount: actual > 0 ? actual : budget,
            fileName: file.name,
            fileType: file.type,
            fileSize: file.size,
            fileData: evt.target.result,
            notes: notes,
            uploadDate: new Date().toLocaleString('ms-MY')
          };
          await dbSaveReceipt(receiptRecord);
          const expItem = appData.expenses.find(e => e.id === targetExpenseId);
          if (expItem) expItem.hasReceipt = true;
          saveData();
          await syncReceiptFlags();
          renderExpensesView();
        };
        reader.readAsDataURL(file);
      }

      lastActiveGroupKey = groupKey;
      expandedGroupCardIds.add(groupKey);
      expandedGroupCardIds.add('card-' + groupKey);
      const tabPrefix = currentTab === 'all' ? 'all' : (currentTab || 'all');
      expandedGroupCardIds.add(`card-${tabPrefix}-${groupKey}`);

      saveData();
      closeModal('expense-modal');

      // KEKAL BERADA DI HALAMAN / TAB SEMASA: Jangan sekali-kali lompat ke pages/tab lain
      // Hanya tukar tab jika pengguna sengaja memilih fasa berbeza dalam dropdown modal
      if (currentTab !== 'all' && currentTab !== phase) {
        switchTab(phase, groupKey);
      } else {
        renderExpensesView();
      }

      renderPhaseBanners();
      updateHeaderSummary();
      renderMilestoneTracker();

      // Pastikan kad seksyen tersebut kekal terbuka dan skrin fokus tepat ke item berkenaan
      setTimeout(() => {
        const activePane = document.querySelector('.tab-pane.active') || document;
        let cardEl = activePane.querySelector(`.group-card[data-group-key="${groupKey}"]`) || 
                     activePane.querySelector(`#card-${tabPrefix}-${groupKey}`) ||
                     activePane.querySelector(`#card-${groupKey}`);
        if (cardEl) {
          if (cardEl.classList.contains('collapsed')) {
            cardEl.classList.remove('collapsed');
            const icon = cardEl.querySelector('.group-collapse-icon');
            if (icon) icon.textContent = '▼';
          }
        }

        let rowEl = activePane.querySelector(`tr[data-id="${targetExpenseId}"]`);
        
        // Jika item tidak dijumpai akibat penapis pihak/status yang aktif, laras semula penapis supaya item muncul
        if (!rowEl && (activePihakFilter !== 'all' || activeCategoryFilter !== 'all' || expenseFilters.status !== 'all')) {
          activePihakFilter = 'all';
          activeCategoryFilter = 'all';
          expenseFilters.status = 'all';
          renderExpensesView();
          const refreshedPane = document.querySelector('.tab-pane.active') || document;
          rowEl = refreshedPane.querySelector(`tr[data-id="${targetExpenseId}"]`);
        }

        if (rowEl) {
          const rect = rowEl.getBoundingClientRect();
          const headerHeight = 70; // Ketinggian sticky header
          const isRowInView = (rect.top >= headerHeight && rect.bottom <= window.innerHeight - 30);

          // Hanya lakukan scroll jika baris item terkeluar daripada pandangan skrin pengguna
          if (!isRowInView) {
            const absoluteTop = window.scrollY + rect.top;
            const targetTop = Math.max(0, absoluteTop - (window.innerHeight / 2) + (rect.height / 2));
            window.scrollTo({ top: targetTop, behavior: 'smooth' });
          }

          // Serlahkan item yang baru dikemaskini dengan animasi kilauan emas
          rowEl.classList.add('row-just-updated');
          rowEl.style.transition = 'all 0.3s ease';
          rowEl.style.backgroundColor = 'rgba(217, 119, 6, 0.28)';
          rowEl.style.outline = '2px solid rgba(217, 119, 6, 0.7)';
          rowEl.style.boxShadow = '0 0 16px rgba(217, 119, 6, 0.35)';

          setTimeout(() => {
            rowEl.style.backgroundColor = '';
            rowEl.style.outline = '';
            rowEl.style.boxShadow = '';
            rowEl.classList.remove('row-just-updated');
          }, 3500);
        } else if (cardEl) {
          const cRect = cardEl.getBoundingClientRect();
          const headerHeight = 70;
          if (cRect.top < headerHeight || cRect.bottom > window.innerHeight) {
            const cTop = window.scrollY + cRect.top - 80;
            window.scrollTo({ top: Math.max(0, cTop), behavior: 'smooth' });
          }
        }
      }, 70);
    } finally {
      editingExpenseId = null;
      isSavingExpense = false;
    }
  }

  async function deleteExpense(expenseId) {
    const item = appData.expenses.find(e => e.id === expenseId);
    if (!item) return;

    if (confirm(`Adakah anda pasti ingin memadam rekod "${item.description}"?`)) {
      pushHistoryState(`Padam '${item.description}'`);
      const groupKey = item.groupKey || getStandardGroupKey(item.groupTitle || '', item);
      lastActiveGroupKey = groupKey;
      expandedGroupCardIds.add('card-' + groupKey);

      appData.expenses = appData.expenses.filter(e => e.id !== expenseId);
      if (item.hasReceipt) {
        await dbDeleteReceipt(expenseId);
      }
      const currentScrollY = window.scrollY;
      saveData();
      await syncReceiptFlags();
      renderExpensesView();
      renderPhaseBanners();
      updateHeaderSummary();
      renderMilestoneTracker();
      window.scrollTo({ top: currentScrollY, behavior: 'instant' });
      showToast(`Item "${item.description}" telah dipadam.`, 'info', true);
    }
  }

  // --- CRUD Modals for Guests ---
  function openAddGuestModal(group, seg) {
    editingGuestId = null;
    document.getElementById('guest-modal-title').textContent = 'Tambah Jemputan Tetamu Baharu';

    document.getElementById('modal-gst-nama').value = '';
    document.getElementById('modal-gst-pax').value = '1';
    document.getElementById('modal-gst-side').value = guestFilters.side;
    document.getElementById('modal-gst-kad').value = 'Belum Hantar';
    document.getElementById('modal-gst-attendance').value = 'Belum Pasti';
    document.getElementById('modal-gst-notes').value = '';

    fillSegmen(seg || (guestFilters.seg !== 'all' ? guestFilters.seg : ''));
    fillCabang('');
    fillGroup(group);
    kunciTempat(!!group);
    openModal('guest-modal');
  }

  function openEditGuestModal(guestId) {
    const g = appData.guests.find(item => item.id === guestId);
    if (!g) return;

    editingGuestId = guestId;
    document.getElementById('guest-modal-title').textContent = 'Kemaskini Maklumat Tetamu';

    document.getElementById('modal-gst-nama').value = g.nama || '';
    document.getElementById('modal-gst-pax').value = g.pax || 1;
    document.getElementById('modal-gst-side').value = g.side || 'Lelaki';
    document.getElementById('modal-gst-kad').value = g.kad && g.kad.includes('Sudah') ? 'Sudah Hantar' : 'Belum Hantar';
    document.getElementById('modal-gst-attendance').value = g.attendance || 'Belum Pasti';
    document.getElementById('modal-gst-notes').value = g.notes || '';

    fillSegmen(segOf(g));
    fillGroup(guestGroupName(g));
    fillCabang(cabangOf(g));
    kunciTempat(true);
    openModal('guest-modal');
  }

  let isSavingGuest = false;

  function handleSaveGuest(e) {
    if (e) e.preventDefault();
    if (isSavingGuest) return;
    isSavingGuest = true;

    try {
      const nama = document.getElementById('modal-gst-nama').value.trim();
      if (!nama) {
        alert('Sila masukkan nama tetamu / keluarga.');
        return;
      }

      const pax = parseInt(document.getElementById('modal-gst-pax').value) || 1;
      const side = document.getElementById('modal-gst-side').value;
      if (borangKat === null) {
        showToast('Pilih kategori dan kumpulan dahulu.', 'warning');
        el('gst-kat').querySelector('button')?.focus();
        return;
      }
      const group = borangGroup();
      const seg = document.getElementById('modal-gst-seg').value;
      const cabang = borangCabang();
      const kad = document.getElementById('modal-gst-kad').value;
      const attendance = document.getElementById('modal-gst-attendance').value;
      const notes = document.getElementById('modal-gst-notes').value.trim();

      const targetGuestId = editingGuestId || ('gst_' + Date.now() + Math.random().toString(36).slice(2, 6));
      const kumpulanBaru = el('modal-gst-group').value === BARU && borangKat !== '*' && !appData.guests.some(g => g.side === side && guestGroupName(g).toLowerCase() === group.toLowerCase());
      if (editingGuestId) {
        pushHistoryState(`Kemaskini maklumat tetamu '${nama}'`);
        const idx = appData.guests.findIndex(g => g.id === editingGuestId);
        if (idx !== -1) {
          appData.guests[idx] = {
            ...appData.guests[idx],
            nama,
            pax,
            side,
            seg,
            group,
            cabang,
            kad,
            attendance,
            notes
          };
          showToast(`Maklumat ${nama} berjaya dikemaskini!`, 'success', true);
        }
      } else {
        pushHistoryState(`Tambah tetamu '${nama}'`);
        appData.guests.push({
          id: targetGuestId,
          nama,
          pax,
          paxRaw: String(pax),
          side,
          seg,
          group,
          cabang,
          kad,
          attendance,
          notes
        });
        showToast(`Tetamu baharu '${nama}' berjaya ditambah! 💌`, 'success', true);
      }

      if (kumpulanBaru) simpanSusun(side, group, borangKat, susunOf(side, group, seg).induk);
      guestFilters.side = side;
      if (guestFilters.seg !== 'all') guestFilters.seg = seg;
      openGuestGroups.add(side + group.toLowerCase());
      const sus = susunOf(side, group, seg);
      if (sus.induk) openInduk.add([side, seg, sus.kat, sus.induk].join('|'));
      if (guestFilters.kat !== 'all') guestFilters.kat = sus.kat || 'all';
      saveData();
      closeModal('guest-modal');
      renderGuestTable();

      setTimeout(() => {
        const row = document.querySelector(`#guest-panel tr[data-id="${targetGuestId}"]`);
        if (row) {
          const rect = row.getBoundingClientRect();
          const absoluteTop = window.scrollY + rect.top;
          window.scrollTo({ top: Math.max(0, absoluteTop - (window.innerHeight / 2) + (rect.height / 2)), behavior: 'smooth' });
          row.style.transition = 'background-color 0.4s ease';
          row.style.backgroundColor = 'rgba(217, 119, 6, 0.22)';
          setTimeout(() => { row.style.backgroundColor = ''; }, 2000);
        }
      }, 70);
    } finally {
      editingGuestId = null;
      isSavingGuest = false;
    }
  }

  function deleteGuest(guestId) {
    const g = appData.guests.find(item => item.id === guestId);
    if (!g) return;

    if (confirm(`Adakah anda pasti ingin memadam tetamu "${g.nama}"?`)) {
      pushHistoryState(`Padam tetamu '${g.nama}'`);
      appData.guests = appData.guests.filter(item => item.id !== guestId);
      saveData();
      renderGuestTable();
      showToast(`Tetamu "${g.nama}" telah dipadam.`, 'info', true);
    }
  }

  // --- Modal Helpers ---
  function openModal(id) {
    const modal = document.getElementById(id);
    if (id === 'expense-modal') updateSplitPreview();
    if (modal) modal.classList.add('active');
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.remove('active');
  }

  // --- Charts Rendering (Chart.js) ---
  function renderCharts() {
    if (typeof Chart === 'undefined') return;
    Chart.defaults.font.family = 'Figtree, system-ui, sans-serif';
    Chart.defaults.font.size = 14;
    Chart.defaults.color = '#5e3a48';

    const phaseLabels = appData.phases.map(p => p.title);
    const phaseSum = key => appData.phases.map(p => appData.expenses.filter(e => e.phase === p.id).reduce((n, e) => n + getItemAmounts(e)[key], 0));

    const ctx1 = document.getElementById('chart-phase-expenses');
    if (ctx1) {
      if (charts.phaseExp) charts.phaseExp.destroy();
      charts.phaseExp = new Chart(ctx1, {
        type: 'bar',
        data: {
          labels: phaseLabels,
          datasets: [
            {
              label: 'Dah bayar',
              data: phaseSum('paid'),
              backgroundColor: '#55754f',
              borderColor: '#55754f',
              borderWidth: 1.5,
              borderRadius: 6
            },
            {
              label: 'Baki',
              data: phaseSum('unpaid'),
              backgroundColor: '#e6bcc9',
              borderColor: '#e6bcc9',
              borderWidth: 1.5,
              borderRadius: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top' },
            tooltip: {
              callbacks: {
                label: (ctx) => ` ${ctx.dataset.label}: ${formatRM(ctx.raw)}`
              }
            }
          },
          scales: {
            y: {
              beginAtZero: true,
              ticks: {
                callback: (val) => 'RM ' + (val >= 1000 ? (val / 1000) + 'k' : val)
              }
            }
          }
        }
      });
    }

    const pihakSums = { Lelaki: 0, Perempuan: 0 };
    appData.expenses.forEach(e => {
      pihakSums.Lelaki += inParty(e, 'Lelaki') ? amountsFor(e, 'Lelaki').val : 0;
      pihakSums.Perempuan += inParty(e, 'Perempuan') ? amountsFor(e, 'Perempuan').val : 0;
    });

    const ctx2 = document.getElementById('chart-pihak-expenses');
    if (ctx2) {
      if (charts.pihakExp) charts.pihakExp.destroy();
      charts.pihakExp = new Chart(ctx2, {
        type: 'doughnut',
        data: {
          labels: ['Pihak Lelaki', 'Pihak Perempuan'],
          datasets: [{
            data: [pihakSums.Lelaki, pihakSums.Perempuan],
            backgroundColor: ['#7a4156', '#d58ba2'],
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'bottom' },
            tooltip: {
              callbacks: {
                label: (ctx) => ` ${ctx.label}: ${formatRM(ctx.raw)}`
              }
            }
          }
        }
      });
    }

    const stats = calculateMasterStats();
    const ctx3 = document.getElementById('chart-guest-rsvp');
    if (ctx3) {
      if (charts.guestRsvp) charts.guestRsvp.destroy();
      charts.guestRsvp = new Chart(ctx3, {
        type: 'doughnut',
        data: {
          labels: ['Sah Hadir', 'Tidak Hadir', 'Belum Pasti'],
          datasets: [{
            data: [stats.confirmedPax, stats.declinedPax, stats.pendingPax],
            backgroundColor: ['#6d8a6b', '#7a4156', '#e6bcc9'],
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'bottom' },
            tooltip: {
              callbacks: {
                label: (ctx) => ` ${ctx.label}: ${ctx.raw} Pax`
              }
            }
          }
        }
      });
    }

    const ctx4 = document.getElementById('chart-payment-status');
    if (ctx4) {
      if (charts.paymentStatus) charts.paymentStatus.destroy();
      charts.paymentStatus = new Chart(ctx4, {
        type: 'pie',
        data: {
          labels: ['Sudah Bayar', 'Baki Belum Bayar'],
          datasets: [{
            data: [stats.totalPaid, stats.balanceToPay],
            backgroundColor: ['#6d8a6b', '#e6bcc9'],
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'bottom' },
            tooltip: {
              callbacks: {
                label: (ctx) => ` ${ctx.label}: ${formatRM(ctx.raw)}`
              }
            }
          }
        }
      });
    }
  }

  // --- Export & Import & Backup ---
  function exportDataJSON() {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(appData, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `Wedding_Dashboard_Aisyah_Zuhair_Backup_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    showToast('Fail sandaran JSON berjaya dimuat turun! 💾', 'success');
  }

  function exportDataCSV() {
    let csvContent = 'data:text/csv;charset=utf-8,\uFEFF';
    csvContent += 'FASA,BAHAGIAN,PERKARA,PIHAK,ANGGARAN_RM,SEBENAR_RM,STATUS,CATATAN\n';

    appData.expenses.forEach(item => {
      const row = [
        `"${(item.phaseTitle || item.phase).replace(/"/g, '""')}"`,
        `"${(item.groupTitle || item.category || '').replace(/"/g, '""')}"`,
        `"${(item.description || '').replace(/"/g, '""')}"`,
        `"${(item.pihak || '').replace(/"/g, '""')}"`,
        item.budget || 0,
        item.actual || 0,
        `"${(item.status || '').replace(/"/g, '""')}"`,
        `"${(item.notes || '').replace(/"/g, '""')}"`
      ];
      csvContent += row.join(',') + '\n';
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Perbelanjaan_Kahwin_Aisyah_Zuhair_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('Fail CSV Perbelanjaan berjaya dimuat turun! 📊', 'success');
  }

  function handleImportFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(event) {
      try {
        const imported = JSON.parse(event.target.result);
        if (imported.expenses && imported.guests) {
          pushHistoryState('Import data sandaran');
          appData = syncEvents(imported);
          saveData();
          syncReceiptFlags();
          showToast('Data sandaran berjaya dimuat naik & dipulihkan! ✨', 'success', true);
        } else {
          alert('Format fail JSON tidak sah. Sila pastikan fail mengandungi data perbelanjaan dan tetamu.');
        }
      } catch (err) {
        alert('Ralat membaca fail: ' + err.message);
      }
    };
    reader.readAsText(file);
  }

  function resetToDefault() {
    if (confirm('Adakah anda pasti ingin memulihkan semua data kembali ke data asal daripada fail Excel? Semua perubahan akan dipadam, termasuk untuk semua orang yang guna dashboard ini. Simpan backup dahulu.')) {
      pushHistoryState('Pulihkan ke data asal');
      const keepLog = appData.activity;
      appData = syncEvents(JSON.parse(JSON.stringify(INITIAL_WEDDING_DATA)));
      if (keepLog) appData.activity = keepLog;
      saveData();
      syncReceiptFlags();
      showToast('Data telah berjaya dipulihkan kepada data asal Excel! 🔄', 'success', true);
    }
  }

  // ==================== Data bersama (Firebase) ====================
  // Terbuka: sesiapa yang membuka dashboard melihat dan boleh mengubah data yang sama.
  const CLOUD_URL = 'https://dashboard-kahwin-default-rtdb.asia-southeast1.firebasedatabase.app';
  const DEVICE_KEY = 'wedding_device_id';
  let syncTimer = null;
  let isSyncing = false;
  const deviceId = (() => {
    let id = '';
    try { id = localStorage.getItem(DEVICE_KEY) || ''; } catch (e) {}
    if (!id) {
      id = Math.random().toString(36).slice(2, 10);
      try { localStorage.setItem(DEVICE_KEY, id); } catch (e) {}
    }
    return id;
  })();

  function formatTimeAgo(isoString) {
    if (!isoString) return 'Belum pernah';
    try {
      const diffMs = Date.now() - new Date(isoString).getTime();
      const diffMin = Math.floor(diffMs / 60000);
      if (diffMin < 1) return 'Baru tadi';
      if (diffMin < 60) return `${diffMin} min lepas`;
      const diffHrs = Math.floor(diffMin / 60);
      if (diffHrs < 24) return `${diffHrs} jam lepas`;
      return new Date(isoString).toLocaleDateString('ms-MY');
    } catch (e) {
      return 'Baru tadi';
    }
  }

  function updateShareUI(status = 'on') {
    const el = document.getElementById('save-state');
    if (!el) return;
    el.dataset.state = status;
    el.querySelector('span').textContent = { on: 'Tersimpan', syncing: 'Menyimpan', error: 'Luar talian', wait: 'Menunggu' }[status];
  }

  // Data pertama mesti datang daripada peranti yang memegang versi terkini Zuhair (lebih 20 item asal
  // sudah dikemaskan), bukan daripada peranti yang masih memaparkan data asal.
  function canSeed() {
    return appData.expenses.length <= INITIAL_WEDDING_DATA.expenses.length - 20;
  }

  // ==================== Segerak dua hala ====================
  // Setiap peranti menyimpan "base", iaitu versi terakhir yang disegerakkan. Perubahan kedua-dua
  // pihak dibandingkan dengan base dan digabung ikut item dan medan, jadi tiada yang ditimpa.
  const SYNC_META_KEY = 'wedding_public_base';
  const POLL_MS = 30000; // sandaran sahaja, perubahan biasanya tiba terus melalui aliran langsung
  let syncMeta = loadSyncMeta(); // { base, rev }
  let syncAgain = false;
  let renderPending = false;
  let pollTimer = null;
  let syncFails = 0;

  function loadSyncMeta() {
    try { return JSON.parse(localStorage.getItem(SYNC_META_KEY)) || null; } catch (e) { return null; }
  }
  function saveSyncMeta(meta) {
    syncMeta = meta;
    try {
      if (meta) localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
      else localStorage.removeItem(SYNC_META_KEY);
    } catch (e) {}
  }

  // Tanda resit bergantung pada fail dalam peranti, jadi tidak dihantar
  function forCloud(data) {
    const d = JSON.parse(JSON.stringify(data));
    (d.expenses || []).forEach(e => { delete e.hasReceipt; });
    return d;
  }
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  const same = (a, b) => a === b || stable(a) === stable(b);

  function mergeFields(b, l, r, prefer) {
    const out = {};
    new Set([...Object.keys(l), ...Object.keys(r)]).forEach(k => {
      const bv = b ? b[k] : undefined, lv = l[k], rv = r[k];
      const v = same(lv, rv) ? lv : same(lv, bv) ? rv : same(rv, bv) ? lv : (prefer === 'remote' ? rv : lv);
      if (v !== undefined) out[k] = v;
    });
    return out;
  }

  function mergeList(b, l, r, prefer) {
    const map = list => new Map((list || []).map(x => [x.id, x]));
    const B = map(b), L = map(l), R = map(r), kept = new Map();
    new Set([...L.keys(), ...R.keys()]).forEach(id => {
      const bi = B.get(id), li = L.get(id), ri = R.get(id);
      if (li && ri) kept.set(id, mergeFields(bi, li, ri, prefer));
      else if (!bi) kept.set(id, li || ri);              // baru ditambah
      else if (!same(li || ri, bi)) kept.set(id, li || ri); // satu padam, satu ubah: kekalkan
    });
    // Susunan: ikut pihak yang menyusun semula, kemudian selitkan item baharu pihak lain
    const inAll = id => B.has(id) && L.has(id) && R.has(id);
    const seq = list => (list || []).map(x => x.id).filter(inAll).join('|');
    const localMoved = seq(l) !== seq(b);
    const first = localMoved && !(prefer === 'remote' && seq(r) !== seq(b)) ? l : r;
    const second = first === l ? r : l;
    const order = (first || []).map(x => x.id).filter(id => kept.has(id));
    const placed = new Set(order);
    let prev = null;
    (second || []).forEach(x => {
      if (kept.has(x.id) && !placed.has(x.id)) {
        order.splice(prev === null ? 0 : order.indexOf(prev) + 1, 0, x.id);
        placed.add(x.id);
      }
      if (placed.has(x.id)) prev = x.id;
    });
    return order.map(id => kept.get(id));
  }

  function mergeData(b, l, r, prefer = 'local') {
    b = b || {};
    const special = ['expenses', 'guests', 'tugas', 'activity', 'groupOrder', 'segmen', 'susunan', 'katKawan'];
    const rest = o => Object.fromEntries(Object.entries(o).filter(([k]) => !special.includes(k)));
    const out = mergeFields(rest(b), rest(l), rest(r), prefer);
    out.expenses = mergeList(b.expenses, l.expenses, r.expenses, prefer);
    out.guests = mergeList(b.guests, l.guests, r.guests, prefer);
    if (l.tugas || r.tugas) {
      // Nama digabung satu per satu: dua orang boleh mengisi nama pada tugas yang sama serentak
      const by = o => new Map((o.tugas || []).map(t => [t.id, t.orang || []]));
      const B = by(b), L = by(l), R = by(r);
      out.tugas = mergeList(b.tugas, l.tugas, r.tugas, prefer).map(t => {
        const bo = B.get(t.id) || [], lo = L.get(t.id), ro = R.get(t.id);
        if (!lo || !ro || same(lo, ro)) return t;
        return { ...t, orang: [...new Set([...ro, ...lo])].filter(n => bo.includes(n) ? lo.includes(n) && ro.includes(n) : true) };
      });
    }
    if (l.katKawan || r.katKawan) out.katKawan = mergeFields(b.katKawan, l.katKawan || {}, r.katKawan || {}, prefer);
    if (l.susunan || r.susunan) out.susunan = mergeFields(b.susunan, l.susunan || {}, r.susunan || {}, prefer);
    if (l.segmen || r.segmen) out.segmen = mergeFields(b.segmen, l.segmen || {}, r.segmen || {}, prefer);
    if (l.groupOrder || r.groupOrder) out.groupOrder = mergeFields(b.groupOrder, l.groupOrder || {}, r.groupOrder || {}, prefer);
    const log = new Map([...(l.activity || []), ...(r.activity || [])].map(a => [a.id, a]));
    if (log.size) out.activity = [...log.values()].sort((x, y) => x.at < y.at ? 1 : x.at > y.at ? -1 : x.id < y.id ? 1 : -1).slice(0, 40);
    return out;
  }

  // --- Terima perubahan ---
  const syncBlocked = () => !!document.querySelector('.modal-overlay.active') || document.body.classList.contains('is-sorting');
  const typing = () => !!document.activeElement?.matches?.('main input, main select, main textarea') || !!document.querySelector('main details.more[open]');

  function applyRemote(merged) {
    const before = forCloud(appData);
    const flags = new Set(appData.expenses.filter(e => e.hasReceipt).map(e => e.id));
    const next = syncEvents(JSON.parse(JSON.stringify(merged)));
    next.expenses.forEach(e => { if (flags.has(e.id)) e.hasReceipt = true; });
    // Undo hanya membatalkan perubahan sendiri: masukkan perubahan pasangan ke dalam setiap titik undo
    const cloud = forCloud(next);
    [undoStack, redoStack].forEach(stack => stack.forEach(h => {
      const snap = JSON.parse(h.data);
      const m = mergeData(before, snap, cloud, 'local');
      const had = new Set(snap.expenses.filter(e => e.hasReceipt).map(e => e.id));
      m.expenses.forEach(e => { if (had.has(e.id)) e.hasReceipt = true; });
      h.data = JSON.stringify(m);
    }));
    const known = new Set((appData.activity || []).map(a => a.id));
    const news = (next.activity || []).filter(a => !known.has(a.id) && a.dev !== deviceId);
    appData = next;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
    renderPending = true;
    flushRender();
    return news;
  }

  function flushRender() {
    if (!renderPending || typing() || syncBlocked()) return;
    renderPending = false;
    const y = window.scrollY;
    renderMasterKPI();
    renderMilestoneTracker();
    window.renderTugas?.();
    if (currentTab === 'guests') renderGuestTable();
    else if (currentTab === 'charts') renderCharts();
    else if (!['receipts', 'rsvp', 'tugas'].includes(currentTab)) renderExpensesView();
    window.scrollTo({ top: y, behavior: 'instant' });
  }

  // --- Firebase ---
  const newRev = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  async function readRoom() {
    const res = await fetch(`${CLOUD_URL}/kahwin.json`, { cache: 'no-store' });
    if (!res.ok) { const e = new Error('baca'); e.status = res.status; throw e; }
    const json = await res.json();
    if (!json) return null;
    const data = JSON.parse(json.data);
    if (!Array.isArray(data.expenses) || !Array.isArray(data.guests)) throw new Error('data tidak lengkap');
    return { rev: json.rev, data: forCloud(syncEvents(data)) };
  }
  // Pangkalan data menolak simpanan jika "prev" bukan versi terkini. false = ada versi lebih baharu
  async function writeRoom(data, rev, prev) {
    const res = await fetch(`${CLOUD_URL}/kahwin.json?print=silent`, {
      method: 'PUT',
      body: JSON.stringify({ rev, prev: prev || '', at: new Date().toISOString(), data: JSON.stringify(data) })
    });
    if (res.ok) return true;
    if (res.status === 401 || res.status === 403) return false;
    const e = new Error('simpan');
    e.status = res.status;
    throw e;
  }
  // Salinan harian: keadaan sebelum perubahan pertama setiap hari. Tidak boleh ditimpa atau dipadam
  let backedUp = '';
  async function dailyCopy(data) {
    const n = new Date();
    const day = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    if (backedUp === day) return;
    backedUp = day;
    try {
      await fetch(`${CLOUD_URL}/salinan/${day}.json?print=silent`, { method: 'PUT', body: JSON.stringify({ at: { '.sv': 'timestamp' }, data: JSON.stringify(data) }) });
    } catch (e) { backedUp = ''; }
  }

  // --- Satu pusingan: baca jika ada versi baharu, gabung, hantar jika ada beza ---
  async function syncNow({ rev = null } = {}) {
    if (isSyncing) { syncAgain = true; return; }
    if (syncBlocked()) { missed = true; return; }
    if (rev && syncMeta && rev === syncMeta.rev) return;
    isSyncing = true;
    let news = [];
    try {
      let state = 'on';
      for (let i = 0; i < 6; i++) {
        const got = await readRoom();
        if (syncBlocked()) { missed = true; return; }
        if (syncMeta && applyGuestList(appData)) { localStorage.setItem(STORAGE_KEY, JSON.stringify(appData)); renderPending = true; flushRender(); }
        const mine = forCloud(appData);
        if (!got) {
          if (!canSeed()) { state = 'wait'; break; }
          const first = newRev();
          if (await writeRoom(mine, first, null)) { saveSyncMeta({ base: mine, rev: first }); break; }
          continue;
        }
        if (!syncMeta) {
          // Kali pertama peranti ini bersambung: guna data bersama, simpan data lama sebagai sandaran
          if (!same(got.data, mine)) {
            try { localStorage.setItem('wedding_before_share', JSON.stringify(mine)); } catch (e) {}
            applyRemote(got.data);
          }
          saveSyncMeta({ base: got.data, rev: got.rev });
          if (typeof SENARAI_TETAMU !== 'undefined' && got.data.senaraiTetamu !== SENARAI_TETAMU.versi) syncAgain = true;
          break;
        }
        const merged = mergeData(syncMeta.base, mine, got.data, 'local');
        if (!same(merged, mine)) news = news.concat(applyRemote(merged));
        saveSyncMeta({ base: got.data, rev: got.rev });
        if (same(merged, got.data)) break;
        updateShareUI('syncing');
        await dailyCopy(got.data);
        const next = newRev();
        if (await writeRoom(merged, next, got.rev)) {
          saveSyncMeta({ base: merged, rev: next });
          break;
        }
      }
      syncFails = 0;
      updateShareUI(state);
      if (news.length) showToast(`Kemas kini baharu: ${news[0].what}${news.length > 1 ? ` (dan ${news.length - 1} lagi)` : ''}`, 'info');
    } catch (err) {
      console.warn('Segerak gagal:', err);
      syncFails++;
      updateShareUI('error');
    } finally {
      isSyncing = false;
      if (syncAgain) { syncAgain = false; queueSync(); }
    }
  }

  function queueSync() {
    clearTimeout(syncTimer);
    if (syncMeta) updateShareUI('syncing');
    syncTimer = setTimeout(() => syncNow(), 500);
  }

  // Aliran langsung: Firebase memberitahu sebaik sahaja "rev" berubah
  let stream = null;
  function startStream() {
    if (stream) { stream.close(); stream = null; }
    if (!window.EventSource || document.visibilityState !== 'visible') return;
    stream = new EventSource(`${CLOUD_URL}/kahwin/rev.json`);
    stream.addEventListener('put', e => {
      try {
        const rev = JSON.parse(e.data).data;
        if (rev && !(syncMeta && rev === syncMeta.rev)) isSyncing ? (syncAgain = true) : syncNow({ rev });
      } catch (err) {}
    });
  }
  function schedulePoll() {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(async () => {
      flushRender();
      if (document.visibilityState === 'visible') {
        if (stream && stream.readyState === 2) startStream();
        const pending = syncMeta && !same(syncMeta.base, forCloud(appData));
        const live = stream && stream.readyState === 1;
        if (pending || !live || missed) { missed = false; await syncNow(); }
      }
      schedulePoll();
    }, syncFails ? 8000 : POLL_MS);
  }
  let missed = false; // perubahan tiba semasa borang terbuka

  function startSyncLoop() {
    const wake = () => {
      if (document.visibilityState === 'visible') { startStream(); syncNow(); }
      else if (stream) { stream.close(); stream = null; }
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    window.addEventListener('offline', () => { updateShareUI('error'); });
    document.addEventListener('focusout', () => setTimeout(flushRender, 150));
    // Selepas borang ditutup, ambil perubahan yang tertangguh
    new MutationObserver(() => { if (missed && !syncBlocked()) { missed = false; queueSync(); } flushRender(); })
      .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
    // Tab lain dalam browser yang sama
    window.addEventListener('storage', e => {
      if (e.key !== STORAGE_KEY && e.key !== SYNC_META_KEY) return;
      syncMeta = loadSyncMeta();
      try {
        const d = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (d && d.expenses && !same(d, appData)) { appData = d; renderPending = true; flushRender(); }
      } catch (err) {}
    });
    updateShareUI('syncing');
    startStream();
    syncNow();
    schedulePoll();
  }

  // --- Siapa ubah apa ---
  function logActivity(what) {
    const entry = { id: 'act_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), dev: deviceId, what: String(what).slice(0, 140), at: new Date().toISOString() };
    appData.activity = [entry, ...(appData.activity || [])].slice(0, 40);
  }
  function renderActivity() {
    const box = document.getElementById('recent');
    if (!box) return;
    const log = appData.activity || [];
    box.hidden = !log.length;
    if (!log.length) return;
    const line = a => `<b>${a.dev === deviceId ? 'Peranti ini' : 'Peranti lain'}</b> <span class="what">${escapeHtml(a.what)}</span> <time>${escapeHtml(formatTimeAgo(a.at))}</time>`;
    box.querySelector('summary').innerHTML = `<span class="lbl">🔔 Kemas kini terkini</span><span class="last">${line(log[0])}</span>`;
    box.querySelector('ul').innerHTML = log.slice(0, 15).map(a => `<li>${line(a)}</li>`).join('');
  }
  // ==================== Bar majlis yang ikut skrol ====================
  // Muncul apabila kad majlis (atau pilihan senarai tetamu) sudah terlepas ke atas skrin.
  function initJumpBar() {
    const bar = document.getElementById('jump');
    const row = document.getElementById('jump-row');
    const header = document.querySelector('.bar');
    const anchor = () => document.body.dataset.view === 'guests' ? document.getElementById('guest-tabs')
      : document.body.dataset.view === 'expenses' ? document.getElementById('milestone-steps-grid') : null;
    let key = '';
    const paint = () => {
      const guests = document.body.dataset.view === 'guests';
      const now = guests ? guestFilters.side : currentTab;
      if (key === guests + now) return;
      key = guests + now;
      const items = guests
        ? [['Perempuan', '💍', 'Nikah + Sanding'], ['Lelaki', '🏛️', 'Bertandang']]
        : [['all', '📋', 'Semua'], ['tunang', '🌸', 'Tunang'], ['nikah', '💍', 'Nikah + Sanding'], ['bertandang', '🏛️', 'Bertandang']];
      row.innerHTML = items.map(i => `<button type="button" data-go="${i[0]}" aria-pressed="${i[0] === now}"><span aria-hidden="true">${i[1]}</span>${i[2]}</button>`).join('');
    };
    const update = () => {
      const a = anchor();
      const on = !!a && a.getBoundingClientRect().bottom < header.offsetHeight + 4;
      if (on) paint();
      bar.classList.toggle('on', on);
      bar.inert = !on;
      document.body.classList.toggle('has-jump', on);
    };
    row.addEventListener('click', e => {
      const b = e.target.closest('[data-go]');
      if (!b) return;
      const guests = document.body.dataset.view === 'guests';
      if (guests) { guestFilters.side = b.dataset.go; guestFilters.seg = 'all'; renderGuestTable(); }
      else switchTab(b.dataset.go);
      paint();
      // Terus ke permulaan senarai majlis yang dipilih
      const list = document.querySelector('.tab-pane.active .list-head');
      const top = list.getBoundingClientRect().top + window.scrollY - header.offsetHeight - (innerWidth > 860 ? bar.offsetHeight : 0) - 4;
      window.scrollTo({ top, behavior: 'instant' });
      update();
      row.querySelector(`[data-go="${b.dataset.go}"]`)?.focus({ preventScroll: true });
    });
    document.getElementById('jump-top').addEventListener('click', () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }));
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    new MutationObserver(update).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
    update();
  }

  // ==================== Ambil versi baharu sendiri ====================
  // Safari dan ikon Home Screen boleh menyimpan paparan lama, jadi bandingkan versi dan muat semula jika perlu.
  function initAutoUpdate() {
    const pick = html => (html.match(/js\/app\.js\?v=([\d.]+)/) || [])[1];
    const mine = pick(document.querySelector('script[src*="js/app.js"]').getAttribute('src'));
    let last = 0;
    const check = async ev => {
      if (document.hidden || Date.now() - last < 60000) return;
      last = Date.now();
      try {
        const res = await fetch(location.pathname + '?semak=' + last, { cache: 'no-store' });
        if (!res.ok) return;
        const latest = pick(await res.text());
        if (!latest || latest === mine) return;
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
        if (syncBlocked() || typing || (window.laguMain && !ev)) { last = 0; return; } // jangan ganggu orang yang sedang menaip
        if (sessionStorage.getItem('wedding_update') === latest) return; // cuba sekali sahaja
        sessionStorage.setItem('wedding_update', latest);
        if (window.laguSenyap) sessionStorage.setItem('wedding_lagu', 'kekal');
        sessionStorage.setItem('wedding_pintu', 'terbuka'); // muat semula sendiri: jangan tutup langsir semula
        location.replace(location.pathname + '?v=' + latest);
      } catch (e) {}
    };
    document.addEventListener('visibilitychange', check);
    setInterval(() => check(), 5 * 60000); // semasa lagu main, tunggu dashboard dibuka semula
    check(true);
  }

  // ==================== Cetak seluruh dashboard ====================
  function buildPrint() {
    const root = document.getElementById('print-root');
    const e = escapeHtml;
    const cost = (list, side) => list.reduce((t, i) => { const a = amountsFor(i, side); t.budget += a.budget; t.paid += a.paid; t.due += a.unpaid; t.done += i.status === 'Selesai' ? 1 : 0; return t; }, { budget: 0, paid: 0, due: 0, done: 0 });
    const nums = t => `<td class="n">${formatNum(t.paid + t.due)}</td><td class="n">${formatNum(t.paid)}</td><td class="n">${formatNum(t.due)}</td>`;
    const heads = '<th class="n">Kos RM</th><th class="n">Dibayar RM</th><th class="n">Baki RM</th>';
    const all = cost(appData.expenses);
    const byEvent = EVENTS.map(ev => ({ ev, items: appData.expenses.filter(i => i.phase === ev.id) }));
    const parties = [['Lelaki', 'Pihak lelaki'], ['Perempuan', 'Pihak perempuan'], ['Kongsi', 'Kos bersama (sudah termasuk di atas)']];
    const partyOf = i => PARTY[i.pihak] ? i.pihak : 'Kongsi';

    const summary = `
      <h1>Aisyah &amp; Zuhair</h1>
      <p class="sub">Dashboard perkahwinan, dicetak ${new Date().toLocaleDateString('ms-MY', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <h2>Ringkasan ikut majlis</h2>
      <table><thead><tr><th>Majlis</th><th>Tarikh dan lokasi</th><th class="n">Item siap</th>${heads}</tr></thead><tbody>
        ${byEvent.map(({ ev, items }) => { const t = cost(items); return `<tr><td><b>${ev.title}</b></td><td>${ev.date}, ${ev.venue}</td><td class="n">${t.done}/${items.length}</td>${nums(t)}</tr>`; }).join('')}
      </tbody><tfoot><tr><td colspan="2">Jumlah</td><td class="n">${all.done}/${appData.expenses.length}</td>${nums(all)}</tr></tfoot></table>
      <h2>Ringkasan ikut pihak</h2>
      <table><thead><tr><th>Pihak</th><th class="n">Item siap</th>${heads}</tr></thead><tbody>
        ${parties.map(([k, label]) => { const list = appData.expenses.filter(i => inParty(i, k)), t = cost(list, k); return `<tr><td><b>${label}</b></td><td class="n">${t.done}/${list.length}</td>${nums(t)}</tr>`; }).join('')}
      </tbody></table>`;

    const expenses = byEvent.map(({ ev, items }) => {
      const groups = new Map();
      items.forEach(i => { const t = i.groupTitle || 'Lain-lain Persiapan'; if (!groups.has(t)) groups.set(t, []); groups.get(t).push(i); });
      const rows = [...groups].sort((a, b) => getGroupOrderScore(a[0], ev.id) - getGroupOrderScore(b[0], ev.id)).map(([title, list]) => {
        const t = cost(list);
        return `<tbody><tr class="g"><td colspan="3">${e(cleanTitle(title))}</td>${nums(t)}<td>${t.done}/${list.length} siap</td></tr>` + list.map(i => {
          const a = getItemAmounts(i);
          return `<tr><td class="box">${a.isPaid ? '☑' : '☐'}</td><td>${e(i.description)}${i.notes ? `<small>${e(i.notes)}</small>` : ''}</td><td>${PARTY[partyOf(i)].label}${isShared(i) ? ['Lelaki', 'Perempuan'].map(w => `<small>${w} ${formatPct(sidePct(i, w))}${a.val ? ' = ' + formatNum(splitShare(i, a.val)[w]) + (halfPaid(i, w) ? ', selesai' : sidePaid(i, w, a.val) > 0 ? ', dah ' + formatNum(sidePaid(i, w, a.val)) : '') : ''}</small>`).join('') : ''}</td><td class="n">${a.val ? formatNum(a.val) : '-'}</td><td class="n">${a.paid ? formatNum(a.paid) : '-'}</td><td class="n">${a.unpaid ? formatNum(a.unpaid) : '-'}</td><td>${a.isPaid ? 'Selesai' : i.status === 'Deposit' ? 'Deposit' : 'Belum'}</td></tr>`;
        }).join('') + '</tbody>';
      }).join('');
      return `<section><h2>Belanja: ${ev.title}</h2><p class="sub">${ev.date}, ${ev.venue}</p>
        <table class="exp"><thead><tr><th></th><th>Perkara</th><th>Pihak</th>${heads}<th>Status</th></tr></thead>${rows}</table></section>`;
    }).join('');

    const guests = [['Perempuan', 'Nikah + Sanding', 'belah perempuan'], ['Lelaki', 'Bertandang', 'belah lelaki']].map(([side, title, who]) => {
      const list = appData.guests.filter(g => g.side === side);
      const pax = list.reduce((n, g) => n + (Number(g.pax) || 0), 0);
      const kunciS = gr => {
        const x = susunOf(side, gr.name, gr.seg), k = kats().findIndex(q => q.id === x.kat), n = v => String(v).padStart(4, '0');
        return n(k < 0 ? 99 : k) + n(dudukan(giliran(side, gr.seg, 'k', x.kat), x.induk ? 'i|' + x.induk : 'g|' + gr.key)) + (x.induk || gr.name) + (x.induk ? n(dudukan(giliran(side, gr.seg, 'i', x.induk), 'g|' + gr.key)) : '');
      };
      const urut = gr => segList(side).findIndex(x => x.id === gr.seg);
      return `<section><h2>Tetamu: ${title}</h2><p class="sub">Jemputan ${who}, ${list.length} jemputan, ${pax} pax</p>
        <table class="gst"><thead><tr><th class="n">Bil</th><th>Nama</th><th class="n">Pax</th><th>Kad</th><th>Kehadiran</th></tr></thead>
        ${guestGroups(list).sort((a, b) => urut(a) - urut(b) || kunciS(a).localeCompare(kunciS(b), 'ms') || b.pax - a.pax || a.name.localeCompare(b.name, 'ms')).map(gr => `<tbody><tr class="g"><td></td><td>${e(segList(side)[urut(gr)].nama)}: ${(x => x.induk && x.induk !== gr.name ? e(x.induk) + ', ' : '')(susunOf(side, gr.name, gr.seg))}${e(gr.name)}, ${gr.list.length} jemputan</td><td class="n">${gr.pax}</td><td>${gr.sent}/${gr.list.length} dihantar</td><td>${gr.yes ? gr.yes + ' hadir' : ''}</td></tr>${[...gr.list].sort((a, b) => !cabangOf(a) - !cabangOf(b) || cabangOf(a).localeCompare(cabangOf(b), 'ms')).map((g, k) => `<tr><td class="n">${k + 1}</td><td>${e(g.nama)}${cabangOf(g) ? `<small>${e(cabangOf(g))}</small>` : ''}${g.notes ? `<small>${e(g.notes)}</small>` : ''}</td><td class="n">${e(g.pax)}</td><td>${guestSent(g) ? 'Sudah hantar' : 'Belum hantar'}</td><td>${{ 'Akan Hadir': 'Sah hadir', 'Tidak Hadir': 'Tidak hadir', 'Hadir': 'Hadir' }[g.attendance] || 'Belum pasti'}</td></tr>`).join('')}</tbody>`).join('')}
        </table></section>`;
    }).join('');

    const kerja = new Map();
    (appData.tugas || []).forEach(t => { const k = t.bahagian || 'Lain-lain'; if (!kerja.has(k)) kerja.set(k, []); kerja.get(k).push(t); });
    const tugas = !kerja.size ? '' : `<section><h2>Agihan tugas: Nikah + Sanding</h2><p class="sub">Belah perempuan, ${appData.tugas.length} tugas</p>
        <table class="exp"><thead><tr><th></th><th>Tugas</th><th>Nama</th><th>Masa</th></tr></thead>
        ${[...kerja].map(([k, list]) => `<tbody><tr class="g"><td colspan="4">${e(k)}</td></tr>${list.map(t => `<tr><td class="box">${t.siap ? '☑' : '☐'}</td><td>${e(t.kerja)}${t.nota ? `<small>${e(t.nota)}</small>` : ''}</td><td>${e((t.orang || []).join(', '))}</td><td>${e(t.masa)}</td></tr>`).join('')}</tbody>`).join('')}</table></section>`;

    root.innerHTML = summary + expenses + guests + tugas;
  }

  function printAll() {
    buildPrint();
    window.print();
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // --- Attach Event Listeners ---
  function initEvents() {
    document.querySelectorAll('.nav-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        switchTab(btn.dataset.tab);
      });
    });

    document.querySelectorAll('.modal-close, .modal-cancel').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const modal = e.target.closest('.modal-overlay');
        if (modal) modal.classList.remove('active');
      });
    });

    document.querySelectorAll('.modal-overlay').forEach(modal => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.remove('active');
      });
    });

    const expForm = document.getElementById('expense-form');
    ['input', 'change'].forEach(t => expForm.addEventListener(t, updateSplitPreview));
    expForm.addEventListener('input', linkPaidField);
    if (expForm) expForm.addEventListener('submit', handleSaveExpense);

    const gstForm = document.getElementById('guest-form');
    if (gstForm) gstForm.addEventListener('submit', handleSaveGuest);

    const uploadReceiptForm = document.getElementById('upload-receipt-form');
    if (uploadReceiptForm) uploadReceiptForm.addEventListener('submit', handleUploadReceiptFormSubmit);

    // Direct Receipt Upload File Input (triggered from table row '+ Resit' button)
    const directReceiptInput = document.getElementById('receipt-upload-input');
    if (directReceiptInput) {
      directReceiptInput.addEventListener('change', async (e) => {
        if (!e.target.files || !e.target.files[0] || !pendingReceiptExpenseId) return;

        const file = e.target.files[0];
        const targetExp = appData.expenses.find(item => item.id === pendingReceiptExpenseId);
        if (!targetExp) return;

        const reader = new FileReader();
        reader.onload = async function(evt) {
          const receiptRecord = {
            id: targetExp.id,
            expenseId: targetExp.id,
            expenseDesc: targetExp.description,
            phase: targetExp.phaseTitle || targetExp.phase,
            amount: targetExp.actual > 0 ? targetExp.actual : targetExp.budget,
            fileName: file.name,
            fileType: file.type,
            fileSize: file.size,
            fileData: evt.target.result,
            notes: targetExp.notes || '',
            uploadDate: new Date().toLocaleString('ms-MY')
          };

          await dbSaveReceipt(receiptRecord);
          targetExp.hasReceipt = true;
          saveData();
          await syncReceiptFlags();
          renderExpensesView();
          showToast(`Resit untuk "${targetExp.description}" berjaya disimpan! 🧾`, 'success');
          pendingReceiptExpenseId = null;
        };
        reader.readAsDataURL(file);
      });
    }

    const gstSearch = document.getElementById('guest-search-input');
    if (gstSearch) {
      gstSearch.addEventListener('input', (e) => {
        guestFilters.search = e.target.value.trim();
        renderGuestTable();
      });
    }

    document.querySelectorAll('#guest-tabs button').forEach(b => b.addEventListener('click', () => {
      guestFilters.side = b.dataset.side;
      guestFilters.seg = 'all';
      renderGuestTable();
    }));

    document.getElementById('guest-panel').addEventListener('click', handleGuestGroupClick);
    document.getElementById('guest-open-btn').addEventListener('click', toggleAllGuestGroups);
    document.getElementById('modal-gst-urus').addEventListener('click', () => bukaUrusSegmen(document.getElementById('modal-gst-side').value, true));
    el('guest-kat').addEventListener('click', e => { const b = e.target.closest('[data-kat]'); if (!b) return; guestFilters.kat = b.dataset.kat; renderGuestTable(); document.querySelector(`#guest-kat [data-kat="${b.dataset.kat}"]`)?.focus({ preventScroll: true }); });
    el('guest-susun-btn').addEventListener('click', () => bukaSusun(guestFilters.side));
    el('susun-form').addEventListener('submit', simpanSusunan);
    el('susun-tambah').addEventListener('click', () => tambahKumpulan());
    el('susun-tempat').addEventListener('click', urusTempat);
    el('susun-kat').addEventListener('click', urusKategori);
    el('susun-rows').addEventListener('click', e => {
      const b = e.target.closest('[data-susbuang]');
      if (!b) return;
      const i = Number(b.closest('[data-i]').dataset.i), x = susunDraf.rows[i];
      if (x.baru) susunDraf.rows.splice(i, 1); else x.buang = !x.buang;
      lukisSusun();
    });
    el('senarai-form').addEventListener('submit', simpanSenarai);
    el('senarai-tambah').addEventListener('click', () => { senarai.rows.push({ id: '', nama: '', n: 0, baru: true }); lukisSenarai(); el('senarai-rows').querySelector('li:last-child input').focus(); });
    el('senarai-rows').addEventListener('input', e => { senarai.rows[e.target.closest('li').dataset.i].nama = e.target.value; });
    el('senarai-rows').addEventListener('click', e => {
      if (!e.target.closest('[data-buang]')) return;
      const i = Number(e.target.closest('li').dataset.i), x = senarai.rows[i];
      if (x.baru) senarai.rows.splice(i, 1); else x.buang = !x.buang;
      lukisSenarai();
    });
    el('gst-urus-kump').addEventListener('click', () => bukaSusun(borangSide(), null, el('modal-gst-seg').value, borangKat === '*' ? '' : borangKat));
    el('gst-urus-label').addEventListener('click', () => {
      const now = borangCabang();
      urusLabel(borangSide(), borangGroup(), true, (rows, tukar) => { const baru = rows.filter(x => x.baru && !x.buang).pop(); fillCabang(baru ? baru.nama : tukar.has(now) ? tukar.get(now) : now); });
    });
    el('susun-rows').addEventListener('input', e => {
      const f = e.target.dataset.f, i = e.target.closest('[data-i]')?.dataset.i;
      if (!f) return;
      const x = susunDraf.rows[i];
      if (e.target.value === '__kat') {
        const nama = (prompt('Nama kategori baharu, contoh: Jiran') || '').trim(), d = susunDraf;
        if (nama) {
          let k = d.kats.find(q => q.nama.toLowerCase() === nama.toLowerCase());
          if (!k) { k = { id: 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), nama, icon: '📌' }; d.kats.push(k); d.katUbah = true; }
          x.kat = k.id;
        }
        lukisSusun();
        document.querySelector(`#susun-rows [data-i="${i}"] [data-f=kat]`)?.focus();
        return;
      }
      if (e.target.value !== '__baru') { x[f] = e.target.value; return; }
      const baru = (prompt('Nama tempat baharu, contoh: UiTM') || '').trim();
      if (baru) { x.induk = [...senaraiInduk(susunDraf.side), ...susunDraf.baru].find(n => n.toLowerCase() === baru.toLowerCase()) || baru; susunDraf.baru.push(x.induk); }
      lukisSusun();
      document.querySelector(`#susun-rows [data-i="${i}"] [data-f=induk]`)?.focus();
    });
    el('guest-panel').addEventListener('click', e => {
      const b = e.target.closest('[data-induk]');
      if (!b) return;
      const id = b.dataset.induk, top = b.getBoundingClientRect().top;
      openInduk.has(id) ? openInduk.delete(id) : openInduk.add(id);
      renderGuestTable();
      const now = [...document.querySelectorAll('[data-induk]')].find(n => n.dataset.induk === id);
      if (now) { scrollBy({ top: now.getBoundingClientRect().top - top, behavior: 'instant' }); now.focus({ preventScroll: true }); }
    });
    document.getElementById('segmen-form').addEventListener('submit', simpanSegmen);
    document.getElementById('segmen-tambah').addEventListener('click', () => { tambahDraf(); document.querySelector('#segmen-rows li:last-child input').focus(); });
    const segRows = document.getElementById('segmen-rows');
    segRows.addEventListener('input', e => { const f = e.target.dataset.f; if (f) draf.rows.find(x => x.id === e.target.closest('li').dataset.id)[f] = e.target.value; });
    segRows.addEventListener('click', e => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const id = b.closest('li').dataset.id, i = draf.rows.findIndex(x => x.id === id), x = draf.rows[i], a = b.dataset.a;
      if (a !== 'buang') { draf.rows.splice(i, 1); draf.rows.splice(i + (a === 'up' ? -1 : 1), 0, x); }
      else if (x.baru) draf.rows.splice(i, 1);
      else x.buang = !x.buang;
      lukisDraf();
      const li = [...segRows.children].find(n => n.dataset.id === id);
      (li?.querySelector(`[data-a=${a}]:not(:disabled)`) || li?.querySelector('[data-a]:not(:disabled)') || document.getElementById('segmen-tambah')).focus();
    });
    el('modal-gst-seg').addEventListener('change', () => fillGroup(''));
    el('gst-kat').addEventListener('click', e => {
      const b = e.target.closest('[data-kat]');
      if (!b) return;
      fillGroup('', b.dataset.kat);
      document.querySelector(`#gst-kat [data-kat="${b.dataset.kat}"]`)?.focus();
    });
    el('modal-gst-group').addEventListener('change', () => { groupBerubah(); if (!el('gst-baru').hidden) el('modal-gst-group-baru').focus(); });
    el('modal-gst-cabang').addEventListener('change', e => { const n = el('modal-gst-cabang-baru'); n.hidden = e.target.value !== BARU; if (!n.hidden) n.focus(); });
    el('gst-pindah').addEventListener('click', () => { kunciTempat(false); el('modal-gst-group').focus(); });
    document.querySelectorAll('[data-pax]').forEach(b => b.addEventListener('click', () => { const p = el('modal-gst-pax'); p.value = Math.min(500, Math.max(1, (parseInt(p.value) || 1) + Number(b.dataset.pax))); }));
    document.getElementById('guest-seg').addEventListener('click', e => { const b = e.target.closest('[data-seg]'); if (b) pilihSegmen(b.dataset.seg); else if (e.target.closest('[data-urus]')) bukaUrusSegmen(guestFilters.side); });
    document.getElementById('guest-panel').addEventListener('change', e => {
      if (!labelNow || !e.target.matches('.cb input[type=checkbox]')) return;
      labelNow.pilih[e.target.checked ? 'add' : 'delete'](e.target.value);
      kiraLabel();
    });
    document.getElementById('guest-panel').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'cb-baru') e.target.nextElementSibling.click(); });
    document.getElementById('guest-panel').addEventListener('click', e => {
      const add = e.target.closest('[data-segadd]');
      if (add) openAddGuestModal(add.dataset.kumpulan || '', add.dataset.segadd);
      else if (e.target.closest('[data-segall]')) { guestFilters.seg = 'all'; renderGuestTable(); }
    });
    document.getElementById('guest-sort').addEventListener('change', e => { guestFilters.sort = e.target.value; renderGuestTable(); });
    document.getElementById('guest-view-btn').addEventListener('click', () => { guestFilters.view = guestFilters.view === 'group' ? 'list' : 'group'; renderGuestTable(); });

    const gstKad = document.getElementById('guest-kad-filter');
    if (gstKad) {
      gstKad.addEventListener('change', (e) => {
        guestFilters.kad = e.target.value;
        renderGuestTable();
      });
    }

    const gstAtt = document.getElementById('guest-att-filter');
    if (gstAtt) {
      gstAtt.addEventListener('change', (e) => {
        guestFilters.attendance = e.target.value;
        renderGuestTable();
      });
    }

    document.addEventListener('click', (e) => {
      document.querySelectorAll('details.more[open]').forEach(d => {
        if (!d.contains(e.target) || e.target.closest('.menu button')) d.open = false;
      });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      document.querySelectorAll('details.more[open]').forEach(d => { d.open = false; });
      [...document.querySelectorAll('.modal-overlay.active')].pop()?.classList.remove('active');
    });

    initSorting();
    seretTetamu();
    initJumpBar();
    initSplit();
    initAutoUpdate();
    window.addEventListener('beforeprint', buildPrint);
    window.addEventListener('afterprint', () => { document.getElementById('print-root').innerHTML = ''; });

    // Undo / Redo Header Buttons
    const btnUndo = document.getElementById('btn-undo-header');
    if (btnUndo) {
      btnUndo.addEventListener('click', () => {
        undoLastAction();
      });
    }

    const btnRedo = document.getElementById('btn-redo-header');
    if (btnRedo) {
      btnRedo.addEventListener('click', () => {
        redoLastAction();
      });
    }

    // Keyboard Shortcuts: Cmd+Z / Ctrl+Z (Undo) and Cmd+Shift+Z / Ctrl+Y (Redo)
    window.addEventListener('keydown', (e) => {
      const isInput = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
      if (!isInput && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          e.preventDefault();
          redoLastAction();
        } else {
          e.preventDefault();
          undoLastAction();
        }
      } else if (!isInput && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redoLastAction();
      }
    });
  }

  async function init() {
    renderMasterKPI();
    renderMilestoneTracker();
    renderPhaseBanners();
    renderExpensesView();
    renderGuestTable();
    initEvents();
    updateUndoButtonState();
    await syncReceiptFlags();

    switchTab('all');

    startSyncLoop();
  }

  // --- Agihan tugas (paparan dalam js/tugas.js) ---
  function changeTugas(label, fn) {
    pushHistoryState(label);
    appData.tugas = fn(appData.tugas || []);
    saveData();
    window.renderTugas?.();
  }

  // Masukkan ramai tetamu sekali gus; id yang sudah ada dilangkau supaya tidak bertindih
  function addGuests(label, rows) {
    const ada = new Set(appData.guests.map(g => g.id)), baru = rows.filter(g => g.id && g.nama && !ada.has(g.id));
    if (!baru.length) return 0;
    pushHistoryState(label);
    appData.guests.push(...baru.map(g => ({ pax: 1, paxRaw: String(g.pax || 1), side: 'Lelaki', kad: 'Belum Hantar', attendance: 'Belum Pasti', notes: '', ...g })));
    saveData();
    renderGuestTable();
    return baru.length;
  }

  window.dashboardApp = {
    addGuests,
    getTugas: () => appData.tugas || [],
    changeTugas,
    showToast,
    openSplit,
    toggleHalfPaid,
    updateSplitPreview,
    switchTab,
    setPartyFilter,
    setCategoryFilter,
    clearExpenseFilters,
    expandAllGroups,
    toggleGroupCard,
    setViewMode,
    handleSearchChange,
    handleStatusFilterChange,
    quickToggleStatus,
    quickToggleKad,
    updateGuestAttendance,
    openAddExpenseModal,
    openAddExpenseModalWithGroup,
    openEditExpenseModal,
    handleSaveExpense,
    handleModalPhaseChange,
    handleModalGroupChange,
    deleteExpense,
    openAddGuestModal,
    openEditGuestModal,
    deleteGuest,
    exportDataJSON,
    exportDataCSV,
    resetToDefault,
    handleReceiptAction,
    triggerUploadReceipt,
    openReceiptModal,
    deleteReceiptForExpense,
    promptUploadGeneralReceipt,
    setExpenseStatus,
    setExpenseSort,
    printAll,
    moveExpenseItem,
    undoLastAction,
    redoLastAction
  };

  document.addEventListener('DOMContentLoaded', init);
})();
