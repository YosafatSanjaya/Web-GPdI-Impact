/* =====================================================================
   MODUL PENILAIAN LOMBA FOTO BAJU NUSANTARA (NATAL GPdI IMPACT)
   Terintegrasi dengan admin.html & /api/lomba
===================================================================== */

const API_URL_LOMBA = '/api/lomba';
const MAX_POSES_PER_TICKET = 2;

const lombaState = {
    hasAbsensiAccess: false,
    activeMainModule: 'absensi', // 'absensi' | 'lomba'
    activeSubTab: 'upload',      // 'upload' | 'nilai' | 'klasemen'
    role: null,                  // 'cameraman' | 'juri_1' | 'juri_2' | 'juri_3' | 'super_admin'
    roleLabel: '',
    juriId: null,                // 1 | 2 | 3 (untuk peran juri)
    superAdminJudgeSlot: 1,      // slot juri yang dipilih saat Super Admin menilai/inspeksi
    pin: '',
    adminPass: '',
    items: [],
    dataLoaded: false,
    filterGaleriUpload: 'Semua',
    filterJuriKategori: 'Semua',
    filterJuriStatus: 'Semua',
    klasemenSortMode: 'total',   // 'total' | 'avg'
    compressedImageDataUrl: '',
    compressedMeta: null,
    lightboxItemId: null,
    lightboxZoom: 1,
    activeNilaiItemId: null,
    activeKelolaAdminId: null,
    lookupTimer: null,
    lastLookupResults: []
};

// Escape HTML untuk mencegah XSS saat render teks dari database
function escHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatBytes(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function normalizeTicketKey(noTiket) {
    return String(noTiket || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function isSameTicketItem(item, noTiket, pendaftarId) {
    if (pendaftarId && item.pendaftar_id && Number(item.pendaftar_id) === Number(pendaftarId)) {
        return true;
    }
    const norm = normalizeTicketKey(noTiket);
    if (!norm) return false;
    return normalizeTicketKey(item.no_tiket) === norm;
}

function getPoseCountForTicket(noTiket, pendaftarId) {
    return lombaState.items.filter(item => isSameTicketItem(item, noTiket, pendaftarId)).length;
}

function recomputeLocalPoseNumbers() {
    const chrono = lombaState.items.slice().sort((a, b) => {
        const ta = new Date(a.created_at || 0).getTime();
        const tb = new Date(b.created_at || 0).getTime();
        if (ta !== tb) return ta - tb;
        return (Number(a.id) || 0) - (Number(b.id) || 0);
    });
    const groups = {};
    chrono.forEach(item => {
        const key = item.pendaftar_id ? `pid:${item.pendaftar_id}` : `tkt:${normalizeTicketKey(item.no_tiket)}`;
        if (!groups[key]) groups[key] = [];
        groups[key].push(item);
    });
    Object.values(groups).forEach(arr => {
        const total = arr.length;
        arr.forEach((item, idx) => {
            item.pose_ke = idx + 1;
            item.total_pose_tiket = total;
        });
    });
}

function sanitizeFilenameSegment(str) {
    return String(str || '')
        .replace(/[#()]/g, ' ')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48) || 'Peserta';
}

function buildDownloadFilename(item) {
    const tiketPart = sanitizeFilenameSegment(item.no_tiket || 'Tiket');
    const namaPart = sanitizeFilenameSegment(item.nama_peserta || 'Peserta');
    const poseNum = Number(item.pose_ke) || 1;
    let ext = 'jpg';
    const m = String(item.foto_url || '').match(/\.(jpg|jpeg|png|webp)(?:\?|$)/i);
    if (m) ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
    return `${tiketPart}_${namaPart}_Pose${poseNum}.${ext}`;
}

// Toggle show/hide password/PIN pada form login lomba & ganti peran
window.toggleInputPasswordVisibility = function (inputId, btnEl) {
    const inp = document.getElementById(inputId);
    if (!inp) return;
    const isPassword = inp.type === 'password';
    inp.type = isPassword ? 'text' : 'password';
    if (btnEl) {
        btnEl.classList.toggle('text-amber-400', isPassword);
        btnEl.classList.toggle('text-slate-400', !isPassword);
    }
};

// Direct download file gambar via fetch-blob agar tidak sekadar membuka tab baru
window.downloadFotoPeserta = async function (itemId, btnEl) {
    const item = lombaState.items.find(x => x.id === itemId);
    if (!item || !item.foto_url) return;

    const filename = buildDownloadFilename(item);
    const originalHtml = btnEl ? btnEl.innerHTML : null;
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerText = 'Mengunduh...';
    }

    try {
        const response = await fetch(item.foto_url, { mode: 'cors', cache: 'no-store' });
        if (!response.ok) throw new Error('Gagal mengunduh file dari storage.');
        const blob = await response.blob();
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
    } catch (err) {
        // Fallback jika CORS diblokir browser/jaringan: buka tautan dengan atribut download
        try {
            const link = document.createElement('a');
            link.href = item.foto_url;
            link.download = filename;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        } catch (fallbackErr) {
            alert('Gagal mengunduh foto: ' + (err.message || 'Gangguan koneksi.'));
        }
    } finally {
        if (btnEl && originalHtml !== null) {
            btnEl.disabled = false;
            btnEl.innerHTML = originalHtml;
        }
    }
};

window.downloadDariLightbox = function (btnEl) {
    if (lombaState.lightboxItemId) {
        downloadFotoPeserta(lombaState.lightboxItemId, btnEl);
    }
};

window.downloadDariModalNilai = function (btnEl) {
    if (lombaState.activeNilaiItemId) {
        downloadFotoPeserta(lombaState.activeNilaiItemId, btnEl);
    }
};

function getLombaAuthHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (lombaState.role) headers['x-lomba-role'] = lombaState.role;
    if (lombaState.pin) headers['x-lomba-pin'] = lombaState.pin;
    if (lombaState.adminPass) headers['x-admin-pass'] = lombaState.adminPass;
    return headers;
}

function getEffectiveJudgeId() {
    if (lombaState.juriId) return lombaState.juriId;
    if (lombaState.role === 'super_admin') return lombaState.superAdminJudgeSlot || 1;
    return null;
}

function getRoleBadgeStyle(role) {
    switch (role) {
        case 'cameraman':
            return 'bg-sky-500/15 border-sky-400/40 text-sky-300';
        case 'juri_1':
            return 'bg-amber-500/15 border-amber-400/40 text-amber-300';
        case 'juri_2':
            return 'bg-blue-500/15 border-blue-400/40 text-blue-300';
        case 'juri_3':
            return 'bg-purple-500/15 border-purple-400/40 text-purple-300';
        case 'super_admin':
            return 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300';
        default:
            return 'bg-slate-800 border-slate-700 text-slate-300';
    }
}

// Tutup modal dengan tombol Escape
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const lb = document.getElementById('modalLightboxFoto');
    if (lb && !lb.classList.contains('hidden')) {
        tutupLightboxFoto();
        return;
    }
    const mn = document.getElementById('modalNilaiFoto');
    if (mn && !mn.classList.contains('hidden')) {
        tutupModalNilaiFoto();
        return;
    }
    const me = document.getElementById('modalEditFoto');
    if (me && !me.classList.contains('hidden')) {
        tutupModalEditFoto();
        return;
    }
    const mg = document.getElementById('modalGantiPeran');
    if (mg && !mg.classList.contains('hidden')) {
        tutupModalGantiPeran();
        return;
    }
    const ma = document.getElementById('modalKelolaNilaiAdmin');
    if (ma && !ma.classList.contains('hidden')) {
        tutupModalKelolaNilaiAdmin();
    }
});

// =====================================================================
// 1. LOGIN SCREEN SWITCHER & AUTH PERAN
// =====================================================================
window.switchLoginMode = function (mode) {
    const btnAdmin = document.getElementById('btnModeLoginAdmin');
    const btnLomba = document.getElementById('btnModeLoginLomba');
    const formAdmin = document.getElementById('formLoginAdmin');
    const formLomba = document.getElementById('formLoginLomba');
    const subtitle = document.getElementById('loginSubtitleText');

    const activeCls = 'gold-gradient-btn py-2.5 px-3 rounded-lg text-[11px] font-extrabold uppercase tracking-wider shadow';
    const inactiveCls = 'text-slate-400 hover:text-white py-2.5 px-3 rounded-lg text-[11px] font-bold uppercase tracking-wider';

    if (mode === 'lomba') {
        btnLomba.className = activeCls;
        btnAdmin.className = inactiveCls;
        formAdmin.classList.add('hidden');
        formLomba.classList.remove('hidden');
        if (subtitle) subtitle.innerText = 'Pilih peran Cameraman, Juri 1-3, atau Super Admin untuk Lomba Foto Nusantara.';
        const pinInput = document.getElementById('inputPinLombaLogin');
        if (pinInput) pinInput.focus();
    } else {
        btnAdmin.className = activeCls;
        btnLomba.className = inactiveCls;
        formLomba.classList.add('hidden');
        formAdmin.classList.remove('hidden');
        if (subtitle) subtitle.innerText = 'Masukkan kata sandi otorisasi untuk membuka absensi jemaat.';
        const passInput = document.getElementById('inputPassAdmin');
        if (passInput) passInput.focus();
    }
};

// Dipanggil otomatis oleh admin.js saat login utama berhasil
window.onSuperAdminLoggedIn = function (adminPass) {
    lombaState.hasAbsensiAccess = true;
    lombaState.role = 'super_admin';
    lombaState.roleLabel = 'Super Admin';
    lombaState.juriId = null;
    lombaState.adminPass = adminPass;
    lombaState.pin = '';
    lombaState.dataLoaded = false;

    const btnAbsensi = document.getElementById('mainNavAbsensi');
    if (btnAbsensi) btnAbsensi.classList.remove('hidden');

    applyRolePermissionsUI();
    switchMainModule('absensi');
};

// Dipanggil saat Lock / Keluar Admin
window.resetLombaSession = function () {
    lombaState.hasAbsensiAccess = false;
    lombaState.role = null;
    lombaState.roleLabel = '';
    lombaState.juriId = null;
    lombaState.pin = '';
    lombaState.adminPass = '';
    lombaState.items = [];
    lombaState.dataLoaded = false;
    lombaState.compressedImageDataUrl = '';
    lombaState.compressedMeta = null;

    const pinInput = document.getElementById('inputPinLombaLogin');
    if (pinInput) pinInput.value = '';
};

window.submitLoginLomba = async function (e) {
    e.preventDefault();
    const roleEl = document.getElementById('selectRoleLombaLogin');
    const pinEl = document.getElementById('inputPinLombaLogin');
    const errEl = document.getElementById('loginLombaErrorMsg');
    const btn = document.getElementById('btnSubmitLoginLomba');
    const card = document.getElementById('loginCard');

    const role = roleEl ? roleEl.value : '';
    const pin = pinEl ? pinEl.value.trim() : '';
    if (!role || !pin) return;

    errEl.classList.add('hidden');
    card.classList.remove('shake');
    btn.disabled = true;
    btn.innerText = 'Memverifikasi PIN...';

    try {
        const resp = await fetch(`${API_URL_LOMBA}?action=verifyRole`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'verifyRole', role, pin })
        });
        const data = await resp.json();

        if (data.status === 'success') {
            lombaState.hasAbsensiAccess = false;
            lombaState.role = data.role;
            lombaState.roleLabel = data.label;
            lombaState.juriId = data.juriId;
            lombaState.pin = pin;
            lombaState.adminPass = '';
            lombaState.dataLoaded = false;

            document.getElementById('admin-login-screen').classList.add('hidden');
            document.getElementById('admin-dashboard').classList.remove('hidden');

            const headerBanner = document.getElementById('headerBannerPanitia');
            if (headerBanner && headerBanner.dataset.src && !headerBanner.getAttribute('src')) {
                headerBanner.src = headerBanner.dataset.src;
            }

            // Sembunyikan tab Absensi jika masuk lewat PIN Lomba (bukan password Usher)
            const btnAbsensi = document.getElementById('mainNavAbsensi');
            if (btnAbsensi) btnAbsensi.classList.add('hidden');

            applyRolePermissionsUI();
            switchMainModule('lomba');
        } else {
            errEl.innerText = data.message || 'PIN tidak sesuai.';
            errEl.classList.remove('hidden');
            card.classList.add('shake');
            pinEl.value = '';
            pinEl.focus();
        }
    } catch (err) {
        errEl.innerText = 'Gagal terhubung ke server.';
        errEl.classList.remove('hidden');
    } finally {
        btn.disabled = false;
        btn.innerText = 'Masuk Lomba Foto Nusantara';
    }
};

