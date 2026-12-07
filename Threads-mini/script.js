"use strict";

// Sumber feed: Mastodon API (hanya baca, tanpa login). 
const SERVER = "https://mastodon.social";
const TAGAR = "photography";

// Data cadangan jika Mastodon tidak bisa diakses
const CADANGAN = [
  { nama: "Emily Johnson", username: "emilys", isi: "Pagi yang tenang, kopi hangat, dan daftar tugas yang masih panjang.", suka: 120, komentar: [{ username: "michaelw", isi: "Semangat, pasti selesai." }] },
  { nama: "Michael Williams", username: "michaelw", isi: "Ada yang punya rekomendasi buku tentang desain web?", suka: 64, komentar: [] },
  { nama: "Sophia Brown", username: "sophiab", isi: "Hujan lagi hari ini. Waktu yang pas untuk menulis kode.", suka: 203, komentar: [{ username: "emilys", isi: "Setuju sekali." }] },
  { nama: "James Davis", username: "jamesd", isi: "Debug tiga jam, ternyata kurang satu titik koma.", suka: 311, komentar: [] },
  { nama: "Emma Miller", username: "emmam", isi: "Akhir pekan nanti ada yang mau jalan pagi?", suka: 47, komentar: [] },
];

//  State (localStorage) 
const baca = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const tulis = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const KUNCI_FEED = "feedMastodon";
let akun = baca("akun") || [];
let sesi = baca("sesi");
if (sesi && !akun.some((x) => x.id === sesi.id)) sesi = null;
let posts = (baca(KUNCI_FEED) || []).map((p) => p.media ? p : { ...p, media: p.gambar ? [{ tipe: "image", url: p.gambar, alt: p.altGambar || "" }] : [] });
let terbuka = null;   // id postingan yang kolom balasannya sedang dibuka
let memuat = false;   // true saat feed sedang diambil

//  Media buatan sendiri disimpan di IndexedDB (muat besar), alamatnya di urlLokal 
const urlLokal = new Map();
const dbBuka = () => new Promise((ok, gagal) => {
  const r = indexedDB.open("threads-mini", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("media");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => gagal(r.error);
});
async function dbOp(mode, fn) {
  const db = await dbBuka();
  return new Promise((ok, gagal) => {
    const tx = db.transaction("media", mode);
    const req = fn(tx.objectStore("media"));
    tx.oncomplete = () => ok(req && req.result);
    tx.onerror = () => gagal(tx.error);
  });
}
const simpanBlob = (k, b) => dbOp("readwrite", (s) => s.put(b, k));
const ambilBlob = (k) => dbOp("readonly", (s) => s.get(k));
const hapusBlob = (k) => dbOp("readwrite", (s) => s.delete(k));
async function muatMediaLokal() {
  for (const p of posts) for (const m of p.media) {
    if (!m.kunci || urlLokal.has(m.kunci)) continue;
    try { const b = await ambilBlob(m.kunci); if (b) urlLokal.set(m.kunci, URL.createObjectURL(b)); } catch (e) {}
  }
}
const urlMedia = (m) => (m.kunci ? urlLokal.get(m.kunci) || "" : m.url);

// Fetch API 
async function ambil(path) {
  try {
    const res = await fetch(SERVER + path);
    return res.ok ? await res.json() : null;
  } catch (e) {
    return null;
  }
}
// Isi postingan Mastodon berupa HTML diubah ke teks biasa 
function teksDariHtml(html) {
  const bersih = String(html).replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>\s*<p>/gi, "\n\n");
  const doc = new DOMParser().parseFromString(bersih, "text/html");
  doc.querySelectorAll("script,style").forEach((el) => el.remove());
  return doc.body.textContent.trim();
}
const waktuKe = (i) => new Date(Date.now() - (i + 1) * 3 * 3600000).toISOString();
const dariMastodon = (id) => String(id).startsWith("m-");
const milikLokal = (p) => String(p.id).startsWith("lokal-");

