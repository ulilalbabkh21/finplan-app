export function mountRecovery(root, api, login) {
  const form = root.querySelector("#auth-form"),
    forgot = root.querySelector("#forgot-password");
  const render = (token) => {
    form.innerHTML = token
      ? '<h2>Password baru</h2><label>Password baru<input type="password" name="password" minlength="12" maxlength="128" required autocomplete="new-password"></label><label>Konfirmasi password<input type="password" name="confirm" required autocomplete="new-password"></label><button>Simpan password</button>'
      : '<h2>Pemulihan akun</h2><label>Email terdaftar<input name="email" type="email" required></label><button>Kirim tautan pemulihan</button>';
    form.insertAdjacentHTML("beforeend", '<p role="status"></p>');
    root.querySelector("#register-toggle").hidden = true;
    forgot.textContent = "Kembali ke login";
    forgot.onclick = login;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = form.querySelector("button"),
        msg = form.querySelector("[role=status]");
      btn.disabled = true;
      try {
        if (
          token &&
          form.elements.password.value !== form.elements.confirm.value
        )
          throw Error("Konfirmasi password tidak sesuai.");
        await api(
          "auth/" + (token ? "reset-password" : "forgot-password"),
          "POST",
          token
            ? { token, password: form.elements.password.value }
            : { email: form.elements.email.value },
        );
        form.reset();
        msg.textContent = token
          ? "Password berhasil diganti. Silakan login."
          : "Jika email terdaftar, periksa kotak masuk Anda.";
        if (token) btn.hidden = true;
      } catch (e) {
        msg.textContent = e.message;
      } finally {
        btn.disabled = false;
      }
    };
  };
  forgot.onclick = () => render(null);
  const match = /^#reset=([a-f0-9]{64})$/.exec(location.hash);
  if (match) {
    history.replaceState(null, "", location.pathname);
    render(match[1]);
  }
}
