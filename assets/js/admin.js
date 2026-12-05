/* ===================================================
   FITUR ADMIN DASHBOARD (100 PERFORMANCE, FULL ROW CLICK
   & FITUR CEK / PRINT ULANG E-TIKET NATAL)
=================================================== */
const API_URL_NATAL = '/api/natal';
let adminDataCache = { Pagi: [], Sore: [] };
let currentAdminTab = 'Pagi';
let adminPasswordTemp = "";

let currentRowKelola = null;
let currentSesiKelola = null;
let filterSesiTiket = 'Semua';
let currentTicketMeta = { sesi: 'Pagi', noUrut: '000', nama: 'Tiket' };

document.addEventListener("DOMContentLoaded", () => {
    initLoginPanitiaSlider();
});

// Slideshow pintar: Foto ke-2 baru dimuat saat dibutuhkan agar LCP cepat
function initLoginPanitiaSlider() {
    const img1 = document.getElementById('bgPanitia1');
    const img2 = document.getElementById('bgPanitia2');
    const dot1 = document.getElementById('dotSlide1');
    const dot2 = document.getElementById('dotSlide2');
    if (!img1 || !img2) return;

    let showFirst = true;
    let img2Loaded = false;

    setInterval(() => {
        const loginScreen = document.getElementById('admin-login-screen');
        if (loginScreen && loginScreen.classList.contains('hidden')) return;

        if (!img2Loaded) {
            img2Loaded = true;
            const vercelSrc = img2.getAttribute('data-vercel-src');
            const rawSrc = img2.getAttribute('data-raw-src');
            img2.onerror = function () {
                if (this.src.includes('_next') && rawSrc) {
                    this.src = rawSrc;
                } else {
                    this.style.display = 'none';
                }
            };
            img2.src = vercelSrc || rawSrc;
        }

        showFirst = !showFirst;
        if (showFirst) {
            img1.style.opacity = '0.75';
            img2.style.opacity = '0';
            if (dot1 && dot2) {
                dot1.className = 'w-5 h-1.5 rounded-full bg-amber-300';
                dot2.className = 'w-1.5 h-1.5 rounded-full bg-white/40';
            }
        } else {
            img1.style.opacity = '0';
            img2.style.opacity = '0.75';
            if (dot1 && dot2) {
                dot2.className = 'w-5 h-1.5 rounded-full bg-amber-300';
                dot1.className = 'w-1.5 h-1.5 rounded-full bg-white/40';
            }
        }
    }, 5000);
}

// Helper: Bersihkan tag internal [MANUAL FOH] / [EDIT ...]
function bersihkanNamaJemaat(nama) {
    return String(nama || '').replace(/\[MANUAL FOH\]|\[EDIT.*?\]/gi, '').trim();
}

// Helper: Format nomor WA ke 62xxx
function formatNomorWA(waRaw) {
    let waBersih = String(waRaw || '').replace(/\D/g, '');
    if (waBersih.startsWith('0')) {
        waBersih = '62' + waBersih.substring(1);
    } else if (waBersih.startsWith('8')) {
        waBersih = '62' + waBersih;
    }
    return waBersih;
}

// Toggle Password Menggunakan Ikon Mata SVG
window.toggleLihatPass = function () {
    const input = document.getElementById('inputPassAdmin');
    const eyeOpen = document.getElementById('eyeIconOpen');
    const eyeClosed = document.getElementById('eyeIconClosed');
    if (!input || !eyeOpen || !eyeClosed) return;

    if (input.type === 'password') {
        input.type = 'text';
        eyeOpen.classList.add('hidden');
        eyeClosed.classList.remove('hidden');
    } else {
        input.type = 'password';
        eyeClosed.classList.add('hidden');
        eyeOpen.classList.remove('hidden');
    }
};

