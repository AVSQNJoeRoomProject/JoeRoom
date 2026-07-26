const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("joeRoomUpdates", {
  getStatus: () => ipcRenderer.invoke("joeroom-updates:status"),
  check: () => ipcRenderer.invoke("joeroom-updates:check"),
  restartToInstall: () => ipcRenderer.invoke("joeroom-updates:restart"),
  onStatus: (listener) => {
    const handler = (_event, status) => listener(status);
    ipcRenderer.on("joeroom-updates:status-changed", handler);
    return () => ipcRenderer.removeListener("joeroom-updates:status-changed", handler);
  },
});
