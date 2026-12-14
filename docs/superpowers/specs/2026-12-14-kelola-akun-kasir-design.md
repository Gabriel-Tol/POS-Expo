# Kelola Akun Kasir — Design

## Intent

Lengkapi layar Kelola Kasir agar Pemilik dapat membuat akun Kasir langsung di aplikasi dan menonaktifkan akun tanpa menghapus riwayat transaksi.

## Goals

- Pemilik membuat akun dengan nama, email, dan kata sandi awal, dan akun baru selalu mendapat peran `user` (Kasir).
- Pemilik dapat menonaktifkan akun Kasir; akun yang dinonaktifkan tidak bisa masuk, sedangkan data dan transaksi tetap tersimpan.
- API memvalidasi input dan memeriksa izin di server; role dari klien tidak dipercaya.
- Layar menampilkan hasil dan kegagalan operasi secara jelas.

## Non-goals

- Undangan email, reset kata sandi, verifikasi email, penghapusan permanen, atau mengubah kata sandi Kasir dari layar ini.
- Membuat Pemilik tambahan dari formulir pembuatan akun Kasir.

## Constraints

- Gunakan Better Auth dan mekanisme admin plugin yang sudah terpasang; jangan simpan atau hash kata sandi sendiri.
- Hanya `admin` dengan izin `users:manage-any` yang dapat membuat atau menonaktifkan akun.
- Lindungi perubahan state dengan trusted-origin middleware yang sudah dipakai API.
- Tidak menambahkan dependency atau native module.

## Approaches

1. **Better Auth server APIs (selected):** API memakai metode server-side Better Auth untuk membuat user dan menonaktifkan user. Menggunakan validasi, hashing, dan mekanisme sesi bawaan; paling sesuai dengan auth yang sudah dipasang.
2. Menulis langsung ke tabel `user`: ditolak karena akan melewati hashing kata sandi dan alur sesi Better Auth.
3. Undangan email: ditunda karena proyek belum mengonfigurasi provider email dan permintaan memilih pembuatan langsung.

## Design

- API admin menyediakan endpoint untuk membuat akun Kasir dari `{name, email, password}` dan endpoint untuk menonaktifkan user berdasarkan ID. Endpoint mengunci role akun baru ke `user`, tidak menerima role dari input, mencegah Pemilik menonaktifkan akunnya sendiri, dan memakai pemeriksaan izin server.
- API memakai skema Zod ketat dan meneruskan operasi autentikasi ke Better Auth; respons tidak menyertakan password atau hash.
- Mobile form menampilkan tiga input (nama, email, kata sandi awal) dengan validasi minimum yang cocok dengan kebijakan autentikasi server. Setelah sukses, form dibersihkan dan daftar diperbarui.
- Daftar akun menunjukkan status aktif/nonaktif dan tombol nonaktif hanya untuk user lain yang masih aktif; konfirmasi dilakukan sebelum aksi. Daftar dapat diperbarui setelah sukses.
- Tambahkan tes API untuk izin, validasi, pembuatan akun dengan role tetap Kasir, penonaktifan, dan proteksi akun sendiri; tambahkan tes mobile untuk form dan aksi menonaktifkan.

## Builder calls

- Kata sandi awal dimasukkan Pemilik di aplikasi (tidak ada email provider saat ini).
- “Hapus” berarti menonaktifkan akun dengan mekanisme ban Better Auth agar data tetap terpelihara.
- Penonaktifan akun tidak mengubah atau menghapus transaksi yang sudah tersimpan.
