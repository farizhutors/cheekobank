# Cheeko Bank v3.1 (Siap Deploy Statis ke Vercel)

Paket ini sudah dibersihkan dari duplikat versi lama (`cheeko/`, `css/`, `js/`, `kredit.html`, `lantam.html`, `profil.html`, `simpanan.html`) serta file backend (`server.py`, `cheeko.db`) agar Vercel langsung menyajikan file statis v3.1 tanpa error CSS.

## Struktur File
- `index.html` — Situs nasabah dan Portal Pegawai (`#admin`) dalam satu halaman
- `admin.html` — Pengalih ke `index.html#admin`
- `style.css` — Stylesheet utama v3.1 (141 KB)
- `script.js` — Logika aplikasi nasabah
- `script-admin.js` — Logika Portal Pegawai
- `sync.js` — Lapisan sinkronisasi (otomatis mode lokal/offline jika tanpa `server.py`)
- `assets/img/` — Aset gambar maskot
- `vercel.json` — Konfigurasi statis Vercel

## Pengaturan Vercel
- **Framework Preset:** Other
- **Root Directory:** `./` (kosongkan / root)
- **Build Command:** *(kosongkan)*
- **Output Directory:** *(kosongkan)*

Catatan: tanpa `server.py`, data tersimpan di peramban masing-masing. Passcode simulasi: cs123, teller123, analis123, dbo123.
