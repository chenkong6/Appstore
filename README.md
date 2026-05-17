# Software Release Site

这是一个轻量的软件发布网站，适合用来发布多个 App，并给已经安装的客户端提供自动更新接口。

## 功能

- 前台展示 App 列表、最新版本和下载按钮。
- 管理员登录后台，维护每个 App 的信息。
- 每个 App 可以添加多个版本。
- 每个版本可以填写下载链接和源下载链接，适合使用 GitHub Release 文件地址。
- 客户端 App 可以请求 latest 接口检查更新。

## 运行

```powershell
npm start
```

默认地址：

```text
http://localhost:3000
```

后台地址：

```text
http://localhost:3000/admin/login.html
```

默认账号：

```text
admin
```

默认密码：

```text
admin123
```

正式部署前建议设置环境变量：

```powershell
$env:ADMIN_USER="your-admin"
$env:ADMIN_PASSWORD="your-strong-password"
$env:SESSION_SECRET="a-long-random-secret"
npm start
```

## 使用 GitHub 作为下载源

1. 在 GitHub 仓库创建 Release。
2. 上传安装包，例如 `your-app-1.0.1-windows-x64.exe`。
3. 复制该文件的下载链接。
4. 进入后台，给对应 App 添加版本。
5. 把 GitHub 文件地址填到“下载链接”和“源下载链接”。

如果文件放在本站，也可以把安装包放入 `releases/`，然后填写类似：

```text
/releases/your-app-1.0.1-windows-x64.exe
```

## 自动更新接口

获取全部 App：

```text
GET /api/apps
```

获取某个 App 的最新版本：

```text
GET /api/apps/{appId}/latest
```

兼容旧客户端的默认接口：

```text
GET /api/latest
```

客户端更新逻辑建议：

1. App 启动或用户点击“检查更新”时请求 `/api/apps/{appId}/latest`。
2. 对比本地版本和接口返回的 `version` 或 `build`。
3. 如果服务器版本更高，展示 `changelog` 并下载 `downloadUrl`。
4. 下载完成后计算 SHA-256，和接口返回的 `sha256` 一致再安装。

## 数据文件

App 和版本数据保存在：

```text
data/apps.json
```

这是纯 JSON 文件，方便备份、迁移和手动修改。

## 部署提醒

生产环境请启用 HTTPS。客户端自动更新也应该使用 HTTPS 地址，避免安装包在传输过程中被篡改。