async function ambilFeed() {
  // parameter _ hanya membuat alamat unik agar tidak memakai salinan lama (cache)
  const data = await ambil(`/api/v1/timelines/tag/${TAGAR}?limit=30&_=${Date.now()}`);
  if (!Array.isArray(data)) return null;
  return data
    .filter((s) => !s.sensitive && !s.reblog)
    .map((s) => ({
      id: "m-" + s.id, userId: "m-" + s.account.id,
      nama: s.account.display_name || s.account.username, username: s.account.acct, foto: s.account.avatar,
      isi: teksDariHtml(s.content),
      media: s.media_attachments.filter((m) => ["image", "video", "gifv", "audio"].includes(m.type)).slice(0, 4)
        .map((m) => ({ tipe: m.type, url: m.type === "image" ? m.preview_url || m.url : m.url, poster: m.preview_url || "", alt: m.description || "" })),
      suka: s.favourites_count, jmlBalasan: s.replies_count,
      waktu: s.created_at, likedBy: [], komentar: null,
    }))
    .filter((p) => p.isi || p.media.length)
    .slice(0, 15);
}

function dataCadangan() {
  return CADANGAN.map((c, i) => ({
    id: "m-cad" + i, userId: "m-cad" + i, nama: c.nama, username: c.username, foto: "",
    isi: c.isi, media: [], suka: c.suka, jmlBalasan: c.komentar.length,
    waktu: waktuKe(i), likedBy: [], komentar: c.komentar,
  }));
}

// Menggabungkan feed baru dengan postingan lokal dan suka yang sudah ada
function gabung(baru) {
  const lokal = posts.filter(milikLokal);
  posts = [...lokal, ...baru.map((b) => {
    const lama = posts.find((x) => x.id === b.id);
    return lama ? { ...b, likedBy: lama.likedBy, komentar: lama.komentar || b.komentar } : b;
  })];
  tulis(KUNCI_FEED, posts);
}

// Mengambil feed terbaru
async function segarkan() {
  memuat = true;
  if (!posts.length) tampil();
  const baru = await ambilFeed();
  let hasil = -1;
  if (baru && baru.length) {
    const lama = new Set(posts.filter((p) => dariMastodon(p.id)).map((p) => p.id));
    hasil = baru.filter((b) => !lama.has(b.id)).length;
    gabung(baru);
  } else if (!posts.some((p) => dariMastodon(p.id))) {
    gabung(dataCadangan());
  }
  memuat = false;
  await muatMediaLokal();
  tampil();
  return hasil;
}

async function muatBalasan(p) {
  if (p.komentar) return;
  const d = dariMastodon(p.id) && !p.id.startsWith("m-cad") ? await ambil(`/api/v1/statuses/${p.id.slice(2)}/context`) : null;
  p.komentar = d && Array.isArray(d.descendants)
    ? d.descendants.slice(0, 20).map((c) => ({ username: c.account.acct, isi: teksDariHtml(c.content) }))
    : [];
  tulis(KUNCI_FEED, posts);
}

// ===== Elemen halaman =====
const halamanLogin = document.getElementById("halaman-login");
const halamanBeranda = document.getElementById("halaman-beranda");
const halamanProfil = document.getElementById("halaman-profil");
const nav = document.getElementById("nav");
const tombolKeluar = document.getElementById("keluar");
const formLogin = document.querySelector("form-login");
const formDaftar = document.querySelector("form-daftar");
const pesanAuth = document.getElementById("pesan-auth");
const tombolGanti = document.getElementById("ganti-form");
const feed = document.getElementById("feed");
const daftarProfil = document.getElementById("daftar-profil");

// Navigasi antar halaman 
function rute() {
  const profil = location.hash === "#profil";
  nav.hidden = !sesi;
  halamanBeranda.hidden = !sesi || profil;
  halamanProfil.hidden = !sesi || !profil;
  document.getElementById("nav-beranda").setAttribute("aria-current", profil ? "false" : "page");
  document.getElementById("nav-profil").setAttribute("aria-current", profil ? "page" : "false");
}
window.addEventListener("hashchange", () => { rute(); window.scrollTo(0, 0); });

function tampilHalaman() {
  halamanLogin.hidden = !!sesi;
  tombolKeluar.hidden = !sesi;
  rute();
}

