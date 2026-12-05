-- ============================================================================
-- SUPABASE SQL SETUP: PENILAIAN LOMBA FOTO BAJU NUSANTARA (NATAL GPdI IMPACT)
-- ============================================================================
-- Cara pakai:
-- 1. Buka Dashboard Supabase -> SQL Editor -> New Query.
-- 2. Paste seluruh isi file ini lalu klik "Run".
-- 3. Script ini aman dijalankan ulang (idempotent) dan TIDAK mengubah tabel
--    existing seperti `pendaftar`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. TABEL PESERTA FOTO LOMBA NUSANTARA
-- Catatan: Kolom `no_tiket` dan `pendaftar_id` sengaja TIDAK diberi constraint
-- UNIQUE agar 1 Nomor Tiket Pendaftaran Natal dapat mengupload maksimal 2 pose
-- foto berbeda (divalidasi di frontend & backend /api/lomba.js).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lomba_foto_peserta (
    id              BIGSERIAL PRIMARY KEY,
    pendaftar_id    BIGINT NULL,
    no_tiket        TEXT NOT NULL,
    sesi_natal      TEXT NULL CHECK (sesi_natal IS NULL OR sesi_natal IN ('Pagi', 'Sore')),
    kategori        TEXT NOT NULL CHECK (kategori IN ('Perorangan', 'Kelompok')),
    nama_peserta    TEXT NOT NULL,
    keterangan      TEXT NOT NULL DEFAULT '',
    foto_url        TEXT NOT NULL,
    foto_path       TEXT NOT NULL,
    uploaded_by     TEXT NOT NULL DEFAULT 'Cameraman',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lomba_foto_peserta_kategori
    ON public.lomba_foto_peserta (kategori);

CREATE INDEX IF NOT EXISTS idx_lomba_foto_peserta_no_tiket
    ON public.lomba_foto_peserta (no_tiket);

CREATE INDEX IF NOT EXISTS idx_lomba_foto_peserta_created_at
    ON public.lomba_foto_peserta (created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. TABEL NILAI JURI (INDEPENDEN PER JURI 1, 2, 3)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lomba_foto_nilai (
    id              BIGSERIAL PRIMARY KEY,
    peserta_id      BIGINT NOT NULL REFERENCES public.lomba_foto_peserta(id) ON DELETE CASCADE,
    juri_id         SMALLINT NOT NULL CHECK (juri_id IN (1, 2, 3)),
    skor_kostum     INTEGER NOT NULL CHECK (skor_kostum BETWEEN 1 AND 100),
    skor_gaya       INTEGER NOT NULL CHECK (skor_gaya BETWEEN 1 AND 100),
    skor_kekompakan INTEGER NULL CHECK (skor_kekompakan IS NULL OR (skor_kekompakan BETWEEN 1 AND 100)),
    total_skor      INTEGER NOT NULL CHECK (total_skor BETWEEN 2 AND 300),
    catatan         TEXT NOT NULL DEFAULT '',
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Mencegah nilai juri saling menimpa: setiap juri hanya punya 1 baris nilai per foto
    CONSTRAINT uq_lomba_foto_nilai_peserta_juri UNIQUE (peserta_id, juri_id)
);

CREATE INDEX IF NOT EXISTS idx_lomba_foto_nilai_peserta
    ON public.lomba_foto_nilai (peserta_id);

CREATE INDEX IF NOT EXISTS idx_lomba_foto_nilai_juri
    ON public.lomba_foto_nilai (juri_id);

-- Trigger otomatis memperbarui kolom updated_at saat nilai diedit
CREATE OR REPLACE FUNCTION public.set_lomba_foto_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_lomba_foto_nilai_updated_at ON public.lomba_foto_nilai;
CREATE TRIGGER trg_lomba_foto_nilai_updated_at
    BEFORE UPDATE ON public.lomba_foto_nilai
    FOR EACH ROW
    EXECUTE FUNCTION public.set_lomba_foto_updated_at();

-- ----------------------------------------------------------------------------
-- 3. STORAGE BUCKET UNTUK FOTO PESERTA LOMBA
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'lomba-foto-nusantara',
    'lomba-foto-nusantara',
    TRUE,
    5242880, -- 5 MB per file (foto sudah dikompresi otomatis di browser < 500 KB)
    ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------
-- CATATAN KEAMANAN:
-- Kredensial Supabase (SUPABASE_URL & SUPABASE_KEY) pada proyek ini HANYA
-- dipakai di sisi server (Vercel API: /api/lomba.js) dan TIDAK pernah dikirim
-- ke browser. Otorisasi Cameraman / Juri 1-3 / Super Admin divalidasi oleh
-- /api/lomba.js sebelum meneruskan query ke Supabase.
--
-- Policy di bawah ini memastikan fitur langsung berjalan baik jika SUPABASE_KEY
-- di Vercel memakai `service_role` key maupun `anon` key.
-- (Jika Anda yakin SUPABASE_KEY di Vercel adalah `service_role` key, Anda boleh
-- menghapus policy INSERT/UPDATE/DELETE untuk role `anon` di bawah ini.)

ALTER TABLE public.lomba_foto_peserta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lomba_foto_nilai ENABLE ROW LEVEL SECURITY;

-- Policies: lomba_foto_peserta
DROP POLICY IF EXISTS "lomba_peserta_select_policy" ON public.lomba_foto_peserta;
CREATE POLICY "lomba_peserta_select_policy"
    ON public.lomba_foto_peserta
    FOR SELECT
    TO anon, authenticated, service_role
    USING (TRUE);

DROP POLICY IF EXISTS "lomba_peserta_insert_policy" ON public.lomba_foto_peserta;
CREATE POLICY "lomba_peserta_insert_policy"
    ON public.lomba_foto_peserta
    FOR INSERT
    TO anon, authenticated, service_role
    WITH CHECK (TRUE);

DROP POLICY IF EXISTS "lomba_peserta_update_policy" ON public.lomba_foto_peserta;
CREATE POLICY "lomba_peserta_update_policy"
    ON public.lomba_foto_peserta
    FOR UPDATE
    TO anon, authenticated, service_role
    USING (TRUE)
    WITH CHECK (TRUE);

DROP POLICY IF EXISTS "lomba_peserta_delete_policy" ON public.lomba_foto_peserta;
CREATE POLICY "lomba_peserta_delete_policy"
    ON public.lomba_foto_peserta
    FOR DELETE
    TO anon, authenticated, service_role
    USING (TRUE);

-- Policies: lomba_foto_nilai
DROP POLICY IF EXISTS "lomba_nilai_select_policy" ON public.lomba_foto_nilai;
CREATE POLICY "lomba_nilai_select_policy"
    ON public.lomba_foto_nilai
    FOR SELECT
    TO anon, authenticated, service_role
    USING (TRUE);

DROP POLICY IF EXISTS "lomba_nilai_insert_policy" ON public.lomba_foto_nilai;
CREATE POLICY "lomba_nilai_insert_policy"
    ON public.lomba_foto_nilai
    FOR INSERT
    TO anon, authenticated, service_role
    WITH CHECK (TRUE);

DROP POLICY IF EXISTS "lomba_nilai_update_policy" ON public.lomba_foto_nilai;
CREATE POLICY "lomba_nilai_update_policy"
    ON public.lomba_foto_nilai
    FOR UPDATE
    TO anon, authenticated, service_role
    USING (TRUE)
    WITH CHECK (TRUE);

DROP POLICY IF EXISTS "lomba_nilai_delete_policy" ON public.lomba_foto_nilai;
CREATE POLICY "lomba_nilai_delete_policy"
    ON public.lomba_foto_nilai
    FOR DELETE
    TO anon, authenticated, service_role
    USING (TRUE);

-- Policies: Storage Bucket `lomba-foto-nusantara`
DROP POLICY IF EXISTS "lomba_storage_public_read" ON storage.objects;
CREATE POLICY "lomba_storage_public_read"
    ON storage.objects
    FOR SELECT
    TO public
    USING (bucket_id = 'lomba-foto-nusantara');

DROP POLICY IF EXISTS "lomba_storage_upload" ON storage.objects;
CREATE POLICY "lomba_storage_upload"
    ON storage.objects
    FOR INSERT
    TO anon, authenticated, service_role
    WITH CHECK (bucket_id = 'lomba-foto-nusantara');

DROP POLICY IF EXISTS "lomba_storage_update" ON storage.objects;
CREATE POLICY "lomba_storage_update"
    ON storage.objects
    FOR UPDATE
    TO anon, authenticated, service_role
    USING (bucket_id = 'lomba-foto-nusantara')
    WITH CHECK (bucket_id = 'lomba-foto-nusantara');

DROP POLICY IF EXISTS "lomba_storage_delete" ON storage.objects;
CREATE POLICY "lomba_storage_delete"
    ON storage.objects
    FOR DELETE
    TO anon, authenticated, service_role
    USING (bucket_id = 'lomba-foto-nusantara');