// Proses Login
window.submitLoginAdmin = async function (e) {
    e.preventDefault();
    const input = document.getElementById('inputPassAdmin');
    const btn = document.getElementById('btnSubmitLogin');
    const errMsg = document.getElementById('loginErrorMsg');
    const card = document.getElementById('loginCard');

    const passVal = input.value.trim();
    if (!passVal) return;

    adminPasswordTemp = passVal;
    errMsg.classList.add('hidden');
    card.classList.remove('shake');
    btn.disabled = true;
    btn.innerText = 'Memverifikasi Akses...';

    try {
        const response = await fetch(API_URL_NATAL + '?action=getAdminData&pass=' + encodeURIComponent(adminPasswordTemp));
        const data = await response.json();

        if (data.status === 'success') {
            adminDataCache.Pagi = data.pagi || [];
            adminDataCache.Sore = data.sore || [];

            document.getElementById('admin-login-screen').classList.add('hidden');
            document.getElementById('admin-dashboard').classList.remove('hidden');

            const headerBanner = document.getElementById('headerBannerPanitia');
            if (headerBanner && headerBanner.dataset.src && !headerBanner.getAttribute('src')) {
                headerBanner.src = headerBanner.dataset.src;
            }

            renderAdminTable();
            if (typeof window.onSuperAdminLoggedIn === 'function') {
                window.onSuperAdminLoggedIn(adminPasswordTemp);
            }
        } else {
            errMsg.innerText = "Akses Ditolak: Kata sandi tidak sesuai, tanya Ka Yos.";
            errMsg.classList.remove('hidden');
            card.classList.add('shake');
            input.value = '';
            input.focus();
        }
    } catch (err) {
        errMsg.innerText = "Gagal terhubung ke server.";
        errMsg.classList.remove('hidden');
    } finally {
        btn.disabled = false;
        btn.innerText = 'Masuk ke Dashboard';
    }
};

window.keluarAdmin = function () {
    adminPasswordTemp = "";
    adminDataCache = { Pagi: [], Sore: [] };
    if (typeof window.resetLombaSession === 'function') {
        window.resetLombaSession();
    }
    document.getElementById('admin-dashboard').classList.add('hidden');
    const loginScreen = document.getElementById('admin-login-screen');
    const input = document.getElementById('inputPassAdmin');
    loginScreen.classList.remove('hidden');
    if (input) {
        input.value = '';
        input.focus();
    }
};

window.resetPencarianAdmin = function () {
    const searchInput = document.getElementById('adminSearchInput');
    if (searchInput) {
        searchInput.value = '';
        renderAdminTable();
        searchInput.focus();
    }
};

window.loadAdminData = async function () {
    const btnRefresh = document.getElementById('btnRefreshAdmin');
    const tbody = document.getElementById('tabelAdminBody');

    if (btnRefresh) {
        btnRefresh.disabled = true;
        btnRefresh.innerText = 'Sinkronisasi...';
    }
    if (tbody) {
        tbody.innerHTML = `<tr><td colspan="6" class="p-10 text-center text-amber-400 font-bold text-xs uppercase tracking-widest">Sinkronisasi Database...</td></tr>`;
    }

    try {
        const response = await fetch(API_URL_NATAL + '?action=getAdminData&pass=' + encodeURIComponent(adminPasswordTemp));
        const data = await response.json();

        if (data.status === 'success') {
            adminDataCache.Pagi = data.pagi || [];
            adminDataCache.Sore = data.sore || [];
            renderAdminTable();
            if (typeof window.onSuperAdminLoggedIn === 'function') {
                window.onSuperAdminLoggedIn(adminPasswordTemp);
            }
        } else {
            keluarAdmin();
        }
    } catch (err) {
        alert("Gagal terhubung ke database Supabase.");
    } finally {
        if (btnRefresh) {
            btnRefresh.disabled = false;
            btnRefresh.innerText = 'Refresh Data';
        }
    }
};

window.switchAdminTab = function (sesi) {
    currentAdminTab = sesi;
    const tabPagi = document.getElementById('tabAdminPagi');
    const tabSore = document.getElementById('tabAdminSore');
    const activeClass = "gold-gradient-btn px-4 sm:px-5 py-2.5 rounded-lg font-extrabold text-xs tracking-wide shadow";
    const inactiveClass = "hover:bg-slate-800/60 text-slate-400 px-4 sm:px-5 py-2.5 rounded-lg font-bold text-xs tracking-wide";

    if (sesi === 'Pagi') {
        tabPagi.className = activeClass;
        tabSore.className = inactiveClass;
    } else {
        tabSore.className = activeClass;
        tabPagi.className = inactiveClass;
    }
    renderAdminTable();
};

