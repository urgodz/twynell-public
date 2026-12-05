const { contextBridge, ipcRenderer } = require('electron');

// Минимальный безопасный мост. Рендерер видит только то, что мы явно открыли.
contextBridge.exposeInMainWorld('twynell', {
  platform: process.platform,
  isDesktop: true,
  // DRM-режим: вкл/выкл аппаратного ускорения (перезапускает приложение).
  setDrm: (on) => ipcRenderer.invoke('set-drm', !!on),
  getDrm: () => ipcRenderer.invoke('get-drm'),
  // Превью товара по ссылке (для виш-листа).
  linkPreview: (url) => ipcRenderer.invoke('link-preview', url),
});
