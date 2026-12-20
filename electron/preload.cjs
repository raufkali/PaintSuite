/**
 * PaintSuite by Problos — Restricted Electron Preload Bridge
 * Context isolation enabled, renderer Node integration disabled.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('paintSuiteDesktop', {
  isDesktop: true,
  getApiConfig: () => ipcRenderer.invoke('paintsuite:get-api-config'),
  getAppInfo: () => ipcRenderer.invoke('paintsuite:get-app-info'),
  printPage: () => ipcRenderer.invoke('paintsuite:print-page'),
  savePdf: (options) => ipcRenderer.invoke('paintsuite:save-pdf', options),
});
