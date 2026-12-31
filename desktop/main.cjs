const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let serverHandle = null;
let isManualUpdateCheck = false;
let updaterInitialized = false;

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
    const manual = isManualUpdateCheck;
    isManualUpdateCheck = false;
    if (!mainWindow) return;
    void dialog
      .showMessageBox(mainWindow, {
        type: 'info',
        title: 'নতুন আপডেট এসেছে!',
        message: `মাদ্রাসা ফি ম্যানেজারের নতুন ভার্সন (${info.version}) পাওয়া গেছে।`,
        detail:
          'আপনি কি এখনই আপডেটটি ডাউনলোড করতে চান? আপনার সব ডেটা (MadrasaData) সম্পূর্ণ অক্ষত থাকবে।',
        buttons: ['এখনই ডাউনলোড করুন', 'পরে করব'],
        defaultId: 0,
        cancelId: 1,
      })
      .then((res) => {
        if (res.response === 0) {
          void autoUpdater.downloadUpdate().catch((err) => {
            if (manual && mainWindow) {
              dialog.showErrorBox('ডাউনলোড ব্যর্থ', err instanceof Error ? err.message : String(err));
            }
          });
        }
      });
  });

  autoUpdater.on('update-not-available', () => {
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
    if (!mainWindow) return;
    const pct = Math.round(progress.percent || 0);
    mainWindow.setTitle(`মাদ্রাসা ফি ম্যানেজার — আপডেট ডাউনলোড হচ্ছে (${pct}%)`);
  });

  autoUpdater.on('update-downloaded', (info) => {
    if (!mainWindow) return;
    mainWindow.setTitle('মাদ্রাসা ফি ম্যানেজার (অফলাইন ডেস্কটপ)');
    void dialog
      .showMessageBox(mainWindow, {
        type: 'info',
        title: 'আপডেট প্রস্তুত',
        message: `নতুন ভার্সন (${info.version}) ডাউনলোড সম্পন্ন হয়েছে!`,
        detail: 'অ্যাপটি বন্ধ করে এখনই নতুন ভার্সন ইনস্টল ও চালু করবেন?',
        buttons: ['এখনই ইনস্টল ও রিস্টার্ট করুন', 'পরে'],
        defaultId: 0,
        cancelId: 1,
      })
      .then((res) => {
        if (res.response === 0) {
          autoUpdater.quitAndInstall(false, true);
        }
      });
  });

  autoUpdater.on('error', (err) => {
    if (mainWindow) {
      mainWindow.setTitle('মাদ্রাসা ফি ম্যানেজার (অফলাইন ডেস্কটপ)');
    }
    if (isManualUpdateCheck && mainWindow) {
      isManualUpdateCheck = false;
      const rawMsg = err instanceof Error ? err.message : String(err);
      const is404OrPrivate = rawMsg.includes('404') || rawMsg.includes('authentication token');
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

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'মাদ্রাসা ফি ম্যানেজার (অফলাইন ডেস্কটপ)',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#F6F7F6',
    webPreferences: {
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
