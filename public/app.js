const appGrid = document.getElementById("appGrid");

function formatSize(bytes) {
  if (!bytes) {
    return "未知大小";
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function renderApps(apps) {
  if (!apps.length) {
    appGrid.innerHTML = '<p class="empty">还没有发布任何 App。</p>';
    return;
  }

  appGrid.innerHTML = apps
    .map((app) => {
      const latest = app.latest;
      const changelog = latest?.changelog?.map((item) => `<li>${item}</li>`).join("") || "<li>暂无更新说明</li>";
      return `
        <article class="app-card">
          <div class="app-card-head">
            <div>
              <p class="eyebrow">${app.platform || "Any Platform"}</p>
              <h3>${app.name}</h3>
            </div>
            <span class="version-badge">${latest ? latest.version : "未发布"}</span>
          </div>
          <p>${app.description || "暂无介绍。"}</p>
          <dl class="compact-meta">
            <div><dt>构建号</dt><dd>${latest?.build ?? "-"}</dd></div>
            <div><dt>发布日期</dt><dd>${latest?.releaseDate || "-"}</dd></div>
            <div><dt>文件大小</dt><dd>${formatSize(latest?.sizeBytes)}</dd></div>
          </dl>
          <ul class="changelog">${changelog}</ul>
          <div class="card-actions">
            ${
              latest
                ? `<a class="primary-button" href="${latest.downloadUrl}">下载最新版本</a>
                   <a class="secondary-button" href="/api/apps/${app.id}/latest">更新接口</a>`
                : '<span class="empty">暂无下载</span>'
            }
          </div>
        </article>
      `;
    })
    .join("");
}

fetch("/api/apps", { cache: "no-store" })
  .then((response) => response.json())
  .then((data) => renderApps(data.apps || []))
  .catch(() => {
    appGrid.innerHTML = '<p class="empty">应用列表加载失败。</p>';
  });
