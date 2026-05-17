const form = document.getElementById("loginForm");
const errorBox = document.getElementById("loginError");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorBox.textContent = "";
  const formData = new FormData(form);

  const response = await fetch("/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(Object.fromEntries(formData))
  });

  if (response.ok) {
    window.location.href = "/admin/";
    return;
  }

  errorBox.textContent = "登录失败，请检查用户名和密码。";
});
