export class BrowserWindow {
    constructor() {
        this.webContents = {
            send: () => {}
        };
    }
    isDestroyed() { return false; }
}
export class IpcMain {}
export const dialog = {
    showOpenDialog: async () => ({ canceled: true, filePaths: [] })
};
export default {
    BrowserWindow,
    IpcMain,
    dialog
};
