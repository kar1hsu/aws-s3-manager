const { contextBridge, ipcRenderer } = require('electron')
const localeArg = process.argv.find(arg => arg.startsWith('--s3-system-language='))

// Electron 45 的沙盒 preload 只依赖 electron；不向页面暴露通用 IPC / 文件系统。
contextBridge.exposeInMainWorld('electron', {
  systemLanguage: localeArg ? localeArg.split('=')[1] : navigator.language,
  config: {
    readConfig: () => ipcRenderer.invoke('readConfig'),
    saveConfig: (config) => ipcRenderer.invoke('saveConfig', config)
  }
})
