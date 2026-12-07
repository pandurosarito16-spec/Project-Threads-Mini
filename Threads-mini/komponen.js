"use strict";

// Komponen <tombol-tema>: ganti tema terang/gelap 
class TombolTema extends HTMLElement {
  connectedCallback() {
    this.innerHTML = '<button type="button"></button>';
    this.tombol = this.querySelector("button");
    let tema = null;
    try { tema = localStorage.getItem("tema"); } catch (e) {}
    this.terapkan(tema || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
    this.tombol.addEventListener("click", () => {
      const baru = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      this.terapkan(baru);
      try { localStorage.setItem("tema", baru); } catch (e) {}
    });
  }
  terapkan(tema) {
    document.documentElement.dataset.theme = tema;
    this.tombol.textContent = tema === "dark" ? "Tema terang" : "Tema gelap";
  }
}
customElements.define("tombol-tema", TombolTema);

// Kelas dasar form autentikasi: membuat kolom, menampilkan error, dan reset
class FormAuth extends HTMLElement {
  kolom(nama, label, tipe = "text", auto = "off") {
    return `<label>${label}<input name="${nama}" type="${tipe}" autocomplete="${auto}">
      <span class="err" data-e="${nama}" aria-live="polite"></span></label>`;
  }
  bangun(kolomHtml, tombol, namaEvent) {
    this.innerHTML = `<form novalidate>${kolomHtml}
      <p class="err" data-e="umum" role="alert"></p>
      <button class="utama" type="submit">${tombol}</button></form>`;
    this.form = this.querySelector("form");
    this.form.addEventListener("submit", (e) => {
      e.preventDefault();
      this.setErr("umum", "");
      if (!this.validasi()) return;
      this.dispatchEvent(new CustomEvent(namaEvent, { bubbles: true, detail: this.data() }));
    });
  }
  nilai(nama) { return this.form.elements[nama].value; }
  setErr(nama, pesan) {
    this.querySelector(`[data-e="${nama}"]`).textContent = pesan;
    const input = this.form.elements[nama];
    if (input) input.setAttribute("aria-invalid", pesan ? "true" : "false");
    return !pesan;
  }
  tampilkanError(pesan) { this.setErr("umum", pesan); }
  reset() {
    this.form.reset();
    this.form.querySelectorAll(".err").forEach((s) => (s.textContent = ""));
    this.form.querySelectorAll("input").forEach((i) => i.removeAttribute("aria-invalid"));
  }
}

// Komponen <form-login>: validasi, lalu mengirim event "login-submit"
class FormLogin extends FormAuth {
  connectedCallback() {
    this.bangun(this.kolom("username", "Username", "text", "username") +
      this.kolom("password", "Password", "password", "current-password"), "Masuk", "login-submit");
  }
  data() { return { username: this.nilai("username").trim(), password: this.nilai("password") }; }
  validasi() {
    const a = this.setErr("username", this.nilai("username").trim() ? "" : "Username wajib diisi.");
    const b = this.setErr("password", this.nilai("password") ? "" : "Password wajib diisi.");
    return a && b;
  }
}
customElements.define("form-login", FormLogin);

// Komponen <form-daftar>: validasi pendaftaran akun, lalu mengirim event "daftar-submit"
class FormDaftar extends FormAuth {
  connectedCallback() {
    this.bangun(this.kolom("username", "Username", "text", "username") +
      this.kolom("nama", "Nama lengkap", "text", "name") +
      this.kolom("email", "Email", "email", "email") +
      this.kolom("password", "Password", "password", "new-password") +
      this.kolom("konfirmasi", "Konfirmasi password", "password", "new-password"), "Buat akun", "daftar-submit");
  }
  data() {
    return { username: this.nilai("username").trim(), nama: this.nilai("nama").trim(), email: this.nilai("email").trim(), password: this.nilai("password") };
  }
  validasi() {
    const d = this.data(), konf = this.nilai("konfirmasi");
    const a = this.setErr("username", /^\w{4,20}$/.test(d.username) ? "" : "Username 4 sampai 20 karakter: huruf, angka, atau garis bawah.");
    const b = this.setErr("nama", d.nama.length >= 3 ? "" : "Nama minimal 3 karakter.");
    const c = this.setErr("email", /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email) ? "" : "Format email tidak valid.");
    const e = this.setErr("password", d.password.length >= 8 ? "" : "Password minimal 8 karakter.");
    const f = this.setErr("konfirmasi", konf === d.password ? "" : "Konfirmasi password harus sama.");
    return a && b && c && e && f;
  }
}
customElements.define("form-daftar", FormDaftar);