// Daftar & login 
function tampilForm(daftar) {
  formLogin.hidden = daftar;
  formDaftar.hidden = !daftar;
  document.getElementById("jl").textContent = daftar ? "Buat akun" : "Masuk";
  tombolGanti.textContent = daftar ? "Sudah punya akun? Masuk" : "Belum punya akun? Daftar";
  pesanAuth.textContent = "";
}
tombolGanti.addEventListener("click", () => tampilForm(!formLogin.hidden));

formDaftar.addEventListener("daftar-submit", (e) => {
  const d = e.detail;
  if (akun.some((x) => x.username.toLowerCase() === d.username.toLowerCase())) { formDaftar.setErr("username", "Username sudah dipakai."); return; }
  if (akun.some((x) => x.email.toLowerCase() === d.email.toLowerCase())) { formDaftar.setErr("email", "Email sudah terdaftar."); return; }
  akun.push({ id: "u-" + Date.now(), username: d.username, name: d.nama, email: d.email, password: d.password });
  tulis("akun", akun);
  formDaftar.reset();
  tampilForm(false);
  formLogin.form.elements.username.value = d.username;
  pesanAuth.textContent = "Akun berhasil dibuat. Silakan masuk.";
});

formLogin.addEventListener("login-submit", (e) => {
  const { username, password } = e.detail;
  const a = akun.find((x) => x.username.toLowerCase() === username.toLowerCase() && x.password === password);
  if (!a) { formLogin.tampilkanError(akun.length ? "Username atau password salah." : "Belum ada akun. Daftar dulu."); return; }
  sesi = { id: a.id, name: a.name, username: a.username, email: a.email };
  tulis("sesi", sesi);
  pesanAuth.textContent = "";
  if (location.hash !== "#profil") location.hash = "#beranda";
  masuk();
});

tombolKeluar.addEventListener("click", () => {
  try { localStorage.removeItem("sesi"); } catch (e) {}
  sesi = null; terbuka = null;
  formLogin.reset();
  tampilHalaman();
});

// Setiap kali halaman dibuka, feed diambil ulang dari Mastodon
async function masuk() {
  tampilHalaman();
  await muatMediaLokal();
  if (posts.length) tampil();
  await segarkan();
}

document.getElementById("muat-ulang").addEventListener("click", async (e) => {
  const tombol = e.currentTarget;
  tombol.disabled = true; tombol.textContent = "Memuat...";
  const hasil = await segarkan();
  tombol.textContent = hasil < 0 ? "Gagal memuat" : hasil ? `${hasil} postingan baru` : "Belum ada yang baru";
  setTimeout(() => { tombol.textContent = "Muat ulang"; tombol.disabled = false; }, 2500);
});

// ===== Render =====
function buatBalasan(p) {
  const box = document.createElement("div");
  box.className = "balasan";
  if (!p.komentar) { box.textContent = "Memuat balasan..."; return box; }
  if (!p.komentar.length) {
    const kosong = document.createElement("p");
    kosong.className = "kosong"; kosong.textContent = "Belum ada balasan.";
    box.append(kosong);
  }
  p.komentar.forEach((c) => {
    const item = document.createElement("div");
    item.className = "item";
    const nama = document.createElement("b");
    nama.textContent = "@" + c.username;
    const isi = document.createElement("span");
    isi.textContent = " " + c.isi;
    item.append(nama, isi);
    box.append(item);
  });
  const form = document.createElement("form");
  form.noValidate = true;
  form.innerHTML = '<input name="balas" placeholder="Tulis balasan" aria-label="Tulis balasan" autocomplete="off"><span class="err" aria-live="polite"></span><button class="utama" type="submit">Balas</button>';
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const teks = form.elements.balas.value.trim();
    const pesan = !teks ? "Balasan tidak boleh kosong." : teks.length > 150 ? "Maksimal 150 karakter." : "";
    form.querySelector(".err").textContent = pesan;
    form.elements.balas.setAttribute("aria-invalid", pesan ? "true" : "false");
    if (pesan) return;
    p.komentar.push({ username: sesi.username, isi: teks });
    tulis(KUNCI_FEED, posts); tampil();
  });
  box.append(form);
  return box;
}

