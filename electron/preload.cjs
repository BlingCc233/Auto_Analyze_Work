const { contextBridge, ipcRenderer } = require("electron");

const dutyDesktop = Object.freeze({
  officialStatus: () => ipcRenderer.invoke("official-status"),
  officialOpenLogin: (options) => ipcRenderer.invoke("official-open-login", options),
  officialPersonnel: (query) => ipcRenderer.invoke("official-personnel", query),
  officialHistory: () => ipcRenderer.invoke("official-history"),
  officialQueryDay: (query) => ipcRenderer.invoke("official-query-day", query),
  officialSubmitPlan: (plan) => ipcRenderer.invoke("official-submit-plan", plan),
  officialReadback: (query) => ipcRenderer.invoke("official-readback", query),
  officialRollback: (request) => ipcRenderer.invoke("official-rollback", request),
  openOfficial: () => ipcRenderer.invoke("official-open-login"),
  // 自动登录
  officialAutoLogin: (credentials) => ipcRenderer.invoke("official-auto-login", credentials),
  officialCredentials: () => ipcRenderer.invoke("official-credentials"),
  // 退出登录
  officialLogout: () => ipcRenderer.invoke("official-logout")
});

contextBridge.exposeInMainWorld("dutyDesktop", dutyDesktop);