// =====================================================================
// 2. NAVIGASI MODUL UTAMA & SUB-TAB LOMBA FOTO
// =====================================================================
window.switchMainModule = function (moduleName) {
    if (moduleName === 'absensi' && !lombaState.hasAbsensiAccess) {
        moduleName = 'lomba';
    }
    lombaState.activeMainModule = moduleName;

    const btnAbsensi = document.getElementById('mainNavAbsensi');
    const btnLomba = document.getElementById('mainNavLomba');
    const panelAbsensi = document.getElementById('panelAbsensiNatal');
    const panelLomba = document.getElementById('panelLombaFoto');
    const toolbarAbsensi = document.getElementById('absensiHeaderToolbar');
    const toolbarLomba = document.getElementById('lombaHeaderToolbar');
    const tag = document.getElementById('headerModuleTag');
    const title = document.getElementById('headerModuleTitle');
    const sub = document.getElementById('headerModuleSubtitle');

    const activeNav = 'gold-gradient-btn px-4 py-2.5 rounded-lg font-extrabold text-xs tracking-wide shadow inline-flex items-center gap-1.5';
    const inactiveNav = 'hover:bg-slate-800/60 text-slate-300 px-4 py-2.5 rounded-lg font-bold text-xs tracking-wide inline-flex items-center gap-1.5';

    if (moduleName === 'lomba') {
        if (btnLomba) btnLomba.className = activeNav;
        if (btnAbsensi) btnAbsensi.className = inactiveNav;
        if (panelAbsensi) panelAbsensi.classList.add('hidden');
        if (panelLomba) panelLomba.classList.remove('hidden');
        if (toolbarAbsensi) toolbarAbsensi.classList.add('hidden');
        if (toolbarLomba) toolbarLomba.classList.remove('hidden');
        if (tag) tag.innerText = 'Lomba Foto Baju Nusantara';
        if (title) title.innerText = 'Penilaian Lomba Foto';
        if (sub) sub.innerText = 'Perayaan Natal GPdI Impact 2026 • Kategori Perorangan & Kelompok';

        applyRolePermissionsUI();
        if (!lombaState.dataLoaded) {
            loadLombaData();
        } else {
            renderAllLombaViews();
        }
    } else {
        if (btnAbsensi) btnAbsensi.className = activeNav;
        if (btnLomba) btnLomba.className = inactiveNav;
        if (panelLomba) panelLomba.classList.add('hidden');
        if (panelAbsensi) panelAbsensi.classList.remove('hidden');
        if (toolbarLomba) toolbarLomba.classList.add('hidden');
        if (toolbarAbsensi) toolbarAbsensi.classList.remove('hidden');
        if (tag) tag.innerText = 'Live Attendance System';
        if (title) title.innerText = 'Dashboard Kehadiran';
        if (sub) sub.innerText = 'Perayaan Natal GPdI Impact 2026';
    }
};

function applyRolePermissionsUI() {
    const role = lombaState.role;
    const isCameraman = role === 'cameraman';
    const isJudge = role === 'juri_1' || role === 'juri_2' || role === 'juri_3';
    const isSuperAdmin = role === 'super_admin';

    // Update badge peran aktif di header
    const badge = document.getElementById('lombaRoleBadge');
    if (badge) {
        badge.innerText = lombaState.roleLabel || 'Belum Login';
        badge.className = `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-extrabold uppercase tracking-wider ${getRoleBadgeStyle(role)}`;
    }

    // Atur visibilitas Sub-Tab sesuai peran
    const btnUpload = document.getElementById('subTabBtnUpload');
    const btnNilai = document.getElementById('subTabBtnNilai');
    const btnKlasemen = document.getElementById('subTabBtnKlasemen');
    const formUploadWrap = document.getElementById('cardUploadFormWrapper');
    const galeriWrap = document.getElementById('cardGaleriUploadWrapper');
    const saJudgeSel = document.getElementById('superAdminJudgeSelector');
    const btnExport = document.getElementById('btnExportCsvLomba');

    if (btnUpload) btnUpload.classList.toggle('hidden', isJudge);
    if (btnNilai) btnNilai.classList.toggle('hidden', isCameraman);
    if (btnKlasemen) btnKlasemen.classList.remove('hidden');

    if (formUploadWrap && galeriWrap) {
        const canUpload = isCameraman || isSuperAdmin;
        formUploadWrap.classList.toggle('hidden', !canUpload);
        galeriWrap.className = canUpload ? 'lg:col-span-7 space-y-4' : 'lg:col-span-12 space-y-4';
    }

    if (saJudgeSel) saJudgeSel.classList.toggle('hidden', !isSuperAdmin);
    if (btnExport) btnExport.classList.toggle('hidden', !isSuperAdmin);

    document.querySelectorAll('.super-admin-only-col').forEach(el => {
        el.classList.toggle('hidden', !isSuperAdmin);
    });

    // Tentukan default sub-tab yang cocok dengan peran
    if (isCameraman && lombaState.activeSubTab === 'nilai') {
        lombaState.activeSubTab = 'upload';
    } else if (isJudge && lombaState.activeSubTab === 'upload') {
        lombaState.activeSubTab = 'nilai';
    } else if (!lombaState.dataLoaded) {
        if (isCameraman) lombaState.activeSubTab = 'upload';
        else if (isJudge) lombaState.activeSubTab = 'nilai';
        else lombaState.activeSubTab = 'klasemen';
    }

    switchLombaSubTab(lombaState.activeSubTab);
}

window.switchLombaSubTab = function (subTab) {
    lombaState.activeSubTab = subTab;
    const activeCls = 'gold-gradient-btn px-4 py-2.5 rounded-xl text-xs font-extrabold uppercase tracking-wider shadow';
    const inactiveCls = 'text-slate-300 hover:bg-slate-800/70 px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider';

    const tabs = [
        { key: 'upload', btn: 'subTabBtnUpload', sec: 'lombaSectionUpload' },
        { key: 'nilai', btn: 'subTabBtnNilai', sec: 'lombaSectionNilai' },
        { key: 'klasemen', btn: 'subTabBtnKlasemen', sec: 'lombaSectionKlasemen' }
    ];

    tabs.forEach(t => {
        const btnEl = document.getElementById(t.btn);
        const secEl = document.getElementById(t.sec);
        if (btnEl && !btnEl.classList.contains('hidden')) {
            btnEl.className = t.key === subTab ? activeCls : inactiveCls;
        }
        if (secEl) {
            secEl.classList.toggle('hidden', t.key !== subTab);
        }
    });

    renderAllLombaViews();
};

// =====================================================================
// 3. GANTI PERAN / PIN DI DALAM DASHBOARD
// =====================================================================
window.bukaModalGantiPeran = function () {
    const modal = document.getElementById('modalGantiPeran');
    const err = document.getElementById('gantiPeranErrorMsg');
    const pinEl = document.getElementById('inputPinGantiPeran');
    const selEl = document.getElementById('selectGantiPeran');

    if (err) err.classList.add('hidden');
    if (pinEl) pinEl.value = '';
    if (selEl && lombaState.role) selEl.value = lombaState.role;

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    if (pinEl) setTimeout(() => pinEl.focus(), 50);
};

window.tutupModalGantiPeran = function () {
    const modal = document.getElementById('modalGantiPeran');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
};

window.submitGantiPeran = async function (e) {
    e.preventDefault();
    const role = document.getElementById('selectGantiPeran').value;
    const pin = document.getElementById('inputPinGantiPeran').value.trim();
    const err = document.getElementById('gantiPeranErrorMsg');
    const btn = document.getElementById('btnSubmitGantiPeran');

    err.classList.add('hidden');
    btn.disabled = true;
    btn.innerText = 'Memverifikasi...';

    try {
        const resp = await fetch(`${API_URL_LOMBA}?action=verifyRole`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'verifyRole', role, pin })
        });
        const data = await resp.json();

        if (data.status === 'success') {
            lombaState.role = data.role;
            lombaState.roleLabel = data.label;
            lombaState.juriId = data.juriId;
            lombaState.pin = pin;
            if (data.role !== 'super_admin') {
                // Jangan timpa sesi peran juri/cameraman dengan adminPass saat request API lomba
                lombaState.adminPass = '';
            }
            lombaState.dataLoaded = false;

            tutupModalGantiPeran();
            applyRolePermissionsUI();
            loadLombaData();
        } else {
            err.innerText = data.message || 'PIN tidak sesuai.';
            err.classList.remove('hidden');
        }
    } catch (ex) {
        err.innerText = 'Gagal terhubung ke server.';
        err.classList.remove('hidden');
    } finally {
        btn.disabled = false;
        btn.innerText = 'Aktifkan Peran';
    }
};