function buatKartu(p) {
  const k = document.createElement("kartu-thread");
  k.dataset.id = p.id;
  k.setAttribute("nama", p.nama); k.setAttribute("username", p.username);
  k.setAttribute("foto", p.foto || ""); k.setAttribute("isi", p.isi);
  k.setAttribute("media", JSON.stringify(p.media.map((m) => ({ tipe: m.tipe, url: urlMedia(m), poster: m.poster || "", alt: m.alt || "" })).filter((m) => m.url)));
  k.setAttribute("waktu", p.waktu);
  k.setAttribute("like", p.suka + p.likedBy.length);
  k.setAttribute("liked", p.likedBy.includes(sesi.username));
  k.setAttribute("balasan", p.komentar ? p.komentar.length : p.jmlBalasan);
  k.setAttribute("milik", p.userId === sesi.id);
  return k;
}

function isiDaftar(wadah, daftar, teksKosong) {
  wadah.replaceChildren();
  if (!daftar.length) {
    const p = document.createElement("p"); p.className = "kosong"; p.textContent = teksKosong;
    wadah.append(p);
  }
  daftar.forEach((p) => {
    wadah.append(buatKartu(p));
    if (terbuka === p.id) wadah.append(buatBalasan(p));
  });
}

function tampil() {
  if (!sesi) return;
  const urut = [...posts].sort((a, b) => b.waktu.localeCompare(a.waktu));
  isiDaftar(feed, urut, memuat ? "Memuat postingan..." : "Belum ada postingan.");
  const saya = urut.filter((p) => p.userId === sesi.id);
  isiDaftar(daftarProfil, saya, "Anda belum memposting apa pun.");
  const avatar = document.getElementById("p-avatar");
  avatar.textContent = sesi.name.charAt(0).toUpperCase();
  document.getElementById("p-nama").textContent = sesi.name;
  document.getElementById("p-user").textContent = "@" + sesi.username;
  document.getElementById("p-email").textContent = sesi.email;
  document.getElementById("p-jumlah").textContent = saya.length;
  document.getElementById("p-suka").textContent = saya.reduce((n, p) => n + p.likedBy.length, 0);
  document.getElementById("p-media").textContent = saya.reduce((n, p) => n + p.media.length, 0);
}

// Event dari kartu 
const cari = (e) => posts.find((p) => String(p.id) === e.target.dataset.id);
[feed, daftarProfil].forEach((wadah) => {
  wadah.addEventListener("like-thread", (e) => {
    const p = cari(e);
    const i = p.likedBy.indexOf(sesi.username);
    if (i >= 0) p.likedBy.splice(i, 1); else p.likedBy.push(sesi.username);
    tulis(KUNCI_FEED, posts); tampil();
  });
  wadah.addEventListener("balas-thread", async (e) => {
    const p = cari(e);
    terbuka = terbuka === p.id ? null : p.id;
    tampil();
    if (terbuka) { await muatBalasan(p); tampil(); }
  });
  wadah.addEventListener("hapus-thread", (e) => {
    const p = cari(e);
    p.media.forEach((m) => {
      if (!m.kunci) return;
      hapusBlob(m.kunci).catch(() => {});
      if (urlLokal.has(m.kunci)) { URL.revokeObjectURL(urlLokal.get(m.kunci)); urlLokal.delete(m.kunci); }
    });
    posts = posts.filter((x) => x !== p);
    if (terbuka === p.id) terbuka = null;
    tulis(KUNCI_FEED, posts); tampil();
  });
  wadah.addEventListener("edit-thread", (e) => {
    const p = cari(e);
    const baru = prompt("Ubah postingan:", p.isi);
    if (baru === null) return;
    if ((!baru.trim() && !p.media.length) || baru.length > 280) { alert("Postingan maksimal 280 karakter dan tidak boleh kosong."); return; }
    p.isi = baru.trim();
    tulis(KUNCI_FEED, posts); tampil();
  });
});

//  Form postingan: teks, foto, video 
const MAKS_BERKAS = 4, MAKS_GAMBAR = 5 * 1024 * 1024, MAKS_VIDEO = 25 * 1024 * 1024;
const formPost = document.getElementById("form-post");
const isi = document.getElementById("isi");
const hitung = document.getElementById("hitung");
const eIsi = document.getElementById("e-isi");
const inputBerkas = document.getElementById("berkas");
const pratinjau = document.getElementById("pratinjau");
let berkas = []; // berkas yang dipilih: { file, url }

