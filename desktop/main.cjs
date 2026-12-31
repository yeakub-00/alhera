const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let serverHandle = null;
let isManualUpdateCheck = false;
let updaterInitialized = false;
let ipcRegistered = false;
let updateCheckInterval = null;
let updaterState = { status: 'idle', version: null, percent: 0, error: null };

function broadcastUpdaterState(nextPatch) {
  updaterState = { ...updaterState, ...nextPatch };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('mfm-updater:state', updaterState);
  }
}

function registerUpdaterIpc() {
  if (ipcRegistered) return;
  ipcRegistered = true;

  ipcMain.handle('mfm-updater:get-state', () => updaterState);
  ipcMain.handle('mfm-updater:check', () => {
    triggerUpdateCheck(true);
    return updaterState;
  });
  ipcMain.handle('mfm-updater:download-and-install', async () => {
    if (!app.isPackaged) return updaterState;
    broadcastUpdaterState({ status: 'downloading', percent: 0, error: null });
    try {
      await autoUpdater.downloadUpdate();
    } catch (err) {
      broadcastUpdaterState({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return updaterState;
  });
  ipcMain.handle('mfm-updater:dismiss', () => {
    if (updaterState.status === 'available' || updaterState.status === 'error') {
      broadcastUpdaterState({ status: 'idle', error: null });
    }
    return updaterState;
  });
}

function getConfigPath() {
  return path.join(app.getPath('userData'), 'desktop-config.json');
}

function getDefaultDataDir() {
  // Store directly under the user home directory (e.g. C:\Users\<Name>\MadrasaData)
  // to avoid OneDrive Documents syncing conflicts & Windows Controlled Folder Access errors.
  return path.join(app.getPath('home'), 'MadrasaData');
}

function loadDesktopConfig() {
  const cfgPath = getConfigPath();
  const defaultDir = getDefaultDataDir();
  try {
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      let dataDir =
        typeof parsed.dataDir === 'string' && parsed.dataDir.trim() ? parsed.dataDir : defaultDir;
      // Auto-move away from OneDrive\Documents\MadrasaData if previously saved by an older build
      if (dataDir.toLowerCase().includes('\\onedrive\\documents\\madrasadata')) {
        dataDir = defaultDir;
      }
      return {
        dataDir,
        deviceCode: typeof parsed.deviceCode === 'string' && parsed.deviceCode.trim() ? parsed.deviceCode : 'LP',
        sessionSecret:
          typeof parsed.sessionSecret === 'string' && parsed.sessionSecret.length >= 32
            ? parsed.sessionSecret
            : crypto.randomBytes(32).toString('hex'),
      };
    }
  } catch {
    // Recreate clean defaults below
  }
  const fresh = {
    dataDir: defaultDir,
    deviceCode: 'LP',
    sessionSecret: crypto.randomBytes(32).toString('hex'),
  };
  saveDesktopConfig(fresh);
  return fresh;
}

function saveDesktopConfig(cfg) {
  const cfgPath = getConfigPath();
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8');
}

async function startEmbeddedServer(cfg) {
  fs.mkdirSync(cfg.dataDir, { recursive: true });

  // Strict offline Syncthing folder mode — never touch Supabase or Firebase cloud
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.VERCEL;

  process.env.NODE_ENV = 'production';
  process.env.MFM_NO_AUTOSTART = '1';
  process.env.SYNC_DATA_DIR = cfg.dataDir;
  process.env.SYNC_DEVICE_CODE = cfg.deviceCode;
  process.env.SYNC_BIND_HOST = '127.0.0.1';
  process.env.SESSION_SECRET = cfg.sessionSecret;

  const appRoot = app.getAppPath();
  const serverEntry = path.join(appRoot, 'dist-server', 'server.mjs');
  const distDir = path.join(appRoot, 'dist');

  const mod = await import(pathToFileURL(serverEntry).href);
  serverHandle = await mod.startServer({
    port: 0,
    host: '127.0.0.1',
    distDir,
  });
  return `http://127.0.0.1:${serverHandle.port}`;
}

function setupAutoUpdater() {
  if (updaterInitialized) return;
  updaterInitialized = true;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = console;

  autoUpdater.on('update-available', (info) => {
    isManualUpdateCheck = false;
    broadcastUpdaterState({
      status: 'available',
      version: info.version || null,
      percent: 0,
      error: null,
    });
  });

  autoUpdater.on('update-not-available', () => {
    broadcastUpdaterState({ status: 'idle', percent: 0, error: null });
    if (isManualUpdateCheck && mainWindow) {
      isManualUpdateCheck = false;
      void dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'আপডেট নেই',
        message: `আপনি সর্বশেষ ভার্সনেই আছেন (v${app.getVersion()})।`,
      });
    }
  });

  autoUpdater.on('download-progress', (progress) => {
    const pct = Math.max(0, Math.min(100, Math.round(progress.percent || 0)));
    broadcastUpdaterState({ status: 'downloading', percent: pct, error: null });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setTitle(`মাদ্রাসা ফি ম্যানেজার — আপডেট ডাউনলোড হচ্ছে (${pct}%)`);
    }
  });

  autoUpdater.on('update-downloaded', (info) => {
    broadcastUpdaterState({
      status: 'installing',
      version: info.version || updaterState.version,
      percent: 100,
      error: null,
    });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setTitle('মাদ্রাসা ফি ম্যানেজার — আপডেট ইনস্টল হচ্ছে...');
    }
    // True one-click silent install & auto-relaunch (NO Next > Next > wizard!)
    setTimeout(() => {
      autoUpdater.quitAndInstall(true, true);
    }, 900);
  });

  autoUpdater.on('error', (err) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setTitle('মাদ্রাসা ফি ম্যানেজার (অফলাইন ডেস্কটপ)');
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    const is404OrPrivate = rawMsg.includes('404') || rawMsg.includes('authentication token');
    if (updaterState.status === 'downloading') {
      broadcastUpdaterState({
        status: 'error',
        error: 'ডাউনলোড ব্যর্থ হয়েছে। ইন্টারনেট সংযোগ যাচাই করে আবার চেষ্টা করুন।',
      });
    }
    if (isManualUpdateCheck && mainWindow) {
      isManualUpdateCheck = false;
      void dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'আপডেট চেক',
        message: is404OrPrivate
          ? `বর্তমানে সর্বশেষ ভার্সনেই আছেন (v${app.getVersion()})।`
          : 'ইন্টারনেট সংযোগ না থাকায় আপডেট চেক করা যায়নি।',
        detail: is404OrPrivate
          ? 'GitHub-এ এখনো নতুন কোনো Release আপলোড করা হয়নি। নতুন Release আপলোড হলেই অ্যাপটি অটোমেটিক আপডেট দেখাবে।'
          : 'ইন্টারনেট চালু হলে পরে আবার চেষ্টা করুন।',
      });
    }
  });

  // Automatically check every 30 minutes while the app stays open
  if (updateCheckInterval) clearInterval(updateCheckInterval);
  updateCheckInterval = setInterval(() => triggerUpdateCheck(false), 30 * 60 * 1000);
}