window.renderAdminTable = function () {
    const tbody = document.getElementById('tabelAdminBody');
    const dataSesi = adminDataCache[currentAdminTab] || [];
    const searchInput = document.getElementById('adminSearchInput');
    const btnClear = document.getElementById('btnClearSearch');
    const searchTerm = searchInput ? searchInput.value.toLowerCase() : '';

    if (btnClear) {
        if (searchTerm.length > 0) btnClear.classList.remove('hidden');
        else btnClear.classList.add('hidden');
    }

    let totalDaftar = 0;
    let totalHadir = 0;
    let totalBatal = 0;

    dataSesi.forEach(item => {
        totalDaftar += Number(item.jumlah) || 0;
        totalHadir += Number(item.jmlHadir || 0);
        totalBatal += Number(item.jmlBatal || 0);
    });

    document.getElementById('adminTotalDaftar').innerHTML = `${totalDaftar} <span class="text-xs font-medium text-slate-400">Dewasa</span>`;
    document.getElementById('adminTotalHadir').innerHTML = `${totalHadir} <span class="text-xs font-medium text-slate-400">Hadir</span>`;
    document.getElementById('adminTotalBatal').innerHTML = `${totalBatal} <span class="text-xs font-medium text-slate-400">Batal</span>`;
    document.getElementById('adminBelumHadir').innerHTML = `${Math.max(0, totalDaftar - totalHadir - totalBatal)} <span class="text-xs font-medium text-slate-400">Sisa</span>`;

    const filteredData = dataSesi.filter(item => {
        const noUrutStr = String(item.noUrut).padStart(3, '0');
        const nama = (item.nama || '').toLowerCase();
        const anggota = (item.anggota || '').toLowerCase();
        return noUrutStr.includes(searchTerm) || nama.includes(searchTerm) || anggota.includes(searchTerm);
    });

    renderStatistik(filteredData);
    tbody.innerHTML = '';

    if (filteredData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="p-10 text-center text-slate-500 text-xs font-medium">Tidak ada data yang sesuai dengan pencarian.</td></tr>`;
    } else {
        filteredData.forEach(item => {
            let btnClass = "bg-slate-800/90 group-hover:bg-amber-500 text-slate-200 group-hover:text-black border border-slate-700 group-hover:border-amber-400";
            let btnText = `Check-In`;
            let rowAccent = "border-l-4 border-l-transparent";
            let mobileStatusDot = `<span class="inline-block w-2 h-2 rounded-full bg-slate-600" title="Belum Hadir"></span>`;

            if (item.jmlHadir > 0) {
                btnClass = "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30";
                btnText = `Hadir (${item.jmlHadir}/${item.jumlah})`;
                rowAccent = "border-l-4 border-l-emerald-500 bg-emerald-950/10";
                mobileStatusDot = `<span class="inline-block w-2 h-2 rounded-full bg-emerald-400" title="Sudah Hadir"></span>`;
            }
            if (item.jmlBatal === item.jumlah && item.jumlah > 0) {
                btnClass = "bg-red-500/15 text-red-400 border border-red-500/30";
                btnText = `Batal`;
                rowAccent = "border-l-4 border-l-red-500 bg-red-950/10 opacity-75";
                mobileStatusDot = `<span class="inline-block w-2 h-2 rounded-full bg-red-400" title="Batal"></span>`;
            }

            const waBersih = formatNomorWA(item.wa);
            const hasValidWA = waBersih.length >= 9;

            tbody.innerHTML += `
              <tr onclick="bukaModalKelola(${item.row})" class="row-interactive group hover:bg-slate-800/50 ${rowAccent}">
                <td class="py-4 px-4 text-center">
                  <div class="inline-flex items-center justify-center gap-1.5 bg-navy-950 border border-slate-800 group-hover:border-amber-500/50 px-2.5 py-1.5 rounded-lg">
                    ${mobileStatusDot}
                    <span class="font-extrabold text-amber-400 text-sm tracking-tight">#${String(item.noUrut).padStart(3, '0')}</span>
                  </div>
                </td>
                <td class="py-4 px-4">
                  <div class="flex items-center gap-2 flex-wrap">
                    <p class="font-bold text-white group-hover:text-amber-300 text-sm">
                      ${bersihkanNamaJemaat(item.nama)}
                    </p>
                    ${item.nama.includes('[MANUAL FOH]')
                      ? `<span class="bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider">Manual FOH</span>`
                      : ''}
                    ${item.nama.includes('[EDIT')
                      ? `<span class="bg-blue-500/15 text-blue-400 border border-blue-500/30 text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider">Revisi Data</span>`
                      : ''}
                  </div>
                  <p class="text-xs text-slate-400 mt-1 max-w-[240px] sm:max-w-[320px] truncate" title="${item.anggota}">
                    ${item.anggota && item.anggota !== '-' ? `+ ${item.anggota}` : 'Pendaftar Tunggal'}
                  </p>
                </td>
                <td class="py-4 px-4 text-center">
                  <span class="bg-navy-950 border border-slate-800 px-3 py-1 rounded-md text-white font-bold text-xs">${item.jumlah} Dewasa</span>
                  ${item.anak > 0 ? `<p class="text-[10px] text-slate-400 mt-1.5 font-semibold">Anak: <span class="text-amber-400 font-bold">${item.anak}</span></p>` : ''}
                </td>
                <td class="py-4 px-4 font-semibold text-slate-300 text-xs">${item.kendaraan}</td>
                <td class="py-4 px-4 text-slate-300 text-xs">
                  ${hasValidWA
                    ? `<a href="https://wa.me/${waBersih}" target="_blank" onclick="event.stopPropagation()" class="hover:text-emerald-400 underline decoration-slate-700 hover:decoration-emerald-400 underline-offset-4 font-medium">
                         ${item.wa}
                       </a>`
                    : `<span class="text-slate-600">-</span>`}
                </td>
                <td class="py-4 px-4 text-center">
                  <button type="button" onclick="event.stopPropagation(); bukaModalKelola(${item.row})" class="${btnClass} px-4 py-2 rounded-lg font-bold text-xs w-32">
                    ${btnText}
                  </button>
                </td>
              </tr>
            `;
        });
    }
};

function renderStatistik(data) {
    let totalAnak = 0, mobil = 0, motor = 0, umum = 0;

    (data || []).forEach(item => {
        totalAnak += parseInt(item.anak) || 0;
        let ken = String(item.kendaraan || "").toLowerCase();
        if (ken.includes("mobil")) mobil++;
        else if (ken.includes("umum")) umum++;
        else if (ken.includes("motor")) {
            let match = ken.match(/\((\d+)\)/);
            motor += (match && match[1]) ? parseInt(match[1]) : 1;
        }
    });

    const statsContainer = document.getElementById('adminStats');
    if (statsContainer) {
        statsContainer.innerHTML = `
            <div class="bg-navy-900/90 border border-slate-800 p-4 rounded-xl flex flex-col justify-between">
                <div class="flex items-center justify-between mb-2">
                    <span class="text-slate-400 text-[10px] font-bold uppercase tracking-wider">Anak (≤12 Thn)</span>
                    <span class="w-2 h-2 rounded-full bg-amber-400"></span>
                </div>
                <h3 class="text-2xl font-extrabold text-white leading-none">${totalAnak}</h3>
            </div>
            <div class="bg-navy-900/90 border border-slate-800 p-4 rounded-xl flex flex-col justify-between">
                <div class="flex items-center justify-between mb-2">
                    <span class="text-slate-400 text-[10px] font-bold uppercase tracking-wider">Unit Mobil</span>
                    <span class="w-2 h-2 rounded-full bg-blue-400"></span>
                </div>
                <h3 class="text-2xl font-extrabold text-white leading-none">${mobil}</h3>
            </div>
            <div class="bg-navy-900/90 border border-slate-800 p-4 rounded-xl flex flex-col justify-between">
                <div class="flex items-center justify-between mb-2">
                    <span class="text-slate-400 text-[10px] font-bold uppercase tracking-wider">Unit Motor</span>
                    <span class="w-2 h-2 rounded-full bg-orange-400"></span>
                </div>
                <h3 class="text-2xl font-extrabold text-white leading-none">${motor}</h3>
            </div>
            <div class="bg-navy-900/90 border border-slate-800 p-4 rounded-xl flex flex-col justify-between">
                <div class="flex items-center justify-between mb-2">
                    <span class="text-slate-400 text-[10px] font-bold uppercase tracking-wider">Kendaraan Umum</span>
                    <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
                </div>
                <h3 class="text-2xl font-extrabold text-white leading-none">${umum}</h3>
            </div>
        `;
    }
}

// ===================================================
// MODAL KELOLA KEHADIRAN (CHECK-IN)
// ===================================================
window.bukaModalKelola = function (rowIndex) {
    const item = adminDataCache[currentAdminTab].find(x => x.row === rowIndex);
    if (!item) return;

    currentRowKelola = item.row;
    currentSesiKelola = currentAdminTab;

    document.getElementById('kelolaTitle').innerText = `Tiket #${String(item.noUrut).padStart(3, '0')} — ${bersihkanNamaJemaat(item.nama)}`;

    let names = [{ type: 'Pendaftar Utama', name: bersihkanNamaJemaat(item.nama) }];
    if (item.anggota && item.anggota !== '-') {
        item.anggota.split(',').forEach(ang => {
            names.push({ type: 'Anggota Rombongan', name: ang.trim() });
        });
    }

    let existingStatus = {};
    try { existingStatus = item.statusDetail ? JSON.parse(item.statusDetail) : {}; } catch (e) { }

    const list = document.getElementById('kelolaList');
    list.innerHTML = '';

    names.forEach((person, idx) => {
        const currentStatus = existingStatus[idx] || 'Belum';
        list.innerHTML += `
            <div class="bg-navy-950 p-3.5 rounded-xl border border-slate-800 flex justify-between items-center gap-4">
                <div class="overflow-hidden">
                    <p class="text-[10px] text-amber-400 font-bold uppercase tracking-wider">${person.type}</p>
                    <p class="text-white font-bold text-sm truncate mt-0.5">${person.name}</p>
                </div>
                <select id="status_${idx}" class="status-select-item bg-navy-900 border border-slate-700 text-xs font-bold text-white rounded-lg px-3 py-2.5 focus:border-amber-500 outline-none cursor-pointer shrink-0">
                    <option value="Belum" ${currentStatus === 'Belum' ? 'selected' : ''}>Belum Hadir</option>
                    <option value="Hadir" ${currentStatus === 'Hadir' ? 'selected' : ''}>Hadir</option>
                    <option value="Batal" ${currentStatus === 'Batal' ? 'selected' : ''}>Batal</option>
                </select>
            </div>
        `;
    });

    const modal = document.getElementById('modalKelola');
    const box = document.getElementById('boxKelola');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    setTimeout(() => { modal.classList.remove('opacity-0'); box.classList.remove('scale-95'); box.classList.add('scale-100'); }, 10);
};

window.bukaTiketDariKelola = function () {
    if (!currentRowKelola || !currentSesiKelola) return;
    tutupModalKelola();
    setTimeout(() => {
        bukaPreviewTiket(currentSesiKelola, currentRowKelola);
    }, 220);
};

window.setSemuaStatusKelola = function (statusValue) {
    document.querySelectorAll('#kelolaList .status-select-item').forEach(sel => {
        sel.value = statusValue;
    });
};

window.tutupModalKelola = function () {
    const modal = document.getElementById('modalKelola');
    const box = document.getElementById('boxKelola');
    modal.classList.add('opacity-0');
    box.classList.remove('scale-100');
    box.classList.add('scale-95');
    setTimeout(() => { modal.classList.add('hidden'); modal.classList.remove('flex'); }, 200);
};

window.simpanKelola = async function () {
    const item = adminDataCache[currentSesiKelola].find(x => x.row === currentRowKelola);
    const btn = document.getElementById('btnSimpanKelola');
    btn.innerText = `Menyimpan...`;
    btn.disabled = true;

    let namesCount = 1 + (item.anggota && item.anggota !== '-' ? item.anggota.split(',').length : 0);
    let statusDetail = {};
    let jmlHadir = 0;
    let jmlBatal = 0;

    for (let i = 0; i < namesCount; i++) {
        let val = document.getElementById(`status_${i}`).value;
        statusDetail[i] = val;
        if (val === 'Hadir') jmlHadir++;
        if (val === 'Batal') jmlBatal++;
    }

    const formData = new URLSearchParams();
    formData.append('action', 'markArrived');
    formData.append('sesi', currentSesiKelola);
    formData.append('row', currentRowKelola);
    formData.append('statusDetail', JSON.stringify(statusDetail));
    formData.append('jmlHadir', jmlHadir);
    formData.append('jmlBatal', jmlBatal);

    try {
        const res = await fetch(API_URL_NATAL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: formData
        });
        const result = await res.json();

        if (result.status === 'success') {
            item.statusDetail = JSON.stringify(statusDetail);
            item.jmlHadir = jmlHadir;
            item.jmlBatal = jmlBatal;
            renderAdminTable();
            tutupModalKelola();
        } else {
            alert("Gagal mencatat data ke database.");
        }
    } catch (e) {
        alert("Gangguan koneksi internet.");
    } finally {
        btn.innerText = `Simpan Kehadiran`;
        btn.disabled = false;
    }
};