function tampilPratinjau() {
  pratinjau.replaceChildren();
  berkas.forEach((b, i) => {
    const kotak = document.createElement("div"); kotak.className = "pv";
    const video = b.file.type.startsWith("video/");
    const el = document.createElement(video ? "video" : "img");
    el.src = b.url;
    if (video) el.muted = true; else el.alt = "Pratinjau " + b.file.name;
    const x = document.createElement("button");
    x.type = "button"; x.textContent = "\u00d7"; x.setAttribute("aria-label", "Hapus " + b.file.name);
    x.addEventListener("click", () => { URL.revokeObjectURL(b.url); berkas.splice(i, 1); tampilPratinjau(); });
    kotak.append(el, x); pratinjau.append(kotak);
  });
}

inputBerkas.addEventListener("change", () => {
  let pesan = "";
  for (const f of inputBerkas.files) {
    if (berkas.length >= MAKS_BERKAS) { pesan = "Maksimal 4 foto atau video per postingan."; break; }
    const gambar = f.type.startsWith("image/"), video = f.type.startsWith("video/");
    if (!gambar && !video) { pesan = `${f.name}: hanya foto atau video yang diizinkan.`; continue; }
    if (f.size > (gambar ? MAKS_GAMBAR : MAKS_VIDEO)) { pesan = `${f.name}: terlalu besar (maksimal ${gambar ? "5 MB untuk foto" : "25 MB untuk video"}).`; continue; }
    berkas.push({ file: f, url: URL.createObjectURL(f) });
  }
  inputBerkas.value = "";
  eIsi.textContent = pesan;
  tampilPratinjau();
});

isi.addEventListener("input", () => {
  hitung.textContent = `${isi.value.length}/280`;
  hitung.classList.toggle("lebih", isi.value.length > 280);
});

formPost.addEventListener("submit", async (e) => {
  e.preventDefault();
  const teks = isi.value.trim();
  const pesan = !teks && !berkas.length ? "Tulis sesuatu atau tambahkan foto atau video." : teks.length > 280 ? "Maksimal 280 karakter." : "";
  eIsi.textContent = pesan;
  isi.setAttribute("aria-invalid", pesan ? "true" : "false");
  if (pesan) return;
  const tombol = formPost.querySelector('button[type="submit"]');
  tombol.disabled = true;
  const media = [];
  for (const [i, b] of berkas.entries()) {
    const kunci = `mid-${Date.now()}-${i}`;
    try { await simpanBlob(kunci, b.file); } catch (err) {}
    urlLokal.set(kunci, b.url);
    media.push({ tipe: b.file.type.startsWith("video/") ? "video" : "image", kunci, alt: "" });
  }
  berkas = []; tampilPratinjau();
  posts.push({ id: "lokal-" + Date.now(), userId: sesi.id, nama: sesi.name, username: sesi.username, foto: "", isi: teks, media, suka: 0, jmlBalasan: 0, waktu: new Date().toISOString(), likedBy: [], komentar: [] });
  tulis(KUNCI_FEED, posts); tampil();
  isi.value = ""; hitung.textContent = "0/280";
  tombol.disabled = false;
});

// Reset data 
document.getElementById("reset").addEventListener("click", () => {
  if (!confirm("Hapus semua akun, sesi, postingan, dan media di browser ini?")) return;
  [KUNCI_FEED, "akun", "sesi", "feed", "posts"].forEach((k) => { try { localStorage.removeItem(k); } catch (e) {} });
  urlLokal.forEach((u) => URL.revokeObjectURL(u)); urlLokal.clear();
  try { indexedDB.deleteDatabase("threads-mini"); } catch (e) {}
  akun = []; sesi = null; posts = []; terbuka = null;
  formLogin.reset(); formDaftar.reset();
  tampilForm(false);
  tampilHalaman();
  pesanAuth.textContent = "Semua data sudah dihapus.";
});

// Mulai
tampilHalaman();
if (sesi) masuk();
