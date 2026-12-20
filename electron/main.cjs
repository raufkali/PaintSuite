/**
 * PaintSuite by Problos — Electron Main Process
 * Manages backend lifecycle, single-instance lock, loopback session token security,
 * WAL-safe userData storage, navigation restrictions, and native printToPDF export.
 */

const { app, BrowserWindow, ipcMain, dialog, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const net = require('node:net');
const { fork } = require('node:child_process');

let mainWindow = null;
let backendProcess = null;
let apiPort = 34210;
let apiToken = '';

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

function findFreePort(preferredPort = 34210) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', () => {
      const fallback = net.createServer();
      fallback.unref();
      fallback.listen(0, '127.0.0.1', () => {
        const addr = fallback.address();
        fallback.close(() => resolve(addr.port));
      });
    });
    server.listen(preferredPort, '127.0.0.1', () => {
      const addr = server.address();
      server.close(() => resolve(addr.port));
    });
  });
}

function waitForBackend(port, token, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = require('node:http').request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/health',
          method: 'GET',
          headers: { 'x-paintsuite-token': token },
          timeout: 1000,
        },
        (res) => {
          res.resume();
          if (res.statusCode === 200) {
            resolve();
          } else if (Date.now() - start > timeoutMs) {
            reject(new Error(`Backend returned status ${res.statusCode}`));
          } else {
            setTimeout(check, 200);
          }
        }
      );
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error('Timed out waiting for PaintSuite backend service.'));
        } else {
          setTimeout(check, 200);
        }
      });
      req.end();
    };
    check();
  });
}

async function startBackend() {
  apiPort = await findFreePort(34210);
  apiToken = crypto.randomBytes(32).toString('hex');
  const dataDir = path.join(app.getPath('userData'), 'PaintSuiteData');
  fs.mkdirSync(dataDir, { recursive: true });

  const serverEntry = app.isPackaged
    ? path.join(process.resourcesPath, 'dist-server', 'server.cjs')
    : path.join(__dirname, '..', 'dist-server', 'server.cjs');

  backendProcess = fork(serverEntry, [], {
    env: {
      ...process.env,
      PORT: String(apiPort),
      PAINTSUITE_BIND_HOST: '127.0.0.1',
      PAINTSUITE_SERVE_DIST: '1',
      PAINTSUITE_DATA_DIR: dataDir,
      PAINTSUITE_API_TOKEN: apiToken,
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });

  backendProcess.stderr.on('data', (chunk) => {
    console.error('[PaintSuite Backend]', chunk.toString());
  });

  await waitForBackend(apiPort, apiToken);
}

function stopBackend() {
  if (backendProcess && !backendProcess.killed) {
    try {
      backendProcess.kill('SIGTERM');
    } catch {
      // ignore
    }
    backendProcess = null;
  }
}

function createWindow() {
  const baseUrl = `http://127.0.0.1:${apiPort}`;

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'PaintSuite by Problos',
    backgroundColor: '#F6F7F8',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  // Restrict navigation strictly to local loopback app origin
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(baseUrl)) {
      event.preventDefault();
    }
  });

  // Block external popup windows
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Tighten Content Security Policy for offline-first desktop runtime
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          `default-src 'self' ${baseUrl} data: blob:; script-src 'self' ${baseUrl}; style-src 'self' ${baseUrl} 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' ${baseUrl} data: blob:; connect-src 'self' ${baseUrl};`,
        ],
      },
    });
  });

  mainWindow.loadURL(baseUrl);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Secure IPC handlers
ipcMain.handle('paintsuite:get-api-config', () => ({
  baseUrl: `http://127.0.0.1:${apiPort}`,
  token: apiToken,
  isDesktop: true,
}));

ipcMain.handle('paintsuite:get-app-info', () => ({
  version: app.getVersion(),
  userDataPath: path.join(app.getPath('userData'), 'PaintSuiteData'),
  platform: process.platform,
}));

ipcMain.handle('paintsuite:print-page', async () => {
  if (!mainWindow) return { ok: false };
  return new Promise((resolve) => {
    mainWindow.webContents.print({ silent: false, printBackground: true }, (success, failureReason) => {
      resolve({ ok: success, error: failureReason });
    });
  });
});

ipcMain.handle('paintsuite:save-pdf', async (_event, options = {}) => {
  if (!mainWindow) return { ok: false, error: 'Window unavailable' };
  const defaultName = typeof options.filename === 'string'
    ? path.basename(options.filename).replace(/[^a-zA-Z0-9._-]/g, '_')
    : 'paintsuite-document.pdf';
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save PDF',
    defaultPath: defaultName,
    filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) {
    return { ok: false, canceled: true };
  }

  const isReceipt = options.format === 'RECEIPT';
  const pdfData = await mainWindow.webContents.printToPDF({
    printBackground: true,
    pageSize: isReceipt ? { width: 3.15, height: 11 } : 'A4',
    margins: isReceipt
      ? { top: 0.15, bottom: 0.15, left: 0.15, right: 0.15 }
      : { top: 0.45, bottom: 0.45, left: 0.45, right: 0.45 },
  });
  fs.writeFileSync(result.filePath, pdfData);
  return { ok: true, filePath: result.filePath };
});

app.whenReady().then(async () => {
  try {
    await startBackend();
    createWindow();
  } catch (err) {
    dialog.showErrorBox(
      'PaintSuite Startup Error',
      err instanceof Error ? err.message : 'Unable to start local database service.'
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
  stopBackend();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  stopBackend();
});