// Komponen <kartu-thread>: menampilkan satu postingan dari atribut
class KartuThread extends HTMLElement {
  static get observedAttributes() { return ["nama", "username", "foto", "isi", "media", "waktu", "like", "liked", "balasan", "milik"]; }
  connectedCallback() { this.render(); }
  attributeChangedCallback() { if (this.isConnected) this.render(); }
  render() {
    const nama = this.getAttribute("nama") || "";
    const liked = this.getAttribute("liked") === "true";
    const waktu = this.getAttribute("waktu");
    this.innerHTML = `<article class="thread">
      <div class="avatar" aria-hidden="true"></div>
      <div><header><span class="nama"></span> <span class="meta"><span class="user"></span> &middot; <time></time></span></header>
      <p class="isi"></p>
      <div class="aksi"><button type="button" class="b-like"></button><button type="button" class="b-balas"></button></div></div></article>`;
    const avatar = this.querySelector(".avatar");
    avatar.textContent = nama.charAt(0).toUpperCase();
    const foto = this.getAttribute("foto");
    if (foto) {
      const img = document.createElement("img");
      img.alt = ""; img.src = foto;
      img.onload = () => avatar.replaceChildren(img); // jika gagal dimuat, huruf awal tetap tampil
    }
    this.querySelector(".nama").textContent = nama;
    this.querySelector(".user").textContent = "@" + (this.getAttribute("username") || "");
    const t = this.querySelector("time");
    t.dateTime = waktu || "";
    t.textContent = waktu ? new Date(waktu).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
    this.querySelector(".isi").textContent = this.getAttribute("isi") || "";
    let media = [];
    try { media = JSON.parse(this.getAttribute("media") || "[]"); } catch (e) {}
    if (media.length) {
      const galeri = document.createElement("div");
      galeri.className = "galeri n" + Math.min(media.length, 4);
      media.slice(0, 4).forEach((m) => {
        let el;
        if (m.tipe === "video" || m.tipe === "gifv") {
          el = document.createElement("video");
          el.src = m.url; el.poster = m.poster || ""; el.preload = "metadata"; el.playsInline = true;
          if (m.tipe === "gifv") { el.autoplay = true; el.loop = true; el.muted = true; } else { el.controls = true; }
        } else if (m.tipe === "audio") {
          el = document.createElement("audio"); el.src = m.url; el.controls = true;
        } else {
          el = document.createElement("img"); el.loading = "lazy"; el.alt = m.alt || ""; el.src = m.url;
          el.onerror = () => el.remove(); // jika gagal dimuat, gambar dibuang
        }
        galeri.append(el);
      });
      this.querySelector(".isi").after(galeri);
    }
    const like = this.querySelector(".b-like");
    like.textContent = `${liked ? "Disukai" : "Suka"} (${this.getAttribute("like") || 0})`;
    like.setAttribute("aria-pressed", liked);
    like.onclick = () => this.kirim("like-thread");
    const balas = this.querySelector(".b-balas");
    const n = this.getAttribute("balasan");
    balas.textContent = n === null ? "Balas" : `Balas (${n})`;
    balas.onclick = () => this.kirim("balas-thread");
    if (this.getAttribute("milik") === "true") {
      const aksi = this.querySelector(".aksi");
      for (const [kelas, teks, event] of [["b-edit", "Edit", "edit-thread"], ["b-hapus", "Hapus", "hapus-thread"]]) {
        const b = document.createElement("button");
        b.type = "button"; b.className = kelas; b.textContent = teks;
        b.onclick = () => this.kirim(event);
        aksi.append(b);
      }
    }
  }
  kirim(nama) { this.dispatchEvent(new CustomEvent(nama, { bubbles: true })); }
}
customElements.define("kartu-thread", KartuThread);