// ===================================================
// FITUR BARU: CEK, PREVIEW, DOWNLOAD & PRINT E-TIKET
// ===================================================
function ensureHtml2CanvasLoaded() {
    return new Promise((resolve, reject) => {
        if (window.html2canvas) return resolve();
        const script = document.createElement('script');
        script.src = "https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js";
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("Gagal memuat library html2canvas."));
        document.head.appendChild(script);
    });
}

window.bukaModalCariTiket = function () {
    const modal = document.getElementById('modalCariTiket');
    const box = document.getElementById('boxCariTiket');
    const input = document.getElementById('inputCariTiket');

    if (input) input.value = '';
    setFilterSesiTiket('Semua');

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    setTimeout(() => {
        modal.classList.remove('opacity-0');
        box.classList.remove('scale-95');
        box.classList.add('scale-100');
        if (input) input.focus();
    }, 10);
};

window.tutupModalCariTiket = function () {
    const modal = document.getElementById('modalCariTiket');
    const box = document.getElementById('boxCariTiket');
    modal.classList.add('opacity-0');
    box.classList.remove('scale-100');
    box.classList.add('scale-95');
    setTimeout(() => { modal.classList.add('hidden'); modal.classList.remove('flex'); }, 200);
};

window.setFilterSesiTiket = function (sesi) {
    filterSesiTiket = sesi;
    const activeCls = "gold-gradient-btn px-3.5 py-1.5 rounded-lg text-[11px] font-extrabold uppercase tracking-wider";
    const inactiveCls = "bg-navy-950 border border-slate-800 text-slate-400 hover:text-white px-3.5 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider";

    document.getElementById('filterTiketSemua').className = sesi === 'Semua' ? activeCls : inactiveCls;
    document.getElementById('filterTiketPagi').className = sesi === 'Pagi' ? activeCls : inactiveCls;
    document.getElementById('filterTiketSore').className = sesi === 'Sore' ? activeCls : inactiveCls;

    renderHasilCariTiket();
};

