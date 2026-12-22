// Only the hidden worker can report idle or acknowledged upload boundaries.
const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('hdrDeliveryMemory', {
  diagnosticEvent: value => ipcRenderer.send("desktop:diagnostic-event", value),
  releaseUploads: () => ipcRenderer.invoke('desktop:delivery-memory-idle', 'uploads'),
  idle: value => ipcRenderer.invoke('desktop:delivery-memory-idle', value === true),
});