// =====================================================================
// 4. FETCH DATA UTAMA DARI /api/lomba
// =====================================================================
window.loadLombaData = async function () {
    const btnRefresh = document.getElementById('btnRefreshLomba');
    const alertBanner = document.getElementById('lombaAlertBanner');
    if (alertBanner) alertBanner.classList.add('hidden');

    if (btnRefresh) {
        btnRefresh.disabled = true;
        btnRefresh.innerText = 'Sinkronisasi...';
    }

    try {
        const resp = await fetch(`${API_URL_LOMBA}?action=getData`, {
            method: 'GET',
            headers: getLombaAuthHeaders()
        });
        const data = await resp.json();

        if (data.status === 'success') {
            lombaState.items = Array.isArray(data.items) ? data.items : [];
            recomputeLocalPoseNumbers();
            lombaState.dataLoaded = true;
            renderAllLombaViews();
            updateKuotaPoseUI();
        } else {
            if (alertBanner) {
                alertBanner.innerText = data.message || 'Gagal memuat data Lomba Foto.';
                alertBanner.classList.remove('hidden');
            }
        }
    } catch (err) {
        if (alertBanner) {
            alertBanner.innerText = 'Gangguan koneksi saat memuat data Lomba Foto.';
            alertBanner.classList.remove('hidden');
        }
    } finally {
        if (btnRefresh) {
            btnRefresh.disabled = false;
            btnRefresh.innerText = 'Refresh Lomba';
        }
    }
};

function renderAllLombaViews() {
    renderLombaKPI();
    renderGaleriUpload();
    renderGaleriJuri();
    renderKlasemen();
}

function getSortedByCategory(kategori) {
    const filtered = lombaState.items.filter(x => x.kategori === kategori);
    return filtered.slice().sort((a, b) => {
        const scoreA = lombaState.klasemenSortMode === 'avg' ? (a.rata_rata_juri || 0) : (a.akumulasi_total || 0);
        const scoreB = lombaState.klasemenSortMode === 'avg' ? (b.rata_rata_juri || 0) : (b.akumulasi_total || 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        // Tie-breaker 1: Nilai Kostum (Nilai Utama)
        if ((b.total_kostum || 0) !== (a.total_kostum || 0)) return (b.total_kostum || 0) - (a.total_kostum || 0);
        // Tie-breaker 2: Akumulasi total
        if ((b.akumulasi_total || 0) !== (a.akumulasi_total || 0)) return (b.akumulasi_total || 0) - (a.akumulasi_total || 0);
        // Tie-breaker 3: Waktu upload lebih awal
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });
}

function renderLombaKPI() {
    const items = lombaState.items;
    const total = items.length;
    const perorangan = items.filter(x => x.kategori === 'Perorangan').length;
    const kelompok = items.filter(x => x.kategori === 'Kelompok').length;
    const complete3 = items.filter(x => (x.jumlah_juri_menilai || 0) >= 3).length;

    const elTotal = document.getElementById('lombaStatTotal');
    const elSplit = document.getElementById('lombaStatSplit');
    const elComplete = document.getElementById('lombaStatComplete');
    const elPending = document.getElementById('lombaStatPending');
    const elRoleLabel = document.getElementById('lombaStatRoleLabel');
    const elRoleVal = document.getElementById('lombaStatRoleVal');
    const elRoleSub = document.getElementById('lombaStatRoleSub');
    const elTopP = document.getElementById('lombaStatTopPerorangan');
    const elTopK = document.getElementById('lombaStatTopKelompok');

    if (elTotal) elTotal.innerText = String(total);
    if (elSplit) elSplit.innerText = `${perorangan} Perorangan • ${kelompok} Kelompok`;
    if (elComplete) elComplete.innerText = String(complete3);
    if (elPending) elPending.innerText = `${Math.max(0, total - complete3)} menunggu juri`;

    const jId = getEffectiveJudgeId();
    if (lombaState.role === 'cameraman') {
        if (elRoleLabel) elRoleLabel.innerText = 'Sudah Dinilai ≥1 Juri';
        const min1 = items.filter(x => (x.jumlah_juri_menilai || 0) >= 1).length;
        if (elRoleVal) elRoleVal.innerText = `${min1} / ${total}`;
        if (elRoleSub) elRoleSub.innerText = 'Status foto terupload';
    } else if (jId) {
        const doneByMe = items.filter(x => x.nilai_juri && x.nilai_juri[jId]).length;
        if (elRoleLabel) elRoleLabel.innerText = `Progres Juri ${jId}`;
        if (elRoleVal) elRoleVal.innerText = `${doneByMe} / ${total}`;
        if (elRoleSub) elRoleSub.innerText = `${Math.max(0, total - doneByMe)} foto belum dinilai`;
    }

    const topP = getSortedByCategory('Perorangan')[0];
    const topK = getSortedByCategory('Kelompok')[0];
    if (elTopP) {
        elTopP.innerText = topP && topP.akumulasi_total > 0
            ? `Perorangan: ${topP.nama_peserta} (${topP.akumulasi_total} pts)`
            : 'Perorangan: Belum ada nilai';
    }
    if (elTopK) {
        elTopK.innerText = topK && topK.akumulasi_total > 0
            ? `Kelompok: ${topK.nama_peserta} (${topK.akumulasi_total} pts)`
            : 'Kelompok: Belum ada nilai';
    }
}

// =====================================================================
// 5. LOOKUP TIKET NATAL & KOMPRESI GAMBAR OTOMATIS (CAMERAMAN)
// =====================================================================
window.debouncedCariTiketLomba = function () {
    clearTimeout(lombaState.lookupTimer);
    lombaState.lookupTimer = setTimeout(() => {
        cariTiketLomba();
    }, 350);
};

window.cariTiketLomba = async function () {
    const q = (document.getElementById('inputCariTiketLomba')?.value || '').trim();
    const sesi = document.getElementById('selectSesiCariTiket')?.value || '';
    const box = document.getElementById('hasilLookupTiketLomba');
    const btn = document.getElementById('btnCekTiketLomba');
    if (!box) return;

    if (!q) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
    }

    if (btn) btn.innerText = '...';
    box.classList.remove('hidden');
    box.innerHTML = `<p class="text-[11px] text-amber-400 py-2 text-center">Mencari tiket di database pendaftaran Natal...</p>`;

    try {
        const url = `${API_URL_LOMBA}?action=lookupTicket&q=${encodeURIComponent(q)}&sesi=${encodeURIComponent(sesi)}`;
        const resp = await fetch(url, { headers: getLombaAuthHeaders() });
        const data = await resp.json();

        if (data.status !== 'success') {
            box.innerHTML = `<p class="text-[11px] text-red-400 py-2 text-center">${escHtml(data.message || 'Gagal mencari tiket.')}</p>`;
            return;
        }

        const results = data.results || [];
        lombaState.lastLookupResults = results;
        if (results.length === 0) {
            box.innerHTML = `<p class="text-[11px] text-slate-400 py-2 text-center">Tiket tidak ditemukan. Anda tetap bisa mengisi Nomor Tiket secara manual di bawah.</p>`;
            return;
        }

        box.innerHTML = results.map((r, idx) => {
            const sesiBadge = r.sesi === 'Pagi'
                ? `<span class="bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold px-1.5 py-0.5 rounded">Sesi I</span>`
                : `<span class="bg-blue-500/15 text-blue-300 border border-blue-500/30 text-[10px] font-bold px-1.5 py-0.5 rounded">Sesi II</span>`;
            const poseUsed = getPoseCountForTicket(r.ticketDisplay, r.id);
            const isFull = poseUsed >= MAX_POSES_PER_TICKET;
            const poseBadge = isFull
                ? `<span class="bg-red-500/20 text-red-300 border border-red-500/40 text-[10px] font-extrabold px-1.5 py-0.5 rounded">2/2 Penuh</span>`
                : `<span class="bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold px-1.5 py-0.5 rounded">Pose ${poseUsed}/${MAX_POSES_PER_TICKET}</span>`;
            return `
                <button type="button" onclick="pilihTiketLookupByIndex(${idx})"
                    class="w-full text-left bg-navy-900 hover:bg-slate-800 border ${isFull ? 'border-red-500/30 opacity-85' : 'border-slate-800 hover:border-amber-500/50'} rounded-xl p-2.5 flex items-center justify-between gap-2 transition">
                    <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="font-extrabold text-amber-400 text-xs">#${escHtml(r.noUrutPad)}</span>
                            ${sesiBadge}
                            ${poseBadge}
                            <span class="font-bold text-white text-xs truncate">${escHtml(r.nama)}</span>
                        </div>
                        <p class="text-[10px] text-slate-400 truncate mt-0.5">
                            ${r.jumlah} Org ${r.kodeBooking ? `• Kode: ${escHtml(r.kodeBooking)}` : ''} ${r.anggota && r.anggota !== '-' ? `• ${escHtml(r.anggota)}` : ''}
                        </p>
                    </div>
                    <span class="shrink-0 text-[10px] font-extrabold uppercase ${isFull ? 'text-red-300 bg-red-500/10 border-red-500/30' : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'} border px-2 py-1 rounded-lg">${isFull ? 'Penuh' : 'Pilih'}</span>
                </button>
            `;
        }).join('');
    } catch (err) {
        box.innerHTML = `<p class="text-[11px] text-red-400 py-2 text-center">Gagal terhubung ke server.</p>`;
    } finally {
        if (btn) btn.innerText = 'Cek';
    }
};

window.pilihTiketLookupByIndex = function (idx) {
    const item = lombaState.lastLookupResults[idx];
    if (item) pilihTiketLookup(item);
};

window.pilihTiketLookup = function (item) {
    const noTiketInput = document.getElementById('inputNoTiketLomba');
    const namaInput = document.getElementById('inputNamaPesertaLomba');
    const pendaftarIdInput = document.getElementById('inputPendaftarIdLomba');
    const sesiInput = document.getElementById('inputSesiNatalLomba');
    const badge = document.getElementById('badgeStatusTiketLomba');
    const box = document.getElementById('hasilLookupTiketLomba');

    if (noTiketInput) noTiketInput.value = item.ticketDisplay;
    if (namaInput) namaInput.value = item.nama;
    if (pendaftarIdInput) pendaftarIdInput.value = item.id || '';
    if (sesiInput) sesiInput.value = item.sesi || '';
    if (badge) {
        badge.innerText = `Tervalidasi • ${item.sesiLabel}`;
        badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30';
        badge.classList.remove('hidden');
    }
    if (box) box.classList.add('hidden');
    updateKuotaPoseUI();
};

window.onManualTiketInput = function () {
    const pendaftarIdInput = document.getElementById('inputPendaftarIdLomba');
    const sesiInput = document.getElementById('inputSesiNatalLomba');
    const badge = document.getElementById('badgeStatusTiketLomba');
    if (pendaftarIdInput) pendaftarIdInput.value = '';
    if (sesiInput) sesiInput.value = '';
    if (badge) {
        badge.innerText = 'Input Manual';
        badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700';
        badge.classList.remove('hidden');
    }
    updateKuotaPoseUI();
};