window.renderHasilCariTiket = function () {
    const container = document.getElementById('listHasilCariTiket');
    const query = (document.getElementById('inputCariTiket')?.value || '').toLowerCase().trim();
    if (!container) return;

    let gabungan = [];
    if (filterSesiTiket === 'Semua' || filterSesiTiket === 'Pagi') {
        (adminDataCache.Pagi || []).forEach(item => gabungan.push({ ...item, _sesi: 'Pagi' }));
    }
    if (filterSesiTiket === 'Semua' || filterSesiTiket === 'Sore') {
        (adminDataCache.Sore || []).forEach(item => gabungan.push({ ...item, _sesi: 'Sore' }));
    }

    const hasil = gabungan.filter(item => {
        if (!query) return true;
        const noStr = String(item.noUrut).padStart(3, '0');
        const nama = (item.nama || '').toLowerCase();
        const anggota = (item.anggota || '').toLowerCase();
        const wa = String(item.wa || '').toLowerCase();
        return noStr.includes(query) || nama.includes(query) || anggota.includes(query) || wa.includes(query);
    });

    container.innerHTML = '';

    if (hasil.length === 0) {
        container.innerHTML = `<p class="text-center text-slate-500 text-xs py-8">Data jemaat tidak ditemukan.</p>`;
        return;
    }

    // Batasi render maksimal 40 item sekaligus agar pencarian di HP tetap instan
    hasil.slice(0, 40).forEach(item => {
        const noPad = String(item.noUrut).padStart(3, '0');
        const namaBersih = bersihkanNamaJemaat(item.nama);
        const badgeSesi = item._sesi === 'Pagi'
            ? `<span class="bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold px-2 py-0.5 rounded uppercase">Sesi I</span>`
            : `<span class="bg-blue-500/15 text-blue-300 border border-blue-500/30 text-[10px] font-bold px-2 py-0.5 rounded uppercase">Sesi II</span>`;

        container.innerHTML += `
            <div onclick="bukaPreviewTiket('${item._sesi}', ${item.row})"
                class="cursor-pointer bg-navy-950 hover:bg-slate-800/80 border border-slate-800 hover:border-amber-500/50 rounded-xl p-3.5 flex items-center justify-between gap-3">
                <div class="overflow-hidden">
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="font-extrabold text-amber-400 text-sm">#${noPad}</span>
                        ${badgeSesi}
                        <span class="font-bold text-white text-sm truncate">${namaBersih}</span>
                    </div>
                    <p class="text-[11px] text-slate-400 truncate mt-1">
                        ${item.jumlah} Orang ${item.anak > 0 ? `• ${item.anak} Anak` : ''} • ${item.anggota && item.anggota !== '-' ? item.anggota : 'Pendaftar Tunggal'}
                    </p>
                </div>
                <span class="shrink-0 text-[11px] font-extrabold uppercase tracking-wider text-amber-400 bg-amber-500/10 border border-amber-500/25 px-3 py-1.5 rounded-lg">
                    Lihat
                </span>
            </div>
        `;
    });

    if (hasil.length > 40) {
        container.innerHTML += `<p class="text-center text-slate-500 text-[11px] pt-2">Menampilkan 40 dari ${hasil.length} data. Ketik nama atau no urut untuk mempersempit hasil.</p>`;
    }
};

