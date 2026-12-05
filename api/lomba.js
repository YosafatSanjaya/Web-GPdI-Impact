export const config = {
    api: {
        bodyParser: {
            sizeLimit: '4mb'
        }
    }
};

export default async function handler(req, res) {
    const crypto = require('crypto');

    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_KEY = process.env.SUPABASE_KEY;
    const STORAGE_BUCKET = 'lomba-foto-nusantara';

    // Hash Password Admin Utama (konsisten dengan api/natal.js)
    const ADMIN_TARGET_HASH = "466a940303ae3d0f255e1e3a4f3df0c0a2c4401d1f77313232a92c9cbc1c5639";

    // PIN / Password Akses Peran Lomba Foto (dapat dioverride lewat Environment Variables Vercel)
    const ROLE_PINS = {
        cameraman: process.env.PIN_CAMERAMAN || "natal26",
        juri_1: process.env.PIN_JURI_1 || "natal26",
        juri_2: process.env.PIN_JURI_2 || "natal26",
        juri_3: process.env.PIN_JURI_3 || "natal26",
        super_admin: process.env.PIN_SUPER_ADMIN || "natal26"
    };
    const MAX_POSES_PER_TICKET = 2;

    const ROLE_META = {
        cameraman: { label: 'Cameraman', juriId: null },
        juri_1: { label: 'Juri 1', juriId: 1 },
        juri_2: { label: 'Juri 2', juriId: 2 },
        juri_3: { label: 'Juri 3', juriId: 3 },
        super_admin: { label: 'Super Admin', juriId: null }
    };

    if (!SUPABASE_URL || !SUPABASE_KEY) {
        return res.status(500).json({
            status: 'error',
            message: 'Konfigurasi SUPABASE_URL atau SUPABASE_KEY belum diatur di server.'
        });
    }

    const supabaseHeaders = {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json'
    };

    function sha256(str) {
        return crypto.createHash('sha256').update(String(str || '')).digest('hex');
    }

    function safeEqualHash(a, b) {
        const bufA = Buffer.from(String(a || ''), 'utf8');
        const bufB = Buffer.from(String(b || ''), 'utf8');
        if (bufA.length !== bufB.length) return false;
        return crypto.timingSafeEqual(bufA, bufB);
    }

    function parseBody(reqObj) {
        if (!reqObj.body) return {};
        if (typeof reqObj.body === 'string') {
            try {
                return JSON.parse(reqObj.body);
            } catch (e) {
                return Object.fromEntries(new URLSearchParams(reqObj.body));
            }
        }
        return reqObj.body;
    }

    function authenticateRequest(roleInput, pinInput, adminPassInput) {
        const role = String(roleInput || '').trim().toLowerCase();
        const pin = String(pinInput || '').trim();
        const adminPass = String(adminPassInput || '').trim();

        // 1. Jika membawa password Admin Utama yang valid -> otomatis Super Admin
        if (adminPass && safeEqualHash(sha256(adminPass), ADMIN_TARGET_HASH)) {
            if (role && ROLE_META[role] && role !== 'super_admin' && !pin) {
                // Super Admin ingin masuk ke dashboard dengan peran super_admin secara default
            }
            if (!role || role === 'super_admin') {
                return {
                    ok: true,
                    role: 'super_admin',
                    label: ROLE_META.super_admin.label,
                    juriId: null
                };
            }
        }

        // 2. Autentikasi menggunakan Role + PIN
        if (!ROLE_META[role]) {
            return { ok: false, message: 'Peran tidak valid.' };
        }

        const expectedPin = ROLE_PINS[role];
        if (!pin) {
            return { ok: false, message: 'PIN akses wajib diisi.' };
        }

        // Khusus super_admin: terima PIN_SUPER_ADMIN ATAU password admin utama
        if (role === 'super_admin') {
            const matchPin = safeEqualHash(sha256(pin), sha256(expectedPin));
            const matchAdminPass = safeEqualHash(sha256(pin), ADMIN_TARGET_HASH);
            if (!matchPin && !matchAdminPass) {
                return { ok: false, message: 'PIN / Password Super Admin tidak sesuai.' };
            }
        } else {
            if (!safeEqualHash(sha256(pin), sha256(expectedPin))) {
                return { ok: false, message: `PIN untuk ${ROLE_META[role].label} tidak sesuai.` };
            }
        }

        return {
            ok: true,
            role,
            label: ROLE_META[role].label,
            juriId: ROLE_META[role].juriId
        };
    }

    function getAuthFromReq(reqObj, body) {
        const role = reqObj.headers['x-lomba-role'] || reqObj.query.role || body.role || '';
        const pin = reqObj.headers['x-lomba-pin'] || reqObj.query.pin || body.pin || '';
        const adminPass = reqObj.headers['x-admin-pass'] || reqObj.query.adminPass || body.adminPass || '';
        return authenticateRequest(role, pin, adminPass);
    }

    async function parseSupabaseError(response, fallbackMsg) {
        try {
            const txt = await response.text();
            if (!txt) return fallbackMsg;
            try {
                const json = JSON.parse(txt);
                return json.message || json.error || json.hint || fallbackMsg;
            } catch (e) {
                return txt.slice(0, 200);
            }
        } catch (e) {
            return fallbackMsg;
        }
    }

    function buildScoreSummary(peserta, scoresList) {
        const nilaiJuri = { 1: null, 2: null, 3: null };
        let jumlahJuri = 0;
        let akumulasiTotal = 0;
        let totalKostum = 0;
        let totalGaya = 0;
        let totalKekompakan = 0;
        const isKelompok = peserta.kategori === 'Kelompok';
        const jumlahKriteria = isKelompok ? 3 : 2;

        (scoresList || []).forEach(sc => {
            const jId = Number(sc.juri_id);
            if (jId >= 1 && jId <= 3) {
                const kostum = Number(sc.skor_kostum) || 0;
                const gaya = Number(sc.skor_gaya) || 0;
                const kekompakan = isKelompok ? (Number(sc.skor_kekompakan) || 0) : null;
                const total = Number(sc.total_skor) || (kostum + gaya + (kekompakan || 0));

                nilaiJuri[jId] = {
                    id: sc.id,
                    juri_id: jId,
                    skor_kostum: kostum,
                    skor_gaya: gaya,
                    skor_kekompakan: kekompakan,
                    total_skor: total,
                    rata_rata_kriteria: Number((total / jumlahKriteria).toFixed(2)),
                    catatan: sc.catatan || '',
                    updated_at: sc.updated_at
                };

                jumlahJuri += 1;
                akumulasiTotal += total;
                totalKostum += kostum;
                totalGaya += gaya;
                if (isKelompok) totalKekompakan += (kekompakan || 0);
            }
        });

        const rataRataJuri = jumlahJuri > 0 ? Number((akumulasiTotal / jumlahJuri).toFixed(2)) : 0;
        const rataRataSkala100 = jumlahJuri > 0 ? Number((akumulasiTotal / (jumlahJuri * jumlahKriteria)).toFixed(2)) : 0;

        return {
            nilai_juri: nilaiJuri,
            jumlah_juri_menilai: jumlahJuri,
            akumulasi_total: akumulasiTotal,
            rata_rata_juri: rataRataJuri,
            rata_rata_skala_100: rataRataSkala100,
            total_kostum: totalKostum,
            total_gaya: totalGaya,
            total_kekompakan: isKelompok ? totalKekompakan : null,
            maks_per_juri: isKelompok ? 300 : 200,
            maks_akumulasi: isKelompok ? 900 : 600
        };
    }

    function sanitizePostgrestFilter(str) {
        return String(str || '').replace(/[*,()'"\\]/g, '').trim();
    }

    function parseIntInRange(val, min, max) {
        const num = Number(val);
        if (!Number.isInteger(num) || num < min || num > max) return null;
        return num;
    }

    function normalizeTicketKey(noTiket) {
        return String(noTiket || '').trim().replace(/\s+/g, ' ').toLowerCase();
    }

    function isSameTicketRecord(row, noTiket, pendaftarId) {
        if (pendaftarId && row.pendaftar_id && Number(row.pendaftar_id) === Number(pendaftarId)) {
            return true;
        }
        return normalizeTicketKey(row.no_tiket) === normalizeTicketKey(noTiket);
    }

    function attachPoseMetadata(itemsList) {
        // Kelompokkan foto berdasarkan tiket (pendaftar_id jika ada, fallback ke normalized no_tiket)
        // dan beri nomor Pose 1 / Pose 2 berurutan secara kronologis (terlama -> terbaru)
        const chrono = itemsList.slice().sort((a, b) => {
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

        return itemsList;
    }

    try {
        const body = req.method === 'POST' ? parseBody(req) : {};
        const action = String(req.query.action || body.action || '').trim();

        // =====================================================================
        // 1. VERIFY ROLE (LOGIN PIN / SUPER ADMIN)
        // =====================================================================
        if (req.method === 'POST' && action === 'verifyRole') {
            const auth = authenticateRequest(body.role, body.pin, body.adminPass);
            if (!auth.ok) {
                return res.status(403).json({ status: 'error', message: auth.message });
            }

            return res.status(200).json({
                status: 'success',
                role: auth.role,
                label: auth.label,
                juriId: auth.juriId,
                permissions: {
                    canUpload: auth.role === 'cameraman' || auth.role === 'super_admin',
                    canJudge: auth.role.startsWith('juri_') || auth.role === 'super_admin',
                    canManageAll: auth.role === 'super_admin'
                }
            });
        }

        // Semua action di bawah ini WAJIB terautentikasi
        const auth = getAuthFromReq(req, body);
        if (!auth.ok) {
            return res.status(403).json({ status: 'error', message: auth.message || 'Akses ditolak.' });
        }

        // =====================================================================
        // 2. GET: LOOKUP TIKET NATAL DARI TABEL `pendaftar`
        // =====================================================================
        if (req.method === 'GET' && action === 'lookupTicket') {
            if (auth.role !== 'cameraman' && auth.role !== 'super_admin') {
                return res.status(403).json({ status: 'error', message: 'Hanya Cameraman dan Super Admin yang dapat mencari tiket.' });
            }

            const rawQ = String(req.query.q || '').trim();
            const sesiFilter = String(req.query.sesi || '').trim();

            if (!rawQ) {
                return res.status(200).json({ status: 'success', results: [] });
            }

            const cleanQ = rawQ.replace(/^#/, '').trim();
            const isNumeric = /^\d+$/.test(cleanQ);
            const sesiParam = (sesiFilter === 'Pagi' || sesiFilter === 'Sore')
                ? `&sesi=eq.${encodeURIComponent(sesiFilter)}`
                : '';

            let queryUrl = '';
            if (isNumeric) {
                const noUrutInt = parseInt(cleanQ, 10);
                queryUrl = `${SUPABASE_URL}/rest/v1/pendaftar?select=id,sesi,no_urut,kode_booking,nama,anggota,jumlah,wa&no_urut=eq.${noUrutInt}${sesiParam}&order=sesi.asc&limit=15`;
            } else {
                const safeQ = sanitizePostgrestFilter(cleanQ);
                if (!safeQ) {
                    return res.status(200).json({ status: 'success', results: [] });
                }
                const enc = encodeURIComponent(`*${safeQ}*`);
                queryUrl = `${SUPABASE_URL}/rest/v1/pendaftar?select=id,sesi,no_urut,kode_booking,nama,anggota,jumlah,wa&or=(nama.ilike.${enc},anggota.ilike.${enc},kode_booking.ilike.${enc})${sesiParam}&order=no_urut.asc&limit=15`;
            }

            const resp = await fetch(queryUrl, { headers: supabaseHeaders });
            if (!resp.ok) {
                const msg = await parseSupabaseError(resp, 'Gagal mencari data tiket pendaftaran Natal.');
                return res.status(500).json({ status: 'error', message: msg });
            }

            const rows = await resp.json();
            const results = (Array.isArray(rows) ? rows : []).map(r => {
                const noUrutPad = String(r.no_urut || 0).padStart(3, '0');
                const sesiLabel = r.sesi === 'Pagi' ? 'Sesi I' : (r.sesi === 'Sore' ? 'Sesi II' : (r.sesi || ''));
                const namaBersih = String(r.nama || '').replace(/\[MANUAL FOH\]|\[EDIT.*?\]/gi, '').trim();
                return {
                    id: r.id,
                    noUrut: r.no_urut,
                    noUrutPad,
                    sesi: r.sesi,
                    sesiLabel,
                    ticketDisplay: `#${noUrutPad} (${sesiLabel})`,
                    kodeBooking: r.kode_booking || '',
                    nama: namaBersih,
                    anggota: r.anggota || '-',
                    jumlah: r.jumlah || 1
                };
            });

            return res.status(200).json({ status: 'success', results });
        }

        // =====================================================================
        // 3. GET: AMBIL SEMUA DATA PESERTA FOTO + NILAI JURI
        // =====================================================================
        if (req.method === 'GET' && action === 'getData') {
            const [pesertaRes, nilaiRes] = await Promise.all([
                fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_peserta?select=*&order=created_at.desc`, {
                    headers: supabaseHeaders
                }),
                fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_nilai?select=*&order=peserta_id.asc,juri_id.asc`, {
                    headers: supabaseHeaders
                })
            ]);

            if (!pesertaRes.ok) {
                const msg = await parseSupabaseError(pesertaRes, 'Gagal memuat data peserta lomba. Pastikan script SQL sudah dijalankan di Supabase.');
                return res.status(500).json({ status: 'error', message: msg });
            }

            if (!nilaiRes.ok) {
                const msg = await parseSupabaseError(nilaiRes, 'Gagal memuat data nilai juri.');
                return res.status(500).json({ status: 'error', message: msg });
            }

            const [pesertaList, nilaiList] = await Promise.all([
                pesertaRes.json(),
                nilaiRes.json()
            ]);

            const nilaiByPeserta = {};
            (Array.isArray(nilaiList) ? nilaiList : []).forEach(n => {
                const pid = n.peserta_id;
                if (!nilaiByPeserta[pid]) nilaiByPeserta[pid] = [];
                nilaiByPeserta[pid].push(n);
            });

            const items = (Array.isArray(pesertaList) ? pesertaList : []).map(p => {
                const summary = buildScoreSummary(p, nilaiByPeserta[p.id] || []);
                return {
                    ...p,
                    ...summary
                };
            });

            attachPoseMetadata(items);

            return res.status(200).json({
                status: 'success',
                role: auth.role,
                juriId: auth.juriId,
                items
            });
        }

        // =====================================================================
        // 4. POST: UPLOAD FOTO PESERTA (CAMERAMAN / SUPER ADMIN)
        // =====================================================================
        if (req.method === 'POST' && action === 'uploadPhoto') {
            if (auth.role !== 'cameraman' && auth.role !== 'super_admin') {
                return res.status(403).json({ status: 'error', message: 'Hanya Cameraman dan Super Admin yang dapat mengupload foto.' });
            }

            const noTiket = String(body.no_tiket || '').trim();
            const kategori = String(body.kategori || '').trim();
            const namaPeserta = String(body.nama_peserta || '').trim();
            const keterangan = String(body.keterangan || '').trim();
            const sesiNatalRaw = String(body.sesi_natal || '').trim();
            const sesiNatal = (sesiNatalRaw === 'Pagi' || sesiNatalRaw === 'Sore') ? sesiNatalRaw : null;
            const pendaftarId = body.pendaftar_id ? Number(body.pendaftar_id) : null;
            const imageData = String(body.imageData || '');

            if (!noTiket) {
                return res.status(400).json({ status: 'error', message: 'Nomor Tiket Pendaftaran Natal wajib diisi.' });
            }
            if (kategori !== 'Perorangan' && kategori !== 'Kelompok') {
                return res.status(400).json({ status: 'error', message: 'Kategori harus Perorangan atau Kelompok.' });
            }
            if (!namaPeserta) {
                return res.status(400).json({ status: 'error', message: 'Nama Peserta / Kelompok wajib diisi.' });
            }

            const dataUrlMatch = imageData.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
            if (!dataUrlMatch) {
                return res.status(400).json({ status: 'error', message: 'Format gambar tidak valid. Gunakan JPEG, PNG, atau WebP.' });
            }

            const mimeType = dataUrlMatch[1] === 'image/jpg' ? 'image/jpeg' : dataUrlMatch[1];
            const base64Body = dataUrlMatch[2];
            const fileBuffer = Buffer.from(base64Body, 'base64');

            if (fileBuffer.length === 0 || fileBuffer.length > 3.5 * 1024 * 1024) {
                return res.status(400).json({ status: 'error', message: 'Ukuran gambar setelah kompresi terlalu besar (maks 3.5 MB).' });
            }

            // Validasi batas maksimal 2 pose foto per Nomor Tiket Pendaftaran Natal
            const existingAllRes = await fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_peserta?select=id,no_tiket,pendaftar_id`, {
                headers: supabaseHeaders
            });
            if (!existingAllRes.ok) {
                const errMsg = await parseSupabaseError(existingAllRes, 'Gagal memeriksa kuota pose tiket di database.');
                return res.status(500).json({ status: 'error', message: errMsg });
            }
            const existingAll = await existingAllRes.json();
            const sameTicketCount = (Array.isArray(existingAll) ? existingAll : []).filter(r =>
                isSameTicketRecord(r, noTiket, Number.isFinite(pendaftarId) ? pendaftarId : null)
            ).length;

            if (sameTicketCount >= MAX_POSES_PER_TICKET) {
                return res.status(400).json({
                    status: 'error',
                    message: `Kuota 2 pose penuh! Nomor Tiket "${noTiket}" sudah memiliki ${sameTicketCount}/${MAX_POSES_PER_TICKET} foto. Hapus salah satu foto terlebih dahulu jika ingin mengganti.`
                });
            }

            const ext = mimeType === 'image/png' ? 'png' : (mimeType === 'image/webp' ? 'webp' : 'jpg');
            const safeSlug = noTiket.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16) || 'tiket';
            const randHex = crypto.randomBytes(4).toString('hex');
            const fotoPath = `${kategori.toLowerCase()}/${Date.now()}_${safeSlug}_${randHex}.${ext}`;

            // Upload biner ke Supabase Storage
            const uploadUrl = `${SUPABASE_URL}/storage/v1/object/${STORAGE_BUCKET}/${fotoPath}`;
            const uploadRes = await fetch(uploadUrl, {
                method: 'POST',
                headers: {
                    'apikey': SUPABASE_KEY,
                    'Authorization': `Bearer ${SUPABASE_KEY}`,
                    'Content-Type': mimeType,
                    'x-upsert': 'true'
                },
                body: fileBuffer
            });

            if (!uploadRes.ok) {
                const errMsg = await parseSupabaseError(uploadRes, 'Gagal mengupload foto ke Supabase Storage. Pastikan bucket lomba-foto-nusantara sudah dibuat.');
                return res.status(500).json({ status: 'error', message: errMsg });
            }

            const fotoUrl = `${SUPABASE_URL}/storage/v1/object/public/${STORAGE_BUCKET}/${fotoPath}`;

            // Simpan metadata ke tabel lomba_foto_peserta
            const insertPayload = {
                pendaftar_id: Number.isFinite(pendaftarId) ? pendaftarId : null,
                no_tiket: noTiket,
                sesi_natal: sesiNatal,
                kategori,
                nama_peserta: namaPeserta,
                keterangan,
                foto_url: fotoUrl,
                foto_path: fotoPath,
                uploaded_by: auth.label
            };

            const insertRes = await fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_peserta`, {
                method: 'POST',
                headers: { ...supabaseHeaders, 'Prefer': 'return=representation' },
                body: JSON.stringify(insertPayload)
            });

            if (!insertRes.ok) {
                // Bersihkan file di storage agar tidak jadi orphan
                await fetch(`${SUPABASE_URL}/storage/v1/object/${STORAGE_BUCKET}/${fotoPath}`, {
                    method: 'DELETE',
                    headers: {
                        'apikey': SUPABASE_KEY,
                        'Authorization': `Bearer ${SUPABASE_KEY}`
                    }
                }).catch(() => {});

                const errMsg = await parseSupabaseError(insertRes, 'Gagal menyimpan data peserta ke database.');
                return res.status(500).json({ status: 'error', message: errMsg });
            }

            const insertedRows = await insertRes.json();
            const created = Array.isArray(insertedRows) ? insertedRows[0] : insertedRows;

            return res.status(200).json({
                status: 'success',
                item: {
                    ...created,
                    ...buildScoreSummary(created, []),
                    pose_ke: sameTicketCount + 1,
                    total_pose_tiket: sameTicketCount + 1
                }
            });
        }

        // =====================================================================
        // 5. POST: UPDATE DATA PESERTA FOTO (CAMERAMAN / SUPER ADMIN)
        // =====================================================================
        if (req.method === 'POST' && action === 'updatePhoto') {
            if (auth.role !== 'cameraman' && auth.role !== 'super_admin') {
                return res.status(403).json({ status: 'error', message: 'Akses edit data peserta hanya untuk Cameraman atau Super Admin.' });
            }

            const pesertaId = Number(body.id);
            const noTiket = String(body.no_tiket || '').trim();
            const kategori = String(body.kategori || '').trim();
            const namaPeserta = String(body.nama_peserta || '').trim();
            const keterangan = String(body.keterangan || '').trim();

            if (!Number.isInteger(pesertaId) || pesertaId <= 0) {
                return res.status(400).json({ status: 'error', message: 'ID peserta tidak valid.' });
            }
            if (!noTiket || !namaPeserta || (kategori !== 'Perorangan' && kategori !== 'Kelompok')) {
                return res.status(400).json({ status: 'error', message: 'No. Tiket, Kategori, dan Nama Peserta wajib diisi dengan benar.' });
            }

            // Cek data eksisting + apakah sudah ada nilai jika kategori berubah + cek kuota 2 pose jika tiket berubah
            const [curRes, scoreCheckRes, allTicketsRes] = await Promise.all([
                fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_peserta?select=id,kategori,no_tiket,pendaftar_id&id=eq.${pesertaId}`, { headers: supabaseHeaders }),
                fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_nilai?select=id&peserta_id=eq.${pesertaId}`, { headers: supabaseHeaders }),
                fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_peserta?select=id,no_tiket,pendaftar_id`, { headers: supabaseHeaders })
            ]);
            const curRows = await curRes.json();
            const scoreRows = await scoreCheckRes.json();
            const allTicketRows = await allTicketsRes.json();

            if (!Array.isArray(curRows) || curRows.length === 0) {
                return res.status(404).json({ status: 'error', message: 'Data peserta tidak ditemukan.' });
            }

            const otherSameTicketCount = (Array.isArray(allTicketRows) ? allTicketRows : []).filter(r =>
                Number(r.id) !== pesertaId && normalizeTicketKey(r.no_tiket) === normalizeTicketKey(noTiket)
            ).length;

            if (otherSameTicketCount >= MAX_POSES_PER_TICKET) {
                return res.status(400).json({
                    status: 'error',
                    message: `Tidak dapat mengganti ke tiket "${noTiket}" karena kuota maksimal ${MAX_POSES_PER_TICKET} pose untuk tiket tersebut sudah penuh.`
                });
            }

            if (curRows[0].kategori !== kategori && Array.isArray(scoreRows) && scoreRows.length > 0) {
                return res.status(400).json({
                    status: 'error',
                    message: 'Foto ini sudah memiliki nilai juri. Super Admin harus mereset nilai terlebih dahulu sebelum mengganti kategori.'
                });
            }

            const patchRes = await fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_peserta?id=eq.${pesertaId}`, {
                method: 'PATCH',
                headers: { ...supabaseHeaders, 'Prefer': 'return=representation' },
                body: JSON.stringify({
                    no_tiket: noTiket,
                    kategori,
                    nama_peserta: namaPeserta,
                    keterangan
                })
            });

            if (!patchRes.ok) {
                const errMsg = await parseSupabaseError(patchRes, 'Gagal memperbarui data peserta.');
                return res.status(500).json({ status: 'error', message: errMsg });
            }

            return res.status(200).json({ status: 'success' });
        }

        // =====================================================================
        // 6. POST: HAPUS FOTO PESERTA + FILE STORAGE (CAMERAMAN / SUPER ADMIN)
        // =====================================================================
        if (req.method === 'POST' && action === 'deletePhoto') {
            if (auth.role !== 'cameraman' && auth.role !== 'super_admin') {
                return res.status(403).json({ status: 'error', message: 'Akses hapus foto hanya untuk Cameraman atau Super Admin.' });
            }

            const pesertaId = Number(body.id);
            if (!Number.isInteger(pesertaId) || pesertaId <= 0) {
                return res.status(400).json({ status: 'error', message: 'ID peserta tidak valid.' });
            }

            const findRes = await fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_peserta?select=id,foto_path&id=eq.${pesertaId}`, {
                headers: supabaseHeaders
            });
            const found = await findRes.json();
            if (!Array.isArray(found) || found.length === 0) {
                return res.status(404).json({ status: 'error', message: 'Foto peserta tidak ditemukan.' });
            }

            const fotoPath = found[0].foto_path;

            const delDbRes = await fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_peserta?id=eq.${pesertaId}`, {
                method: 'DELETE',
                headers: supabaseHeaders
            });

            if (!delDbRes.ok) {
                const errMsg = await parseSupabaseError(delDbRes, 'Gagal menghapus data peserta dari database.');
                return res.status(500).json({ status: 'error', message: errMsg });
            }

            // Hapus file di Supabase Storage (non-blocking error jika file sudah tidak ada)
            if (fotoPath) {
                await fetch(`${SUPABASE_URL}/storage/v1/object/${STORAGE_BUCKET}/${fotoPath}`, {
                    method: 'DELETE',
                    headers: {
                        'apikey': SUPABASE_KEY,
                        'Authorization': `Bearer ${SUPABASE_KEY}`
                    }
                }).catch(() => {});
            }

            return res.status(200).json({ status: 'success' });
        }

        // =====================================================================
        // 7. POST: SIMPAN / UPDATE NILAI JURI (INDEPENDEN PER JURI 1, 2, 3)
        // =====================================================================
        if (req.method === 'POST' && action === 'submitScore') {
            const isJudge = auth.role === 'juri_1' || auth.role === 'juri_2' || auth.role === 'juri_3';
            if (!isJudge && auth.role !== 'super_admin') {
                return res.status(403).json({ status: 'error', message: 'Hanya Juri atau Super Admin yang dapat menyimpan penilaian.' });
            }

            const pesertaId = Number(body.peserta_id);
            if (!Number.isInteger(pesertaId) || pesertaId <= 0) {
                return res.status(400).json({ status: 'error', message: 'ID foto peserta tidak valid.' });
            }

            // Juri reguler selalu terkunci ke juriId miliknya; Super Admin dapat memilih slot Juri 1/2/3
            const targetJuriId = isJudge ? auth.juriId : parseIntInRange(body.juri_id, 1, 3);
            if (!targetJuriId) {
                return res.status(400).json({ status: 'error', message: 'Pilih identitas Juri (1, 2, atau 3) terlebih dahulu.' });
            }

            // Ambil data peserta untuk validasi kategori
            const pRes = await fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_peserta?select=id,kategori,nama_peserta,no_tiket&id=eq.${pesertaId}`, {
                headers: supabaseHeaders
            });
            const pRows = await pRes.json();
            if (!Array.isArray(pRows) || pRows.length === 0) {
                return res.status(404).json({ status: 'error', message: 'Foto peserta tidak ditemukan.' });
            }
            const peserta = pRows[0];
            const isKelompok = peserta.kategori === 'Kelompok';

            const skorKostum = parseIntInRange(body.skor_kostum, 1, 100);
            const skorGaya = parseIntInRange(body.skor_gaya, 1, 100);
            const skorKekompakan = isKelompok ? parseIntInRange(body.skor_kekompakan, 1, 100) : null;
            const catatan = String(body.catatan || '').trim().slice(0, 300);

            if (skorKostum === null || skorGaya === null) {
                return res.status(400).json({ status: 'error', message: 'Nilai Kostum dan Nilai Gaya harus bilangan bulat antara 1 sampai 100.' });
            }
            if (isKelompok && skorKekompakan === null) {
                return res.status(400).json({ status: 'error', message: 'Untuk kategori Kelompok, Nilai Kekompakan (1-100) wajib diisi.' });
            }

            const totalSkor = skorKostum + skorGaya + (isKelompok ? skorKekompakan : 0);

            const upsertPayload = {
                peserta_id: pesertaId,
                juri_id: targetJuriId,
                skor_kostum: skorKostum,
                skor_gaya: skorGaya,
                skor_kekompakan: skorKekompakan,
                total_skor: totalSkor,
                catatan
            };

            const upsertRes = await fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_nilai?on_conflict=peserta_id,juri_id`, {
                method: 'POST',
                headers: {
                    ...supabaseHeaders,
                    'Prefer': 'resolution=merge-duplicates,return=representation'
                },
                body: JSON.stringify(upsertPayload)
            });

            if (!upsertRes.ok) {
                const errMsg = await parseSupabaseError(upsertRes, 'Gagal menyimpan nilai ke database Supabase.');
                return res.status(500).json({ status: 'error', message: errMsg });
            }

            // Ambil ulang seluruh nilai untuk foto ini agar langsung menampilkan akumulasi akurat
            const allScoresRes = await fetch(`${SUPABASE_URL}/rest/v1/lomba_foto_nilai?select=*&peserta_id=eq.${pesertaId}&order=juri_id.asc`, {
                headers: supabaseHeaders
            });
            const allScores = allScoresRes.ok ? await allScoresRes.json() : [upsertPayload];
            const summary = buildScoreSummary(peserta, allScores);

            return res.status(200).json({
                status: 'success',
                summary: {
                    peserta_id: pesertaId,
                    no_tiket: peserta.no_tiket,
                    nama_peserta: peserta.nama_peserta,
                    kategori: peserta.kategori,
                    juri_id: targetJuriId,
                    juri_score: summary.nilai_juri[targetJuriId],
                    ...summary
                }
            });
        }

        // =====================================================================
        // 8. POST: RESET NILAI JURI (KHUSUS SUPER ADMIN)
        // =====================================================================
        if (req.method === 'POST' && action === 'resetScore') {
            if (auth.role !== 'super_admin') {
                return res.status(403).json({ status: 'error', message: 'Hanya Super Admin yang berwenang mereset nilai.' });
            }

            const pesertaId = Number(body.peserta_id);
            if (!Number.isInteger(pesertaId) || pesertaId <= 0) {
                return res.status(400).json({ status: 'error', message: 'ID peserta tidak valid.' });
            }

            let deleteUrl = `${SUPABASE_URL}/rest/v1/lomba_foto_nilai?peserta_id=eq.${pesertaId}`;
            if (body.juri_id && body.juri_id !== 'all') {
                const jId = parseIntInRange(body.juri_id, 1, 3);
                if (!jId) {
                    return res.status(400).json({ status: 'error', message: 'ID Juri tidak valid.' });
                }
                deleteUrl += `&juri_id=eq.${jId}`;
            }

            const delRes = await fetch(deleteUrl, {
                method: 'DELETE',
                headers: supabaseHeaders
            });

            if (!delRes.ok) {
                const errMsg = await parseSupabaseError(delRes, 'Gagal mereset nilai juri.');
                return res.status(500).json({ status: 'error', message: errMsg });
            }

            return res.status(200).json({ status: 'success' });
        }

        return res.status(400).json({ status: 'error', message: 'Aksi tidak dikenal.' });
    } catch (error) {
        return res.status(500).json({ status: 'error', message: error.message || 'Terjadi kesalahan server.' });
    }
}
