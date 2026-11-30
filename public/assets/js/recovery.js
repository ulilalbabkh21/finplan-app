export function mountRecovery(root, api, login) {
  const form = root.querySelector("#auth-form"),
    forgot = root.querySelector("#forgot-password");
  const render = (token) => {
    root.querySelector(".auth").classList.add("auth-single");
    root.querySelector("#auth-title").textContent = token ? "Reset password" : "Lupa password";
    root.querySelector("#auth-subtitle").textContent = "Mulai perjalanan keuanganmu.";
    form.innerHTML = token
      ? '<label>Password baru<input type="password" name="password" minlength="12" maxlength="128" required autocomplete="new-password"></label><label>Konfirmasi password<input type="password" name="confirm" required autocomplete="new-password"></label><button>Simpan password</button>'
      : '<label>Email terdaftar<input name="email" type="email" required></label><button>Kirim link reset</button>';
    form.insertAdjacentHTML("beforeend", '<p role="status"></p>');
    root.querySelector("#register-toggle").hidden = true;
    root.querySelector("#resend-verification").hidden = true;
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
  const verify = /^#verify=([a-f0-9]{64})$/.exec(location.hash);
  if (verify) {
    history.replaceState(null, "", location.pathname);
    root.querySelector(".auth").classList.add("auth-single");
    root.querySelector("#auth-title").textContent = "Verifikasi email";
    root.querySelector("#register-toggle").hidden = true;
    root.querySelector("#resend-verification").hidden = true;
    forgot.textContent = "Kembali ke login";
    forgot.onclick = login;
    form.innerHTML = '<button>Verifikasi email</button><p role="status"></p>';
    form.onsubmit = async e => {
      e.preventDefault(); const btn=form.querySelector("button"),msg=form.querySelector("[role=status]");btn.disabled=true;
      try { await api("auth/verify-email","POST",{token:verify[1]});msg.textContent="Email berhasil diverifikasi. Silakan login.";btn.hidden=true; }
      catch(err){msg.textContent=err.message;}finally{btn.disabled=false;}
    };
    return;
  }
  const match = /^#reset=([a-f0-9]{64})$/.exec(location.hash);
  if (match) {
    history.replaceState(null, "", location.pathname);
    render(match[1]);
  }
}
