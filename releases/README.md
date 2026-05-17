# Releases

Put installer files in this folder, then update `data/latest.json`.

Recommended naming examples:

- `your-app-1.0.0-windows-x64.zip`
- `your-app-1.0.0-windows-x64.exe`
- `your-app-1.0.0-macos-universal.dmg`

For Windows PowerShell, you can calculate SHA-256 like this:

```powershell
Get-FileHash .\releases\your-app-1.0.0-windows-x64.zip -Algorithm SHA256
```