window.bukaPreviewTiket = function (sesi, rowIndex) {
    const item = (adminDataCache[sesi] || []).find(x => x.row === rowIndex);
    if (!item) return;

    const noPad = String(item.noUrut).padStart(3, '0');
    const namaBersih = bersihkanNamaJemaat(item.nama);
    const labelSesi = sesi === 'Pagi' ? 'SESI I (09.30)' : 'SESI II (16.00)';
    const anakVal = parseInt(item.anak) || 0;

    currentTicketMeta = { sesi, noUrut: noPad, nama: namaBersih };

    document.getElementById('adminTiketNoUrut').innerText = noPad;
    document.getElementById('adminTiketSesi').innerText = labelSesi;
    document.getElementById('adminTiketNama').innerText = namaBersih;
    document.getElementById('adminTiketJumlah').innerText = `${item.jumlah} Orang`;
    document.getElementById('adminTiketAnak').innerText = anakVal > 0 ? `${anakVal} Orang` : '-';
    document.getElementById('adminTiketKendaraan').innerText = item.kendaraan || '-';
    document.getElementById('adminTiketAnggota').innerText = item.anggota || '-';

    // Siapkan tombol WA jika jemaat punya nomor WA valid
    const btnWA = document.getElementById('btnKirimWATiket');
    const waBersih = formatNomorWA(item.wa);
    if (btnWA) {
        if (waBersih.length >= 9) {
            const pesanWA = `Shalom ${namaBersih}, berikut kami kirimkan kembali E-Tiket Natal GPdI Impact 2026 (${labelSesi} - Nomor Urut #${noPad}). Mohon ditunjukkan kepada tim Usher saat kedatangan. Tuhan memberkati!`;
            btnWA.href = `https://wa.me/${waBersih}?text=${encodeURIComponent(pesanWA)}`;
            btnWA.classList.remove('hidden');
        } else {
            btnWA.classList.add('hidden');
        }
    }

    tutupModalCariTiket();

    const modal = document.getElementById('modalPrintTiket');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    setTimeout(() => { modal.classList.remove('opacity-0'); }, 10);
};