function triggerUpdateCheck(manual) {
  if (!app.isPackaged) {
    if (manual && mainWindow) {
      void dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'ডেভেলপমেন্ট মোড',
        message: 'ইনস্টল করা ভার্সনেই Auto-Update সক্রিয় হয়।',
      });
    }
    return;
  }
  isManualUpdateCheck = manual;
  void autoUpdater.checkForUpdates().catch(() => {
    // Error handler above handles manual feedback and stays silent offline
  });
}

function buildMenu(cfg) {
  const template = [
    {
      label: 'ফাইল',
      submenu: [
        {
          label: 'MadrasaData ফোল্ডার খুলুন',
          click: () => {
            fs.mkdirSync(cfg.dataDir, { recursive: true });
            void shell.openPath(cfg.dataDir);
          },
        },
        {
          label: 'ডাটা ফোল্ডার পরিবর্তন করুন...',
          click: async () => {
            const result = await dialog.showOpenDialog(mainWindow, {
              title: 'Syncthing সিঙ্ক ফোল্ডার (MadrasaData) নির্বাচন করুন',
              defaultPath: cfg.dataDir,
              properties: ['openDirectory', 'createDirectory'],
            });
            if (!result.canceled && result.filePaths[0]) {
              cfg.dataDir = result.filePaths[0];
              saveDesktopConfig(cfg);
              dialog.showMessageBox(mainWindow, {
                type: 'info',
                title: 'ফোল্ডার আপডেট হয়েছে',
                message: `নতুন ডাটা ফোল্ডার সেভ হয়েছে:\n${cfg.dataDir}\n\nপরিবর্তন কার্যকর করতে অ্যাপটি পুনরায় চালু করুন।`,
              });
              app.relaunch();
              app.exit(0);
            }
          },
        },
        { type: 'separator' },
        {
          label: 'বন্ধ করুন',
          role: 'quit',
        },
      ],
    },
    {
      label: 'সিঙ্ক',
      submenu: [
        {
          label: 'পেজ রিলোড করুন',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            if (mainWindow) mainWindow.reload();
          },
        },
        {
          label: 'Syncthing সেটআপ গাইড',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Syncthing পেয়ারিং গাইড',
              message:
                '১. আপনার ল্যাপটপ ও মোবাইলে Syncthing ইনস্টল করুন।\n' +
                `২. ল্যাপটপে এই ফোল্ডারটি Add Folder করুন:\n   ${cfg.dataDir}\n` +
                '৩. মোবাইলের Syncthing থেকে QR কোড স্ক্যান করে ল্যাপটপ পেয়ার করুন।\n' +
                '৪. মোবাইলে Documents/MadrasaData ফোল্ডারে সিঙ্ক চালু করুন।\n' +
                '৫. ব্যস! নেট থাকলে সাভার ↔ কুড়িল অটো-সিঙ্ক হবে।',
            });
          },
        },
      ],
    },
    {
      label: 'আপডেট',
      submenu: [
        {
          label: 'এখনই আপডেট চেক করুন',
          click: () => {
            triggerUpdateCheck(true);
          },
        },
        { type: 'separator' },
        {
          label: `বর্তমান ভার্সন: v${app.getVersion()}`,
          enabled: false,
        },
      ],
    },
    {
      label: 'ভিউ',
      submenu: [
        { label: 'বড় করুন', role: 'zoomIn' },
        { label: 'ছোট করুন', role: 'zoomOut' },
        { label: 'স্বাভাবিক সাইজ', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'ফুলস্ক্রিন', role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  const cfg = loadDesktopConfig();
  saveDesktopConfig(cfg);
  buildMenu(cfg);

  const serverUrl = await startEmbeddedServer(cfg);
  const iconPath = path.join(app.getAppPath(), 'dist', 'assets', 'al-hera-logo.png');
  const preloadPath = path.join(app.getAppPath(), 'dist-server', 'preload.cjs');

  registerUpdaterIpc();

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'মাদ্রাসা ফি ম্যানেজার (অফলাইন ডেস্কটপ)',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#F6F7F6',
    webPreferences: {
      preload: fs.existsSync(preloadPath) ? preloadPath : undefined,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  // Open external links (e.g. WhatsApp) in the system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1:')) {
      return { action: 'allow' };
    }
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  await mainWindow.loadURL(serverUrl);

  setupAutoUpdater();
  setTimeout(() => triggerUpdateCheck(false), 5000);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  void createWindow().catch((err) => {
    dialog.showErrorBox(
      'মাদ্রাসা ফি ম্যানেজার চালু হয়নি',
      err instanceof Error ? err.message : String(err)
    );
    app.quit();
  });
});

app.on('window-all-closed', async () => {
  if (serverHandle && typeof serverHandle.close === 'function') {
    await serverHandle.close().catch(() => {});
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
