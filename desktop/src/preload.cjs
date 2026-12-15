const { contextBridge, ipcRenderer } = require('electron');

// The editor talks to the app only through this one door (see shared/host.js for the methods).
contextBridge.exposeInMainWorld('SketchDocHost', {
  call: (method, payload) => ipcRenderer.invoke('host:call', method, payload).then((r) => {
    if (r && r.ok) return r.value;
    throw new Error((r && r.error) || '알 수 없는 오류가 났어요');
  }),
});
