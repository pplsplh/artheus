import type { Wish } from "./keuangan";

/**
 * Isi awal daftar Rakit PC, dimasukkan sekali. Setelah itu daftar diubah dari halaman Keuangan, bukan dari sini.
 * est = harga perkiraan pasar (28 Desember 2026), sisanya dari keranjang. ord = urutan beli yang disarankan.
 */
const PC = "Komponen PC";
export const RAKIT_PC: Record<string, Wish> = {
  ram: { name: "RAM Corsair 2×8GB DDR4 3600", grup: PC, price: 0, note: "Dari teman", ord: 0, done: { amt: 0 } },
  mon1: { name: "Monitor utama Skyworth H24G30Q", grup: "Monitor", price: 2488000, note: "24 inci, 1440p", ord: 1 },
  casing: { name: "Casing DeepCool CC350 4F", grup: PC, price: 565000, note: "Cek panjang VGA", ord: 2 },
  psu: { name: "PSU Cooler Master MWE 650 V3 Gold", grup: PC, price: 985501, note: "Pastikan garansi", ord: 3 },
  ssd: { name: "SSD Samsung 980 Pro 1TB", grup: PC, price: 1899000, note: "Boleh ganti NVMe Gen3 yang lebih murah", ord: 4 },
  mobo: { name: "Motherboard Gigabyte B450M DS3H", grup: PC, price: 1300000, est: true, note: "BIOS harus dukung Ryzen 5000, pilih 4 slot RAM", ord: 5 },
  cpu: { name: "Prosesor Ryzen 5 5600", grup: PC, price: 2408000, note: "Beli berdekatan dengan VGA", ord: 6 },
  gpu: { name: "VGA RTX 3060 12GB (bekas)", grup: PC, price: 5000000, est: true, note: "Wajib garansi toko", ord: 7 },
  cooler: { name: "CPU cooler", grup: PC, price: 300000, est: true, note: "Boleh nanti, pakai bawaan dulu", ord: 8 },
  mon2: { name: "Monitor kedua Skyworth F24G41F", grup: "Monitor", price: 1792000, note: "24 inci, 1080p", ord: 9 },
  kabel: { name: "Kabel HDMI 2.0 UGREEN", grup: "Monitor", price: 69000, note: "Laptop ke monitor, beli bareng monitor utama", ord: 1.5 },
};

/** Isi lama yang boleh diperbarui otomatis. Field yang sudah diubah pemilik tidak disentuh. */
export const VERSI = 2;
export const LAMA: Record<string, Partial<Wish>> = {
  ssd: { note: "Pastikan asli" },
  mobo: { name: "Motherboard AM4", note: "Belum final: B450M DS3H atau B550M" },
  kabel: { name: "Kabel monitor", note: "Cek dulu kabel bawaan, utamakan DisplayPort", ord: 10 },
};