function updateKuotaPoseUI() {
    const noTiket = (document.getElementById('inputNoTiketLomba')?.value || '').trim();
    const pendaftarIdVal = document.getElementById('inputPendaftarIdLomba')?.value || '';
    const pendaftarId = pendaftarIdVal ? Number(pendaftarIdVal) : null;
    const infoEl = document.getElementById('infoKuotaPoseTiket');
    const btn = document.getElementById('btnSubmitUploadLomba');
    if (!infoEl) return;

    if (!noTiket) {
        infoEl.classList.add('hidden');
        if (btn) {
            btn.disabled = false;
            btn.classList.remove('opacity-50', 'cursor-not-allowed');
        }
        return;
    }

    const used = getPoseCountForTicket(noTiket, pendaftarId);
    const remaining = Math.max(0, MAX_POSES_PER_TICKET - used);
    infoEl.classList.remove('hidden');

    if (used >= MAX_POSES_PER_TICKET) {
        infoEl.innerText = `Kuota 2 pose penuh (${used}/${MAX_POSES_PER_TICKET}) untuk tiket ini! Hapus salah satu foto di galeri jika ingin mengganti.`;
        infoEl.className = 'mt-1.5 text-[11px] font-bold px-3 py-2 rounded-lg border bg-red-500/15 border-red-500/40 text-red-300';
        if (btn) {
            btn.disabled = true;
            btn.classList.add('opacity-50', 'cursor-not-allowed');
        }
    } else if (used === 1) {
        infoEl.innerText = `Pose 1/${MAX_POSES_PER_TICKET} sudah terupload. Upload ini akan menjadi Pose 2/${MAX_POSES_PER_TICKET} (Sisa kuota: ${remaining} pose).`;
        infoEl.className = 'mt-1.5 text-[11px] font-bold px-3 py-2 rounded-lg border bg-amber-500/15 border-amber-500/40 text-amber-300';
        if (btn) {
            btn.disabled = false;
            btn.classList.remove('opacity-50', 'cursor-not-allowed');
        }
    } else {
        infoEl.innerText = `Siap upload Pose 1/${MAX_POSES_PER_TICKET} untuk tiket ini (Maksimal ${MAX_POSES_PER_TICKET} pose berbeda).`;
        infoEl.className = 'mt-1.5 text-[11px] font-bold px-3 py-2 rounded-lg border bg-emerald-500/15 border-emerald-500/35 text-emerald-300';
        if (btn) {
            btn.disabled = false;
            btn.classList.remove('opacity-50', 'cursor-not-allowed');
        }
    }
}

// Kompresi gambar otomatis di browser menggunakan Canvas (hemat storage & bandwidth)
function compressImageFile(file, maxDimension = 1400, quality = 0.80) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type.startsWith('image/')) {
            return reject(new Error('File yang dipilih harus berupa gambar (JPG/PNG/WebP).'));
        }

        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
        reader.onload = (ev) => {
            const img = new Image();
            img.onerror = () => reject(new Error('Gambar tidak dapat diproses. Coba pilih file lain.'));
            img.onload = () => {
                let width = img.naturalWidth || img.width;
                let height = img.naturalHeight || img.height;

                if (width > maxDimension || height > maxDimension) {
                    if (width >= height) {
                        height = Math.round((height * maxDimension) / width);
                        width = maxDimension;
                    } else {
                        width = Math.round((width * maxDimension) / height);
                        height = maxDimension;
                    }
                }

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#0a101d';
                ctx.fillRect(0, 0, width, height);
                ctx.drawImage(img, 0, 0, width, height);

                let dataUrl = canvas.toDataURL('image/jpeg', quality);
                let approxBytes = Math.round(((dataUrl.length - 'data:image/jpeg;base64,'.length) * 3) / 4);

                // Jika masih > 650 KB, turunkan kualitas sedikit agar super hemat storage
                if (approxBytes > 650 * 1024) {
                    dataUrl = canvas.toDataURL('image/jpeg', 0.68);
                    approxBytes = Math.round(((dataUrl.length - 'data:image/jpeg;base64,'.length) * 3) / 4);
                }

                resolve({
                    dataUrl,
                    width,
                    height,
                    originalBytes: file.size,
                    compressedBytes: approxBytes
                });
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    });
}

window.handlePilihFotoLomba = async function (event) {
    const file = event.target.files && event.target.files[0];
    const placeholder = document.getElementById('previewFotoPlaceholder');
    const previewImg = document.getElementById('previewFotoUpload');
    const infoEl = document.getElementById('infoKompresiFoto');
    const feedback = document.getElementById('uploadLombaFeedback');

    if (feedback) feedback.classList.add('hidden');
    if (!file) return;

    if (infoEl) {
        infoEl.innerText = 'Mengompresi foto di browser...';
        infoEl.className = 'text-[11px] font-semibold text-amber-400 mt-2.5';
        infoEl.classList.remove('hidden');
    }

    try {
        const result = await compressImageFile(file, 1400, 0.80);
        lombaState.compressedImageDataUrl = result.dataUrl;
        lombaState.compressedMeta = result;

        if (placeholder) placeholder.classList.add('hidden');
        if (previewImg) {
            previewImg.src = result.dataUrl;
            previewImg.classList.remove('hidden');
        }
        const savingPct = result.originalBytes > 0
            ? Math.max(0, Math.round((1 - result.compressedBytes / result.originalBytes) * 100))
            : 0;
        if (infoEl) {
            infoEl.innerText = `Siap upload: ${formatBytes(result.originalBytes)} → ${formatBytes(result.compressedBytes)} (Hemat ${savingPct}%) • ${result.width}×${result.height}px`;
            infoEl.className = 'text-[11px] font-semibold text-emerald-400 mt-2.5';
            infoEl.classList.remove('hidden');
        }
    } catch (err) {
        lombaState.compressedImageDataUrl = '';
        lombaState.compressedMeta = null;
        if (infoEl) {
            infoEl.innerText = err.message || 'Gagal mengompresi foto.';
            infoEl.className = 'text-[11px] font-semibold text-red-400 mt-2.5';
            infoEl.classList.remove('hidden');
        }
    }
};

window.submitUploadFotoLomba = async function (e) {
    e.preventDefault();
    const feedback = document.getElementById('uploadLombaFeedback');
    const btn = document.getElementById('btnSubmitUploadLomba');

    const noTiket = document.getElementById('inputNoTiketLomba').value.trim();
    const kategoriEl = document.querySelector('input[name="kategoriLomba"]:checked');
    const kategori = kategoriEl ? kategoriEl.value : 'Perorangan';
    const namaPeserta = document.getElementById('inputNamaPesertaLomba').value.trim();
    const keterangan = document.getElementById('inputKeteranganLomba').value.trim();
    const pendaftarId = document.getElementById('inputPendaftarIdLomba').value || null;
    const sesiNatal = document.getElementById('inputSesiNatalLomba').value || null;

    const usedPoses = getPoseCountForTicket(noTiket, pendaftarId ? Number(pendaftarId) : null);
    if (usedPoses >= MAX_POSES_PER_TICKET) {
        feedback.innerText = `Kuota 2 pose penuh (${usedPoses}/${MAX_POSES_PER_TICKET}) untuk tiket "${noTiket}". Hapus salah satu foto terlebih dahulu jika ingin mengganti.`;
        feedback.className = 'rounded-xl px-3.5 py-2.5 text-xs font-semibold bg-red-500/15 border border-red-500/30 text-red-300';
        feedback.classList.remove('hidden');
        updateKuotaPoseUI();
        return;
    }

    if (!lombaState.compressedImageDataUrl) {
        feedback.innerText = 'Silakan pilih foto peserta terlebih dahulu.';
        feedback.className = 'rounded-xl px-3.5 py-2.5 text-xs font-semibold bg-red-500/15 border border-red-500/30 text-red-300';
        feedback.classList.remove('hidden');
        return;
    }

    feedback.classList.add('hidden');
    btn.disabled = true;
    btn.innerText = 'Mengupload ke Supabase...';

    try {
        const resp = await fetch(`${API_URL_LOMBA}?action=uploadPhoto`, {
            method: 'POST',
            headers: getLombaAuthHeaders(),
            body: JSON.stringify({
                action: 'uploadPhoto',
                no_tiket: noTiket,
                sesi_natal: sesiNatal,
                pendaftar_id: pendaftarId ? Number(pendaftarId) : null,
                kategori,
                nama_peserta: namaPeserta,
                keterangan,
                imageData: lombaState.compressedImageDataUrl
            })
        });
        const data = await resp.json();

        if (data.status === 'success') {
            if (data.item) {
                lombaState.items.unshift(data.item);
                recomputeLocalPoseNumbers();
            }
            const uploadedPoseNum = data.item && data.item.pose_ke ? data.item.pose_ke : (usedPoses + 1);
            // Reset form
            document.getElementById('formUploadLomba').reset();
            document.getElementById('inputPendaftarIdLomba').value = '';
            document.getElementById('inputSesiNatalLomba').value = '';
            document.getElementById('badgeStatusTiketLomba').classList.add('hidden');
            document.getElementById('infoKuotaPoseTiket').classList.add('hidden');
            document.getElementById('hasilLookupTiketLomba').classList.add('hidden');
            document.getElementById('previewFotoUpload').classList.add('hidden');
            document.getElementById('previewFotoUpload').src = '';
            document.getElementById('previewFotoPlaceholder').classList.remove('hidden');
            document.getElementById('infoKompresiFoto').classList.add('hidden');
            lombaState.compressedImageDataUrl = '';
            lombaState.compressedMeta = null;

            feedback.innerText = `Berhasil! Foto "${namaPeserta}" (${noTiket} • Pose ${uploadedPoseNum}/${MAX_POSES_PER_TICKET}) sudah masuk ke galeri penilaian juri.`;
            feedback.className = 'rounded-xl px-3.5 py-2.5 text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-300';
            feedback.classList.remove('hidden');

            renderAllLombaViews();
            updateKuotaPoseUI();
        } else {
            feedback.innerText = data.message || 'Gagal mengupload foto.';
            feedback.className = 'rounded-xl px-3.5 py-2.5 text-xs font-semibold bg-red-500/15 border border-red-500/30 text-red-300';
            feedback.classList.remove('hidden');
        }
    } catch (err) {
        feedback.innerText = 'Gangguan koneksi saat mengupload foto.';
        feedback.className = 'rounded-xl px-3.5 py-2.5 text-xs font-semibold bg-red-500/15 border border-red-500/30 text-red-300';
        feedback.classList.remove('hidden');
    } finally {
        btn.disabled = false;
        btn.innerText = 'Upload Foto Peserta';
    }
};