window.tutupPreviewTiket = function () {
    const modal = document.getElementById('modalPrintTiket');
    modal.classList.add('opacity-0');
    setTimeout(() => { modal.classList.add('hidden'); modal.classList.remove('flex'); }, 200);
};

window.downloadTiketAdmin = async function () {
    const btn = document.getElementById('btnDownloadTiketAdmin');
    if (btn) {
        btn.disabled = true;
        btn.innerText = 'Menyiapkan Gambar Tiket...';
    }

    try {
        await ensureHtml2CanvasLoaded();
        const area = document.getElementById('areaPrintTiket');
        const scaleValue = window.innerWidth < 768 ? 2 : 2.5;

        const canvas = await html2canvas(area, {
            scale: scaleValue,
            useCORS: true,
            backgroundColor: '#ffffff',
            logging: false
        });

        const safeName = currentTicketMeta.nama.replace(/[^a-zA-Z0-9]/g, '_');
        const link = document.createElement('a');
        link.href = canvas.toDataURL('image/png');
        link.download = `ETiket_${currentTicketMeta.sesi}_${currentTicketMeta.noUrut}_${safeName}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    } catch (err) {
        alert("Gagal mengunduh tiket: " + err.message);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerText = 'Download E-Tiket (PNG)';
        }
    }
};

window.printTiketAdmin = function () {
    window.print();
};
