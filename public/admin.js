let apps = [];
let selectedAppId = "";

const appList = document.getElementById("adminAppList");
const editorPanel = document.getElementById("editorPanel");
const editorTemplate = document.getElementById("editorTemplate");
const newAppButton = document.getElementById("newAppButton");
const logoutButton = document.getElementById("logoutButton");

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  if (response.status === 401) {
    window.location.href = "/admin/login.html";
    throw new Error("Unauthorized");
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || "Request failed");
  }
  return response.status === 204 ? null : response.json();
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function sortVersions(versions) {
  return [...(versions || [])].sort((a, b) => Number(b.build || 0) - Number(a.build || 0));
}

async function loadApps() {
  const data = await api("/api/admin/apps");
  apps = data.apps || [];
  if (!selectedAppId && apps[0]) {
    selectedAppId = apps[0].id;
  }
  renderAppList();
  renderEditor();
}

function renderAppList() {
  appList.innerHTML = apps
    .map((app) => {
      const latest = sortVersions(app.versions)[0];
      return `
        <button class="app-list-item ${app.id === selectedAppId ? "active" : ""}" data-app-id="${app.id}" type="button">
          <strong>${app.name}</strong>
          <span>${app.id} · ${latest ? latest.version : "无版本"}</span>
        </button>
      `;
    })
    .join("");

  appList.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      selectedAppId = button.dataset.appId;
      renderAppList();
      renderEditor();
    });
  });
}

function fillForm(form, values) {
  for (const [key, value] of Object.entries(values)) {
    const field = form.elements[key];
    if (!field) continue;
    if (field.type === "checkbox") {
      field.checked = Boolean(value);
    } else if (Array.isArray(value)) {
      field.value = value.join("\n");
    } else {
      field.value = value ?? "";
    }
  }
}

function formJson(form) {
  const data = Object.fromEntries(new FormData(form));
  form.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    data[input.name] = input.checked;
  });
  return data;
}

function renderEditor(createMode = false) {
  const app = createMode ? null : apps.find((item) => item.id === selectedAppId);
  if (!app && !createMode) {
    editorPanel.innerHTML = '<p class="empty">请选择一个 App，或创建新的 App。</p>';
    return;
  }

  editorPanel.innerHTML = "";
  editorPanel.appendChild(editorTemplate.content.cloneNode(true));

  const appForm = document.getElementById("appForm");
  const versionForm = document.getElementById("versionForm");
  const deleteAppButton = document.getElementById("deleteAppButton");
  const versionList = document.getElementById("versionList");
  const idInput = appForm.elements.id;

  fillForm(appForm, app || { id: "", name: "", platform: "windows-x64", homepage: "", description: "" });
  fillForm(versionForm, { build: 1, releaseDate: today(), forceUpdate: false });

  if (!createMode) {
    idInput.disabled = true;
  }

  deleteAppButton.hidden = createMode;

  appForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = formJson(appForm);
    if (createMode) {
      const created = await api("/api/admin/apps", { method: "POST", body: JSON.stringify(payload) });
      selectedAppId = created.id;
    } else {
      await api(`/api/admin/apps/${app.id}`, { method: "PUT", body: JSON.stringify(payload) });
    }
    await loadApps();
  });

  deleteAppButton.addEventListener("click", async () => {
    if (!window.confirm(`确定删除 ${app.name} 吗？`)) {
      return;
    }
    await api(`/api/admin/apps/${app.id}`, { method: "DELETE" });
    selectedAppId = "";
    await loadApps();
  });

  versionForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (createMode) {
      window.alert("请先保存 App，再添加版本。");
      return;
    }
    await api(`/api/admin/apps/${app.id}/versions`, {
      method: "POST",
      body: JSON.stringify(formJson(versionForm))
    });
    versionForm.reset();
    fillForm(versionForm, { build: 1, releaseDate: today(), forceUpdate: false });
    await loadApps();
  });

  renderVersions(app, versionList);
}

function renderVersions(app, versionList) {
  if (!app || !app.versions?.length) {
    versionList.innerHTML = '<p class="empty">还没有版本。</p>';
    return;
  }

  versionList.innerHTML = sortVersions(app.versions)
    .map((version) => `
      <article class="version-row">
        <div>
          <strong>${version.version}</strong>
          <span>build ${version.build || 0} · ${version.releaseDate || "-"}</span>
          <a href="${version.downloadUrl}" target="_blank" rel="noreferrer">下载链接</a>
        </div>
        <button class="danger-button" data-version="${version.version}" type="button">删除</button>
      </article>
    `)
    .join("");

  versionList.querySelectorAll("button[data-version]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!window.confirm(`确定删除版本 ${button.dataset.version} 吗？`)) {
        return;
      }
      await api(`/api/admin/apps/${app.id}/versions/${encodeURIComponent(button.dataset.version)}`, { method: "DELETE" });
      await loadApps();
    });
  });
}

newAppButton.addEventListener("click", () => {
  selectedAppId = "";
  renderAppList();
  renderEditor(true);
});

logoutButton.addEventListener("click", async () => {
  await api("/api/admin/logout", { method: "POST" });
  window.location.href = "/admin/login.html";
});

api("/api/admin/me")
  .then(loadApps)
  .catch(() => {});