// =====================================================================
// 6. GALERI FOTO UPLOAD + EDIT & HAPUS (CAMERAMAN / SUPER ADMIN)
// =====================================================================
window.setFilterGaleriUpload = function (kat) {
    lombaState.filterGaleriUpload = kat;
    const act = 'gold-gradient-btn px-3 py-1.5 rounded-lg text-[11px] font-extrabold';
    const inact = 'text-slate-400 hover:text-white px-3 py-1.5 rounded-lg text-[11px] font-bold';
    document.getElementById('filterUploadSemua').className = kat === 'Semua' ? act : inact;
    document.getElementById('filterUploadPerorangan').className = kat === 'Perorangan' ? act : inact;
    document.getElementById('filterUploadKelompok').className = kat === 'Kelompok' ? act : inact;
    renderGaleriUpload();
};

function renderJudgeStatusPills(item) {
    return [1, 2, 3].map(j => {
        const scored = item.nilai_juri && item.nilai_juri[j];
        if (scored) {
            return `<span title="Juri ${j}: ${scored.total_skor} pts" class="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">J${j} ✓</span>`;
        }
        return `<span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-800/80 text-slate-500 border border-slate-700/70">J${j} •</span>`;
    }).join('');
}

window.renderGaleriUpload = function () {
    const grid = document.getElementById('gridGaleriUpload');
    if (!grid) return;

    const query = (document.getElementById('searchGaleriUpload')?.value || '').toLowerCase().trim();
    const canManage = lombaState.role === 'cameraman' || lombaState.role === 'super_admin';

    const list = lombaState.items.filter(item => {
        if (lombaState.filterGaleriUpload !== 'Semua' && item.kategori !== lombaState.filterGaleriUpload) return false;
        if (!query) return true;
        return (item.no_tiket || '').toLowerCase().includes(query) ||
               (item.nama_peserta || '').toLowerCase().includes(query) ||
               (item.keterangan || '').toLowerCase().includes(query);
    });

    if (list.length === 0) {
        grid.innerHTML = `<div class="col-span-full py-12 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-2xl">Belum ada foto peserta yang sesuai filter.</div>`;
        return;
    }

    grid.innerHTML = list.map(item => {
        const katBadge = item.kategori === 'Kelompok'
            ? `<span class="bg-blue-500/20 text-blue-300 border border-blue-500/35 text-[10px] font-extrabold uppercase px-2 py-0.5 rounded">Kelompok</span>`
            : `<span class="bg-amber-500/20 text-amber-300 border border-amber-500/35 text-[10px] font-extrabold uppercase px-2 py-0.5 rounded">Perorangan</span>`;
        const jmlJuri = item.jumlah_juri_menilai || 0;
        const progressCls = jmlJuri === 3 ? 'text-emerald-400' : (jmlJuri > 0 ? 'text-amber-400' : 'text-slate-500');
        const poseBadge = `<span class="bg-purple-500/20 text-purple-200 border border-purple-400/40 text-[10px] font-extrabold px-2 py-0.5 rounded">Pose ${item.pose_ke || 1}/${MAX_POSES_PER_TICKET}</span>`;

        return `
            <div class="bg-navy-950/90 border border-slate-800 hover:border-amber-500/40 rounded-2xl overflow-hidden flex flex-col transition">
                <div class="relative aspect-[4/3] bg-navy-900 overflow-hidden cursor-zoom-in group" onclick="bukaLightboxFoto(${item.id})">
                    <img src="${escHtml(item.foto_url)}" alt="${escHtml(item.nama_peserta)}" loading="lazy"
                        class="w-full h-full object-cover group-hover:scale-105 transition duration-300">
                    <div class="absolute top-2.5 left-2.5 flex items-center gap-1.5 flex-wrap">
                        <span class="bg-navy-950/85 backdrop-blur text-amber-300 border border-amber-500/40 text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg">${escHtml(item.no_tiket)}</span>
                        ${katBadge}
                        ${poseBadge}
                    </div>
                    <span class="absolute bottom-2.5 right-2.5 bg-black/70 backdrop-blur text-white text-[10px] font-bold px-2.5 py-1 rounded-lg opacity-90">
                        Klik Zoom
                    </span>
                </div>
                <div class="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <div>
                        <h4 class="font-extrabold text-white text-sm leading-snug truncate">${escHtml(item.nama_peserta)}</h4>
                        <p class="text-xs text-slate-400 mt-0.5 line-clamp-2">${escHtml(item.keterangan || 'Baju Adat Nusantara')}</p>
                    </div>
                    <div class="space-y-2.5 pt-2 border-t border-slate-800/80">
                        <div class="flex items-center justify-between gap-2">
                            <div class="flex items-center gap-1">${renderJudgeStatusPills(item)}</div>
                            <span class="text-[11px] font-extrabold ${progressCls}">${jmlJuri}/3 Juri</span>
                        </div>
                        <div class="flex flex-wrap gap-2">
                            <button type="button" onclick="downloadFotoPeserta(${item.id}, this)"
                                class="flex-1 py-1.5 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-200 text-[11px] font-extrabold">
                                Download Foto
                            </button>
                            ${canManage ? `
                            <button type="button" onclick="bukaModalEditFoto(${item.id})"
                                class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold">
                                Edit
                            </button>
                            <button type="button" onclick="hapusFotoLomba(${item.id})"
                                class="px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-[11px] font-bold">
                                Hapus
                            </button>` : ''}
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join('');
};

window.bukaModalEditFoto = function (id) {
    const item = lombaState.items.find(x => x.id === id);
    if (!item) return;

    document.getElementById('editFotoId').value = item.id;
    document.getElementById('editFotoTiket').value = item.no_tiket || '';
    document.getElementById('editFotoKategori').value = item.kategori || 'Perorangan';
    document.getElementById('editFotoNama').value = item.nama_peserta || '';
    document.getElementById('editFotoKet').value = item.keterangan || '';
    document.getElementById('editFotoErrorMsg').classList.add('hidden');

    const modal = document.getElementById('modalEditFoto');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
};

window.tutupModalEditFoto = function () {
    const modal = document.getElementById('modalEditFoto');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
};

window.submitEditFotoLomba = async function (e) {
    e.preventDefault();
    const id = Number(document.getElementById('editFotoId').value);
    const no_tiket = document.getElementById('editFotoTiket').value.trim();
    const kategori = document.getElementById('editFotoKategori').value;
    const nama_peserta = document.getElementById('editFotoNama').value.trim();
    const keterangan = document.getElementById('editFotoKet').value.trim();
    const errEl = document.getElementById('editFotoErrorMsg');
    const btn = document.getElementById('btnSimpanEditFoto');

    errEl.classList.add('hidden');
    btn.disabled = true;
    btn.innerText = 'Menyimpan...';

    try {
        const resp = await fetch(`${API_URL_LOMBA}?action=updatePhoto`, {
            method: 'POST',
            headers: getLombaAuthHeaders(),
            body: JSON.stringify({ action: 'updatePhoto', id, no_tiket, kategori, nama_peserta, keterangan })
        });
        const data = await resp.json();
        if (data.status === 'success') {
            tutupModalEditFoto();
            await loadLombaData();
        } else {
            errEl.innerText = data.message || 'Gagal menyimpan perubahan.';
            errEl.classList.remove('hidden');
        }
    } catch (err) {
        errEl.innerText = 'Gagal terhubung ke server.';
        errEl.classList.remove('hidden');
    } finally {
        btn.disabled = false;
        btn.innerText = 'Simpan Perubahan';
    }
};

window.hapusFotoLomba = async function (id) {
    const item = lombaState.items.find(x => x.id === id);
    if (!item) return;
    const ok = confirm(`Hapus foto peserta "${item.nama_peserta}" (${item.no_tiket})?\n\nSemua nilai juri untuk foto ini juga akan ikut terhapus permanen.`);
    if (!ok) return;

    try {
        const resp = await fetch(`${API_URL_LOMBA}?action=deletePhoto`, {
            method: 'POST',
            headers: getLombaAuthHeaders(),
            body: JSON.stringify({ action: 'deletePhoto', id })
        });
        const data = await resp.json();
        if (data.status === 'success') {
            lombaState.items = lombaState.items.filter(x => x.id !== id);
            recomputeLocalPoseNumbers();
            renderAllLombaViews();
            updateKuotaPoseUI();
        } else {
            alert(data.message || 'Gagal menghapus foto.');
        }
    } catch (err) {
        alert('Gangguan koneksi saat menghapus foto.');
    }
};

// =====================================================================
// 7. PANEL PENILAIAN JURI (FILTER, GALERI, LIGHTBOX, INPUT NILAI)
// =====================================================================
window.setActiveJudgeSlot = function (slotNum) {
    lombaState.superAdminJudgeSlot = slotNum;
    const act = 'gold-gradient-btn px-3 py-1.5 rounded-lg text-[11px] font-extrabold';
    const inact = 'text-slate-400 hover:text-white px-3 py-1.5 rounded-lg text-[11px] font-bold';
    [1, 2, 3].forEach(n => {
        const el = document.getElementById(`btnSlotJuri${n}`);
        if (el) el.className = n === slotNum ? act : inact;
    });
    renderAllLombaViews();
};

window.setFilterJuriKategori = function (kat) {
    lombaState.filterJuriKategori = kat;
    const act = 'gold-gradient-btn px-3.5 py-1.5 rounded-lg text-[11px] font-extrabold';
    const inact = 'text-slate-400 hover:text-white px-3.5 py-1.5 rounded-lg text-[11px] font-bold';
    document.getElementById('filterJuriKatSemua').className = kat === 'Semua' ? act : inact;
    document.getElementById('filterJuriKatPerorangan').className = kat === 'Perorangan' ? act : inact;
    document.getElementById('filterJuriKatKelompok').className = kat === 'Kelompok' ? act : inact;
    renderGaleriJuri();
};

window.setFilterJuriStatus = function (sts) {
    lombaState.filterJuriStatus = sts;
    const act = 'gold-gradient-btn px-3.5 py-1.5 rounded-lg text-[11px] font-extrabold';
    const inact = 'text-slate-400 hover:text-white px-3.5 py-1.5 rounded-lg text-[11px] font-bold';
    document.getElementById('filterJuriStsSemua').className = sts === 'Semua' ? act : inact;
    document.getElementById('filterJuriStsBelum').className = sts === 'Belum' ? act : inact;
    document.getElementById('filterJuriStsSudah').className = sts === 'Sudah' ? act : inact;
    renderGaleriJuri();
};

function getFilteredJuriItems() {
    const jId = getEffectiveJudgeId();
    const query = (document.getElementById('searchGaleriJuri')?.value || '').toLowerCase().trim();

    return lombaState.items.filter(item => {
        if (lombaState.filterJuriKategori !== 'Semua' && item.kategori !== lombaState.filterJuriKategori) return false;
        const myScore = jId && item.nilai_juri ? item.nilai_juri[jId] : null;
        if (lombaState.filterJuriStatus === 'Belum' && myScore) return false;
        if (lombaState.filterJuriStatus === 'Sudah' && !myScore) return false;
        if (!query) return true;
        return (item.no_tiket || '').toLowerCase().includes(query) ||
               (item.nama_peserta || '').toLowerCase().includes(query) ||
               (item.keterangan || '').toLowerCase().includes(query);
    });
}

window.renderGaleriJuri = function () {
    const grid = document.getElementById('gridGaleriJuri');
    const pill = document.getElementById('judgeActivePill');
    if (!grid) return;

    const jId = getEffectiveJudgeId();
    if (pill && jId) {
        pill.innerText = lombaState.role === 'super_admin' ? `Super Admin → Slot Juri ${jId}` : `Juri ${jId}`;
        pill.className = `px-2.5 py-0.5 rounded-md text-[11px] font-extrabold border ${getRoleBadgeStyle(`juri_${jId}`)}`;
    }

    const list = getFilteredJuriItems();
    if (list.length === 0) {
        grid.innerHTML = `<div class="col-span-full py-12 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-2xl">Tidak ada foto yang sesuai filter saat ini.</div>`;
        return;
    }

    grid.innerHTML = list.map(item => {
        const myScore = jId && item.nilai_juri ? item.nilai_juri[jId] : null;
        const maksPerJuri = item.kategori === 'Kelompok' ? 300 : 200;
        const katBadge = item.kategori === 'Kelompok'
            ? `<span class="bg-blue-500/20 text-blue-300 border border-blue-500/35 text-[10px] font-extrabold uppercase px-2 py-0.5 rounded">Kelompok</span>`
            : `<span class="bg-amber-500/20 text-amber-300 border border-amber-500/35 text-[10px] font-extrabold uppercase px-2 py-0.5 rounded">Perorangan</span>`;
        const poseBadge = `<span class="bg-purple-500/20 text-purple-200 border border-purple-400/40 text-[10px] font-extrabold px-2 py-0.5 rounded">Pose ${item.pose_ke || 1}</span>`;

        const statusBadge = myScore
            ? `<span class="bg-emerald-500/90 text-navy-950 text-[10px] font-black uppercase px-2.5 py-0.5 rounded-lg shadow">Sudah Dinilai</span>`
            : `<span class="bg-amber-500/90 text-navy-950 text-[10px] font-black uppercase px-2.5 py-0.5 rounded-lg shadow">Belum Dinilai</span>`;

        const scoreSummaryBox = myScore
            ? `
                <div class="bg-emerald-950/40 border border-emerald-500/30 rounded-xl p-2.5 space-y-1">
                    <div class="flex items-center justify-between text-xs">
                        <span class="text-emerald-300 font-bold">Nilai Juri ${jId}:</span>
                        <span class="font-black text-white">${myScore.total_skor} <span class="text-[10px] text-slate-400 font-semibold">/ ${maksPerJuri}</span></span>
                    </div>
                    <p class="text-[10px] text-slate-300">
                        Kostum: <b>${myScore.skor_kostum}</b> • Gaya: <b>${myScore.skor_gaya}</b>${item.kategori === 'Kelompok' ? ` • Kompak: <b>${myScore.skor_kekompakan}</b>` : ''}
                    </p>
                    <p class="text-[10px] text-amber-300 font-semibold pt-1 border-t border-emerald-500/20">
                        Akumulasi Sementara: ${item.akumulasi_total} pts (${item.jumlah_juri_menilai}/3 Juri)
                    </p>
                </div>
            `
            : `
                <div class="bg-navy-900/90 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between text-[11px] text-slate-400">
                    <span>Progres juri lain:</span>
                    <span class="font-bold text-slate-200">${item.jumlah_juri_menilai || 0}/3 Juri (${item.akumulasi_total || 0} pts)</span>
                </div>
            `;

        return `
            <div class="bg-navy-900/95 border ${myScore ? 'border-emerald-500/30' : 'border-slate-800'} hover:border-amber-500/50 rounded-2xl overflow-hidden flex flex-col shadow-lg transition">
                <div class="relative aspect-[4/3] bg-navy-950 overflow-hidden cursor-zoom-in group" onclick="bukaLightboxFoto(${item.id})">
                    <img src="${escHtml(item.foto_url)}" alt="${escHtml(item.nama_peserta)}" loading="lazy"
                        class="w-full h-full object-cover group-hover:scale-105 transition duration-300">
                    <div class="absolute top-2.5 left-2.5 flex items-center gap-1.5 flex-wrap">
                        <span class="bg-navy-950/85 backdrop-blur text-amber-300 border border-amber-500/40 text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg">${escHtml(item.no_tiket)}</span>
                        ${katBadge}
                        ${poseBadge}
                    </div>
                    <div class="absolute top-2.5 right-2.5">${statusBadge}</div>
                    <span class="absolute bottom-2.5 right-2.5 bg-black/75 backdrop-blur text-white text-[10px] font-bold px-2.5 py-1 rounded-lg">
                        Perbesar Foto
                    </span>
                </div>
                <div class="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                        <h4 class="font-extrabold text-white text-base leading-snug truncate">${escHtml(item.nama_peserta)}</h4>
                        <p class="text-xs text-slate-400 mt-0.5 line-clamp-2">${escHtml(item.keterangan || 'Baju Adat Nusantara')}</p>
                    </div>
                    <div class="space-y-2.5">
                        ${scoreSummaryBox}
                        <div class="flex gap-2">
                            <button type="button" onclick="bukaLightboxFoto(${item.id})"
                                class="px-3 py-2.5 rounded-xl bg-navy-950 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold">
                                Zoom
                            </button>
                            <button type="button" onclick="downloadFotoPeserta(${item.id}, this)"
                                class="px-3 py-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-200 text-xs font-bold">
                                Unduh
                            </button>
                            <button type="button" onclick="bukaModalNilaiFoto(${item.id})"
                                class="flex-1 ${myScore ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300' : 'gold-gradient-btn shadow-md shadow-amber-500/15'} py-2.5 rounded-xl text-xs font-extrabold uppercase tracking-wider">
                                ${myScore ? 'Ubah Nilai' : 'Beri Nilai'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join('');
};

// =====================================================================
// 8. LIGHTBOX / ZOOM FOTO
// =====================================================================
window.bukaLightboxFoto = function (id) {
    const item = lombaState.items.find(x => x.id === id);
    if (!item) return;

    lombaState.lightboxItemId = id;
    document.getElementById('lightboxTiket').innerText = `${item.no_tiket} • Pose ${item.pose_ke || 1}`;
    document.getElementById('lightboxKategori').innerText = item.kategori;
    document.getElementById('lightboxNama').innerText = item.nama_peserta;
    document.getElementById('lightboxKeterangan').innerText = item.keterangan || 'Baju Adat Nusantara';
    document.getElementById('lightboxImg').src = item.foto_url;

    const btnNilai = document.getElementById('btnLightboxNilai');
    if (btnNilai) {
        const canJudge = lombaState.role && (lombaState.role.startsWith('juri_') || lombaState.role === 'super_admin');
        btnNilai.classList.toggle('hidden', !canJudge);
    }

    setLightboxZoom(1);
    const modal = document.getElementById('modalLightboxFoto');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
};

window.tutupLightboxFoto = function () {
    const modal = document.getElementById('modalLightboxFoto');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
};

window.setLightboxZoom = function (scale) {
    lombaState.lightboxZoom = scale;
    const img = document.getElementById('lightboxImg');
    const area = document.getElementById('lightboxScrollArea');
    if (img) {
        if (scale === 1) {
            img.style.width = '';
            img.style.maxHeight = '82vh';
            img.style.maxWidth = '100%';
            img.classList.remove('cursor-zoom-out');
            img.classList.add('cursor-zoom-in');
            if (area) {
                area.classList.add('items-center', 'justify-center');
            }
        } else {
            img.style.maxHeight = 'none';
            img.style.maxWidth = 'none';
            img.style.width = `${Math.round(scale * 100)}%`;
            img.classList.remove('cursor-zoom-in');
            img.classList.add('cursor-zoom-out');
            if (area) {
                area.classList.remove('items-center', 'justify-center');
            }
        }
    }

    const act = 'gold-gradient-btn px-2.5 py-1 rounded-lg text-[11px] font-extrabold';
    const inact = 'text-slate-300 hover:text-white px-2.5 py-1 rounded-lg text-[11px] font-bold';
    document.getElementById('btnZoom1').className = scale === 1 ? act : inact;
    document.getElementById('btnZoom175').className = scale === 1.75 ? act : inact;
    document.getElementById('btnZoom25').className = scale === 2.5 ? act : inact;
};

window.cycleLightboxZoom = function () {
    if (lombaState.lightboxZoom === 1) setLightboxZoom(1.75);
    else if (lombaState.lightboxZoom === 1.75) setLightboxZoom(2.5);
    else setLightboxZoom(1);
};

window.nilaiDariLightbox = function () {
    const id = lombaState.lightboxItemId;
    tutupLightboxFoto();
    if (id) bukaModalNilaiFoto(id);
};

window.bukaLightboxDariModalNilai = function () {
    if (lombaState.activeNilaiItemId) {
        bukaLightboxFoto(lombaState.activeNilaiItemId);
    }
};

// =====================================================================
// 9. MODAL INPUT PENILAIAN + RINGKASAN KALKULASI INSTAN
// =====================================================================
window.bukaModalNilaiFoto = function (id, overrideJudgeSlot) {
    const item = lombaState.items.find(x => x.id === id);
    if (!item) return;

    if (overrideJudgeSlot && lombaState.role === 'super_admin') {
        lombaState.superAdminJudgeSlot = overrideJudgeSlot;
    }

    const jId = getEffectiveJudgeId();
    if (!jId) return;

    lombaState.activeNilaiItemId = id;
    const isKelompok = item.kategori === 'Kelompok';
    const existing = item.nilai_juri ? item.nilai_juri[jId] : null;

    document.getElementById('nilaiPesertaId').value = item.id;
    document.getElementById('nilaiModalJudgeBadge').innerText = `Juri ${jId}`;
    document.getElementById('nilaiModalJudgeBadge').className = `text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded border ${getRoleBadgeStyle(`juri_${jId}`)}`;
    document.getElementById('nilaiModalKategoriBadge').innerText = item.kategori;
    document.getElementById('nilaiModalTitle').innerText = `Penilaian ${item.nama_peserta}`;
    document.getElementById('nilaiModalThumb').src = item.foto_url;
    document.getElementById('nilaiModalTiket').innerText = `Tiket Natal: ${item.no_tiket} • Pose ${item.pose_ke || 1}/${MAX_POSES_PER_TICKET}`;
    document.getElementById('nilaiModalNama').innerText = item.nama_peserta;
    document.getElementById('nilaiModalKet').innerText = item.keterangan || 'Baju Adat Nusantara';

    const boxKompak = document.getElementById('boxSkorKekompakan');
    const inpKompak = document.getElementById('inputSkorKekompakan');
    if (boxKompak) boxKompak.classList.toggle('hidden', !isKelompok);
    if (inpKompak) inpKompak.required = isKelompok;

    const valKostum = existing ? existing.skor_kostum : 80;
    const valGaya = existing ? existing.skor_gaya : 80;
    const valKompak = existing && existing.skor_kekompakan ? existing.skor_kekompakan : 80;

    setSkorPair('Kostum', valKostum);
    setSkorPair('Gaya', valGaya);
    setSkorPair('Kekompakan', valKompak);
    document.getElementById('inputCatatanJuri').value = existing ? (existing.catatan || '') : '';

    document.getElementById('nilaiErrorMsg').classList.add('hidden');
    document.getElementById('nilaiSuccessSummary').classList.add('hidden');
    document.getElementById('btnSimpanNilaiJuri').innerText = existing ? `Perbarui Nilai Juri ${jId}` : `Simpan Nilai Juri ${jId}`;

    updateNilaiPreview();

    const modal = document.getElementById('modalNilaiFoto');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
};

window.tutupModalNilaiFoto = function () {
    const modal = document.getElementById('modalNilaiFoto');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
};

function setSkorPair(key, val) {
    const clamped = Math.max(1, Math.min(100, parseInt(val, 10) || 1));
    const numEl = document.getElementById(`inputSkor${key}`);
    const rngEl = document.getElementById(`rangeSkor${key}`);
    if (numEl) numEl.value = clamped;
    if (rngEl) rngEl.value = clamped;
}

window.syncSkorRange = function (key, val) {
    const numEl = document.getElementById(`inputSkor${key}`);
    if (numEl) numEl.value = val;
    updateNilaiPreview();
};

window.syncSkorInput = function (key, val) {
    const parsed = parseInt(val, 10);
    if (!Number.isNaN(parsed)) {
        const clamped = Math.max(1, Math.min(100, parsed));
        const rngEl = document.getElementById(`rangeSkor${key}`);
        if (rngEl) rngEl.value = clamped;
    }
    updateNilaiPreview();
};

function updateNilaiPreview() {
    const item = lombaState.items.find(x => x.id === lombaState.activeNilaiItemId);
    if (!item) return;
    const isKelompok = item.kategori === 'Kelompok';
    const k = Math.max(0, Math.min(100, parseInt(document.getElementById('inputSkorKostum')?.value, 10) || 0));
    const g = Math.max(0, Math.min(100, parseInt(document.getElementById('inputSkorGaya')?.value, 10) || 0));
    const kp = isKelompok ? Math.max(0, Math.min(100, parseInt(document.getElementById('inputSkorKekompakan')?.value, 10) || 0)) : 0;

    const total = k + g + kp;
    const maks = isKelompok ? 300 : 200;
    const avg = (total / (isKelompok ? 3 : 2)).toFixed(1);

    const elTotal = document.getElementById('nilaiPreviewTotal');
    const elRata = document.getElementById('nilaiPreviewRata');
    if (elTotal) elTotal.innerHTML = `${total} <span class="text-xs font-bold text-slate-400">/ ${maks}</span>`;
    if (elRata) elRata.innerText = `Rata-rata kriteria: ${avg} / 100`;
}

window.submitNilaiJuri = async function (e) {
    e.preventDefault();
    const pesertaId = Number(document.getElementById('nilaiPesertaId').value);
    const item = lombaState.items.find(x => x.id === pesertaId);
    const jId = getEffectiveJudgeId();
    if (!item || !jId) return;

    const isKelompok = item.kategori === 'Kelompok';
    const skor_kostum = parseInt(document.getElementById('inputSkorKostum').value, 10);
    const skor_gaya = parseInt(document.getElementById('inputSkorGaya').value, 10);
    const skor_kekompakan = isKelompok ? parseInt(document.getElementById('inputSkorKekompakan').value, 10) : null;
    const catatan = document.getElementById('inputCatatanJuri').value.trim();

    const errEl = document.getElementById('nilaiErrorMsg');
    const btn = document.getElementById('btnSimpanNilaiJuri');

    errEl.classList.add('hidden');
    btn.disabled = true;
    btn.innerText = 'Menyimpan Nilai...';

    try {
        const resp = await fetch(`${API_URL_LOMBA}?action=submitScore`, {
            method: 'POST',
            headers: getLombaAuthHeaders(),
            body: JSON.stringify({
                action: 'submitScore',
                peserta_id: pesertaId,
                juri_id: jId,
                skor_kostum,
                skor_gaya,
                skor_kekompakan,
                catatan
            })
        });
        const data = await resp.json();

        if (data.status === 'success' && data.summary) {
            const sum = data.summary;
            // Perbarui state lokal langsung
            item.nilai_juri = sum.nilai_juri;
            item.jumlah_juri_menilai = sum.jumlah_juri_menilai;
            item.akumulasi_total = sum.akumulasi_total;
            item.rata_rata_juri = sum.rata_rata_juri;
            item.rata_rata_skala_100 = sum.rata_rata_skala_100;
            item.total_kostum = sum.total_kostum;
            item.total_gaya = sum.total_gaya;
            item.total_kekompakan = sum.total_kekompakan;

            renderAllLombaViews();
            tampilkanRingkasanKalkulasi(sum);
        } else {
            errEl.innerText = data.message || 'Gagal menyimpan nilai.';
            errEl.classList.remove('hidden');
        }
    } catch (err) {
        errEl.innerText = 'Gangguan koneksi saat menyimpan nilai.';
        errEl.classList.remove('hidden');
    } finally {
        btn.disabled = false;
        btn.innerText = `Perbarui Nilai Juri ${jId}`;
    }
};

function tampilkanRingkasanKalkulasi(sum) {
    const box = document.getElementById('nilaiSuccessSummary');
    const mySc = sum.juri_score;
    const isKelompok = sum.kategori === 'Kelompok';

    document.getElementById('summaryMyJudgeLabel').innerText = `Total Poin Juri ${sum.juri_id}`;
    document.getElementById('summaryMyJudgeTotal').innerHTML = `${mySc.total_skor} <span class="text-xs font-bold text-slate-400">/ ${sum.maks_per_juri}</span>`;
    document.getElementById('summaryMyJudgeDetail').innerText =
        `Kostum ${mySc.skor_kostum} + Gaya ${mySc.skor_gaya}` +
        (isKelompok ? ` + Kompak ${mySc.skor_kekompakan}` : '') +
        ` (Rata-rata ${mySc.rata_rata_kriteria})`;

    document.getElementById('summaryAllJudgesTotal').innerHTML = `${sum.akumulasi_total} <span class="text-xs font-bold text-slate-400">/ ${sum.maks_akumulasi}</span>`;
    document.getElementById('summaryAllJudgesDetail').innerText =
        `${sum.jumlah_juri_menilai}/3 Juri menilai • Rata-rata/Juri: ${sum.rata_rata_juri}`;

    const chips = [1, 2, 3].map(j => {
        const sc = sum.nilai_juri && sum.nilai_juri[j];
        const isCurrent = j === sum.juri_id;
        return `
            <div class="rounded-xl p-2 text-center border ${sc ? (isCurrent ? 'bg-amber-500/15 border-amber-400/50' : 'bg-navy-950 border-emerald-500/30') : 'bg-navy-950/60 border-slate-800'}">
                <p class="text-[10px] font-bold uppercase ${isCurrent ? 'text-amber-300' : 'text-slate-400'}">Juri ${j}</p>
                <p class="text-sm font-black ${sc ? 'text-white' : 'text-slate-600'} mt-0.5">${sc ? sc.total_skor : '-'}</p>
            </div>
        `;
    }).join('');
    document.getElementById('summaryJudgeBreakdownChips').innerHTML = chips;

    // Cek apakah masih ada foto belum dinilai oleh juri ini
    const jId = sum.juri_id;
    const nextUnscored = lombaState.items.find(x => x.id !== sum.peserta_id && !(x.nilai_juri && x.nilai_juri[jId]));
    const btnNext = document.getElementById('btnNextUnscoredFoto');
    if (btnNext) {
        btnNext.classList.toggle('hidden', !nextUnscored);
    }

    box.classList.remove('hidden');
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

window.lanjutFotoBerikutnya = function () {
    const jId = getEffectiveJudgeId();
    if (!jId) return;
    const nextUnscored = lombaState.items.find(x => x.id !== lombaState.activeNilaiItemId && !(x.nilai_juri && x.nilai_juri[jId]));
    if (nextUnscored) {
        bukaModalNilaiFoto(nextUnscored.id);
    } else {
        tutupModalNilaiFoto();
    }
};

// =====================================================================
// 10. KLASEMEN & RANKING TERBAIK + KONTROL SUPER ADMIN + EXPORT CSV
// =====================================================================
window.setKlasemenSortMode = function (mode) {
    lombaState.klasemenSortMode = mode;
    const act = 'gold-gradient-btn px-3 py-1.5 rounded-lg text-[11px] font-extrabold';
    const inact = 'text-slate-400 hover:text-white px-3 py-1.5 rounded-lg text-[11px] font-bold';
    document.getElementById('btnSortKlasemenTotal').className = mode === 'total' ? act : inact;
    document.getElementById('btnSortKlasemenAvg').className = mode === 'avg' ? act : inact;
    renderKlasemen();
};

function renderRankBadge(rank, hasScore) {
    if (!hasScore) {
        return `<span class="inline-flex items-center justify-center px-2.5 py-1 rounded-lg bg-slate-800/80 text-slate-500 text-xs font-bold">-</span>`;
    }
    if (rank === 1) {
        return `<span class="inline-flex flex-col items-center justify-center px-2.5 py-1 rounded-xl bg-gradient-to-br from-yellow-300 via-amber-400 to-amber-600 text-navy-950 font-black text-[11px] shadow-md shadow-amber-500/25">🏆 JUARA 1</span>`;
    }
    if (rank === 2) {
        return `<span class="inline-flex flex-col items-center justify-center px-2.5 py-1 rounded-xl bg-gradient-to-br from-slate-100 via-slate-300 to-slate-400 text-navy-950 font-black text-[11px] shadow">🥈 JUARA 2</span>`;
    }
    if (rank === 3) {
        return `<span class="inline-flex flex-col items-center justify-center px-2.5 py-1 rounded-xl bg-gradient-to-br from-amber-600 via-orange-700 to-amber-900 text-amber-100 border border-amber-500/50 font-black text-[11px] shadow">🥉 JUARA 3</span>`;
    }
    return `<span class="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-navy-950 border border-slate-800 text-slate-300 font-extrabold text-xs">#${rank}</span>`;
}

function renderJudgeScoreCell(sc, isKelompok) {
    if (!sc) {
        return `<span class="text-xs text-slate-600 font-semibold">—</span>`;
    }
    const detail = isKelompok
        ? `K:${sc.skor_kostum} G:${sc.skor_gaya} Kp:${sc.skor_kekompakan}`
        : `K:${sc.skor_kostum} G:${sc.skor_gaya}`;
    return `
        <div class="inline-flex flex-col items-center">
            <span class="font-extrabold text-white text-sm">${sc.total_skor}</span>
            <span class="text-[10px] text-slate-400 whitespace-nowrap">${detail}</span>
        </div>
    `;
}

function renderLeaderboardTable(kategori, tbodyId, countId) {
    const tbody = document.getElementById(tbodyId);
    const countEl = document.getElementById(countId);
    if (!tbody) return;

    const isKelompok = kategori === 'Kelompok';
    const isSuperAdmin = lombaState.role === 'super_admin';
    const list = getSortedByCategory(kategori);

    if (countEl) {
        countEl.innerText = `${list.length} ${isKelompok ? 'Kelompok' : 'Peserta'}`;
    }

    const colSpan = isSuperAdmin ? 7 : 6;
    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="${colSpan}" class="py-10 px-4 text-center text-xs text-slate-500">Belum ada peserta pada kategori ${kategori}.</td></tr>`;
        return;
    }

    tbody.innerHTML = list.map((item, idx) => {
        const rank = idx + 1;
        const hasScore = (item.jumlah_juri_menilai || 0) > 0;
        const rowHighlight = hasScore && rank === 1
            ? 'bg-amber-500/10 border-l-4 border-l-amber-400'
            : (hasScore && rank === 2
                ? 'bg-slate-400/5 border-l-4 border-l-slate-300'
                : (hasScore && rank === 3
                    ? 'bg-orange-500/5 border-l-4 border-l-amber-700'
                    : 'hover:bg-slate-800/40'));

        const jmlJuri = item.jumlah_juri_menilai || 0;
        const juriWarn = jmlJuri < 3
            ? `<span class="text-[10px] font-bold text-amber-400">${jmlJuri}/3 Juri</span>`
            : `<span class="text-[10px] font-bold text-emerald-400">3/3 Juri ✓</span>`;

        return `
            <tr class="${rowHighlight} transition">
                <td class="py-3.5 px-4 text-center align-middle whitespace-nowrap">
                    ${renderRankBadge(rank, hasScore)}
                </td>
                <td class="py-3.5 px-4 align-middle">
                    <div class="flex items-center gap-3 min-w-[230px]">
                        <img src="${escHtml(item.foto_url)}" alt="${escHtml(item.nama_peserta)}" loading="lazy"
                            onclick="bukaLightboxFoto(${item.id})"
                            class="w-14 h-14 rounded-xl object-cover border border-slate-700 hover:border-amber-400 cursor-zoom-in shrink-0">
                        <div class="min-w-0">
                            <div class="flex items-center gap-1.5 flex-wrap mb-1">
                                <span class="inline-block text-[10px] font-extrabold text-amber-400 bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 rounded">${escHtml(item.no_tiket)}</span>
                                <span class="inline-block text-[10px] font-extrabold text-purple-200 bg-purple-500/15 border border-purple-400/35 px-2 py-0.5 rounded">Pose ${item.pose_ke || 1}</span>
                            </div>
                            <p class="font-extrabold text-white text-sm leading-tight truncate max-w-[200px] sm:max-w-[260px]">${escHtml(item.nama_peserta)}</p>
                            <p class="text-[11px] text-slate-400 truncate max-w-[200px] sm:max-w-[260px] mt-0.5">${escHtml(item.keterangan || 'Baju Adat Nusantara')}</p>
                            <button type="button" onclick="downloadFotoPeserta(${item.id}, this)"
                                class="mt-1.5 inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-sky-300 hover:text-sky-200 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 px-2 py-0.5 rounded-md transition">
                                Download Foto
                            </button>
                        </div>
                    </div>
                </td>
                <td class="py-3.5 px-3 text-center align-middle">${renderJudgeScoreCell(item.nilai_juri && item.nilai_juri[1], isKelompok)}</td>
                <td class="py-3.5 px-3 text-center align-middle">${renderJudgeScoreCell(item.nilai_juri && item.nilai_juri[2], isKelompok)}</td>
                <td class="py-3.5 px-3 text-center align-middle">${renderJudgeScoreCell(item.nilai_juri && item.nilai_juri[3], isKelompok)}</td>
                <td class="py-3.5 px-4 text-right align-middle whitespace-nowrap">
                    <p class="text-lg font-black ${hasScore ? 'text-amber-300' : 'text-slate-600'} leading-none">
                        ${hasScore ? item.akumulasi_total : '-'}
                        <span class="text-[10px] font-semibold text-slate-400">pts</span>
                    </p>
                    <p class="text-[11px] text-slate-300 font-semibold mt-1">
                        Rata-rata: ${hasScore ? item.rata_rata_juri : '-'}
                    </p>
                    <div class="mt-0.5">${juriWarn}</div>
                </td>
                ${isSuperAdmin ? `
                <td class="py-3.5 px-3 text-center align-middle whitespace-nowrap">
                    <button type="button" onclick="bukaModalKelolaNilaiAdmin(${item.id})"
                        class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-amber-500 hover:text-navy-950 border border-slate-700 text-slate-200 text-[11px] font-extrabold transition">
                        Edit / Reset
                    </button>
                </td>` : ''}
            </tr>
        `;
    }).join('');
}

window.renderKlasemen = function () {
    renderLeaderboardTable('Perorangan', 'tbodyKlasemenPerorangan', 'countKlasemenPerorangan');
    renderLeaderboardTable('Kelompok', 'tbodyKlasemenKelompok', 'countKlasemenKelompok');
};

// =====================================================================
// 11. MODAL SUPER ADMIN KELOLA / RESET NILAI & EXPORT CSV
// =====================================================================
window.bukaModalKelolaNilaiAdmin = function (pesertaId) {
    const item = lombaState.items.find(x => x.id === pesertaId);
    if (!item) return;

    lombaState.activeKelolaAdminId = pesertaId;
    const isKelompok = item.kategori === 'Kelompok';
    document.getElementById('kelolaNilaiAdminTitle').innerText = `${item.no_tiket} — ${item.nama_peserta} (${item.kategori})`;

    const body = document.getElementById('kelolaNilaiAdminBody');
    body.innerHTML = [1, 2, 3].map(j => {
        const sc = item.nilai_juri && item.nilai_juri[j];
        return `
            <div class="bg-navy-950 border border-slate-800 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <div class="flex items-center gap-2">
                        <span class="text-xs font-extrabold uppercase px-2 py-0.5 rounded border ${getRoleBadgeStyle(`juri_${j}`)}">Juri ${j}</span>
                        <span class="text-sm font-black ${sc ? 'text-white' : 'text-slate-500'}">${sc ? `${sc.total_skor} poin` : 'Belum Menilai'}</span>
                    </div>
                    ${sc ? `
                        <p class="text-[11px] text-slate-300 mt-1.5">
                            Kostum: <b>${sc.skor_kostum}</b> • Gaya: <b>${sc.skor_gaya}</b>${isKelompok ? ` • Kekompakan: <b>${sc.skor_kekompakan}</b>` : ''}
                        </p>
                        ${sc.catatan ? `<p class="text-[11px] text-slate-400 italic mt-0.5">"${escHtml(sc.catatan)}"</p>` : ''}
                    ` : ''}
                </div>
                <div class="flex items-center gap-2 shrink-0">
                    <button type="button" onclick="tutupModalKelolaNilaiAdmin(); bukaModalNilaiFoto(${item.id}, ${j})"
                        class="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold">
                        ${sc ? 'Edit' : 'Isi Nilai'}
                    </button>
                    ${sc ? `
                    <button type="button" onclick="resetNilaiDariAdmin(${j})"
                        class="px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-300 text-xs font-bold">
                        Reset
                    </button>` : ''}
                </div>
            </div>
        `;
    }).join('');

    const modal = document.getElementById('modalKelolaNilaiAdmin');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
};

window.tutupModalKelolaNilaiAdmin = function () {
    const modal = document.getElementById('modalKelolaNilaiAdmin');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
};

window.resetNilaiDariAdmin = async function (juriTarget) {
    const pesertaId = lombaState.activeKelolaAdminId;
    const item = lombaState.items.find(x => x.id === pesertaId);
    if (!item) return;

    const msg = juriTarget === 'all'
        ? `Reset SEMUA nilai juri untuk "${item.nama_peserta}"?`
        : `Reset nilai Juri ${juriTarget} untuk "${item.nama_peserta}"?`;
    if (!confirm(msg)) return;

    try {
        const resp = await fetch(`${API_URL_LOMBA}?action=resetScore`, {
            method: 'POST',
            headers: getLombaAuthHeaders(),
            body: JSON.stringify({
                action: 'resetScore',
                peserta_id: pesertaId,
                juri_id: juriTarget
            })
        });
        const data = await resp.json();
        if (data.status === 'success') {
            await loadLombaData();
            bukaModalKelolaNilaiAdmin(pesertaId);
        } else {
            alert(data.message || 'Gagal mereset nilai.');
        }
    } catch (err) {
        alert('Gangguan koneksi saat mereset nilai.');
    }
};

window.exportKlasemenCSV = function () {
    const rows = [
        ['Kategori', 'Peringkat', 'No Tiket', 'Pose', 'Nama Peserta / Kelompok', 'Keterangan Baju Nusantara',
         'Juri 1 Total', 'Juri 1 Rincian', 'Juri 2 Total', 'Juri 2 Rincian', 'Juri 3 Total', 'Juri 3 Rincian',
         'Jumlah Juri', 'Akumulasi Total', 'Rata-rata per Juri', 'Total Nilai Kostum']
    ];

    ['Perorangan', 'Kelompok'].forEach(kat => {
        const sorted = getSortedByCategory(kat);
        const isK = kat === 'Kelompok';
        sorted.forEach((item, idx) => {
            const fmtR = (j) => {
                const sc = item.nilai_juri && item.nilai_juri[j];
                if (!sc) return '-';
                return isK
                    ? `Kostum:${sc.skor_kostum} Gaya:${sc.skor_gaya} Kompak:${sc.skor_kekompakan}`
                    : `Kostum:${sc.skor_kostum} Gaya:${sc.skor_gaya}`;
            };
            const fmtT = (j) => (item.nilai_juri && item.nilai_juri[j]) ? item.nilai_juri[j].total_skor : 0;

            rows.push([
                kat,
                idx + 1,
                item.no_tiket,
                `Pose ${item.pose_ke || 1}`,
                item.nama_peserta,
                item.keterangan || '',
                fmtT(1), fmtR(1),
                fmtT(2), fmtR(2),
                fmtT(3), fmtR(3),
                item.jumlah_juri_menilai || 0,
                item.akumulasi_total || 0,
                item.rata_rata_juri || 0,
                item.total_kostum || 0
            ]);
        });
    });

    const csvText = '\uFEFF' + rows.map(r =>
        r.map(val => `"${String(val == null ? '' : val).replace(/"/g, '""')}"`).join(',')
    ).join('\r\n');

    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Klasemen_Lomba_Foto_Nusantara_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
};
