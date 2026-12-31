import { contextBridge, ipcRenderer } from 'electron';

/** The only bridge from the window: fixed channels, string arguments. */
contextBridge.exposeInMainWorld('api', {
  get: () => ipcRenderer.invoke('state:get'),
  treeMap: () => ipcRenderer.invoke('tree:map'),
  treeArt: () => ipcRenderer.invoke('tree:art'),
  paste: (code: string) => ipcRenderer.invoke('snapshot:paste', String(code)),
  maxroll: (url: string) => ipcRenderer.invoke('snapshot:maxroll', String(url)),
  pickStage: (name: string) => ipcRenderer.invoke('stage:pick', String(name)),
  pickGuide: (key: string) => ipcRenderer.invoke('guide:pick', String(key)),
  chooseLog: () => ipcRenderer.invoke('log:choose'),
  sync: () => ipcRenderer.invoke('snapshot:sync'),
  watchPob: () => ipcRenderer.invoke('pob:watch'),
  unwatchPob: () => ipcRenderer.invoke('pob:unwatch'),
  clearCharacter: () => ipcRenderer.invoke('character:clear'),
  notMe: () => ipcRenderer.invoke('character:notMe'),
  clearGuide: () => ipcRenderer.invoke('guide:clear'),
  updateAction: () => ipcRenderer.invoke('update:act'),
  checkUpdatesNow: () => ipcRenderer.invoke('update:check'),
  setUpdates: (on: boolean) => ipcRenderer.invoke('update:toggle', on === true),
  setShowAll: (panel: string, all: boolean) => ipcRenderer.invoke('board:show', { panel: String(panel), all: all === true }),
  loadGuide: () => ipcRenderer.invoke('guide:load'),
  previewReport: (description: string) => ipcRenderer.invoke('report:preview', String(description)),
  sendReport: () => ipcRenderer.invoke('report:send'),
  onChange: (cb: (vm: unknown) => void) => {
    ipcRenderer.on('state:changed', (_e, vm) => cb(vm));
  },
});
