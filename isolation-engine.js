const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const DEFAULT_BASE_DIR = 'C:\\AppSpaces';
const FAKE_SSH_CONNECTION = '127.0.0.1 1234 127.0.0.1 22';

// Variables that belong to the program that started Dup Space. If they leak into
// a space, Electron apps can start as plain Node or attach to the wrong editor.
const PARENT_ONLY_ENV = /^(ELECTRON_RUN_AS_NODE|ELECTRON_NO_ATTACH_CONSOLE|ELECTRON_NO_ASAR|CHROME_CRASHPAD_PIPE_NAME|VSCODE_.*)$/i;

// ---------------------------------------------------------------------------
// Names and folders
// ---------------------------------------------------------------------------

/**
 * Make a string safe to use in a Windows file or folder name.
 */
function sanitizeName(str, fallback = 'Untitled') {
  if (!str) return fallback;
  const cleaned = String(str)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  // Array.from keeps emoji whole, and Windows drops trailing dots by itself.
  return Array.from(cleaned).slice(0, 64).join('').replace(/\.+$/, '') || fallback;
}

/**
 * Folder name for an app and space, e.g. Chrome_Work
 */
function getProfileFolderName(appName, spaceName) {
  return `${sanitizeName(appName)}_${sanitizeName(spaceName)}`;
}

function getProfileRoot(baseDir, appName, spaceName) {
  const resolvedBase = baseDir ? path.resolve(baseDir) : DEFAULT_BASE_DIR;
  return path.join(resolvedBase, getProfileFolderName(appName, spaceName));
}

function folderKey(folder) {
  return path.resolve(folder).toLowerCase();
}

/**
 * True if something is there that Dup Space didn't make. A space inside it would make
 * the folder look like Dup Space's own, and deleting the space would delete everything.
 */
function isForeignFolder(folder) {
  try {
    return fs.readdirSync(folder).length > 0 && !isProfileFolder(folder);
  } catch {
    // Something unreadable, such as a file with that name. A drive that isn't ready has nothing there.
    return fs.existsSync(folder);
  }
}

/**
 * Like getProfileRoot, but never returns a folder that another space or the user already uses.
 * "Work 1" and "Work_1" both clean up to the same name and would share their logins.
 */
function getUniqueProfileRoot(baseDir, appName, spaceName, spaces = []) {
  const used = new Set(spaces.filter(s => s.profileRoot).map(s => folderKey(s.profileRoot)));
  const root = getProfileRoot(baseDir, appName, spaceName);
  let candidate = root;
  for (let n = 2; used.has(folderKey(candidate)) || isForeignFolder(candidate); n++) {
    candidate = `${root}_${n}`;
  }
  return candidate;
}

function ensureProfileDirectories(profileRoot) {
  const dirs = [
    profileRoot,
    path.join(profileRoot, 'AppData', 'Roaming'),
    path.join(profileRoot, 'AppData', 'Local'),
    path.join(profileRoot, 'AppData', 'Local', 'Temp'),
    path.join(profileRoot, 'Data'),
    path.join(profileRoot, 'Exts')
  ];
  for (const dir of dirs) fs.mkdirSync(dir, { recursive: true });
  return dirs;
}

/**
 * Throws if a folder can't be created or written to.
 */
function assertWritableFolder(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.rmdirSync(fs.mkdtempSync(path.join(dir, '.dupspace-')));
  } catch (err) {
    throw new Error(`Dup Space can't write to "${dir}". Choose a different folder.`);
  }
}

/**
 * True only for folders that Dup Space made. Checked before anything is deleted.
 */
function isProfileFolder(folder) {
  return ['launch.bat', 'AppData', 'Data', 'Exts'].every(name => fs.existsSync(path.join(folder, name)));
}

/**
 * Permanently delete a space's folder. The rename comes first because Windows refuses it
 * while any file inside is open, so a running app never loses only half of its data.
 */
async function deleteProfileFolder(profileRoot, otherSpaces = []) {
  if (!fs.existsSync(profileRoot)) {
    const drive = path.parse(profileRoot).root;
    if (fs.existsSync(drive)) return { removed: false };
    throw new Error(`The drive ${drive} isn't connected, so its data can't be deleted. Connect it, or keep the data.`);
  }

  if (!isProfileFolder(profileRoot)) {
    throw new Error(`"${profileRoot}" doesn't look like a Dup Space folder, so it was left alone.`);
  }
  const target = folderKey(profileRoot);
  const overlaps = otherSpaces.some(s => {
    if (!s.profileRoot) return false;
    const other = folderKey(s.profileRoot);
    return other === target || other.startsWith(target + path.sep);
  });
  if (overlaps) {
    throw new Error('Another space keeps its data in this folder, so it was left alone.');
  }

  const trash = `${path.resolve(profileRoot)}.deleting-${Date.now()}`;
  try {
    fs.renameSync(profileRoot, trash);
  } catch (err) {
    throw new Error('This space is still in use. Close its app and any open files, then try again.');
  }
  try {
    await fs.promises.rm(trash, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    return { removed: true };
  } catch (err) {
    return { removed: false, leftover: trash };
  }
}

// ---------------------------------------------------------------------------
// Finding and classifying apps
// ---------------------------------------------------------------------------

// Editors built on VS Code. Only these understand --extensions-dir. JetBrains, Visual Studio
// and Sublime Text would treat the flags as files to open, so they use standard mode.
const IDE_NAMES = ['antigravity', 'cursor', 'code', 'vscodium', 'vscode', 'windsurf', 'trae', 'kiro', 'positron'];
const IDE_FOLDERS = ['vs code', 'vscode', 'cursor', 'antigravity', 'windsurf'];
const FIREFOX_NAMES = ['firefox', 'waterfox', 'librewolf', 'floorp', 'zen'];
const BROWSER_NAMES = [
  'chrome', 'chromium', 'discord', 'slack', 'brave', 'msedge', 'edge', 'opera', 'vivaldi',
  'teams', 'spotify', 'signal', 'whatsapp', 'notion', 'obsidian', 'electron'
];
const BROWSER_FOLDERS = ['chrome', 'discord', 'slack', 'brave'];

function matchesName(name, keyword, minPartialLength) {
  return (
    name === keyword ||
    [' ', '_', '-'].some(sep => name.startsWith(keyword + sep)) ||
    (keyword.length >= minPartialLength && name.includes(keyword))
  );
}

/**
 * Pick the isolation mode from the exe's name and folder.
 * Returns 'ide' | 'browser' | 'firefox' | 'standard'
 */
function detectAppMode(exePath) {
  if (!exePath) return 'standard';
  const parsed = path.parse(exePath);
  const name = parsed.name.toLowerCase();
  const parent = path.basename(parsed.dir).toLowerCase();

  if (IDE_NAMES.some(kw => matchesName(name, kw, 6))) return 'ide';
  if (IDE_FOLDERS.some(kw => parent.includes(kw))) return 'ide';
  if (FIREFOX_NAMES.some(kw => matchesName(name, kw, 7))) return 'firefox';
  if (BROWSER_NAMES.some(kw => matchesName(name, kw, 5))) return 'browser';
  if (BROWSER_FOLDERS.some(kw => parent.includes(kw)) || parent === 'msedge' || parent === 'edge') return 'browser';
  return 'standard';
}

function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

/**
 * Discord, Slack and similar apps install every update into a new app-1.2.3 folder.
 * Returns the exe inside the newest one, or null.
 */
function findNewestVersionedExe(installDir, exeName) {
  let entries;
  try {
    entries = fs.readdirSync(installDir, { withFileTypes: true });
  } catch (err) {
    return null;
  }
  const versions = entries
    .filter(e => e.isDirectory() && /^app-\d+(\.\d+)*$/i.test(e.name))
    .map(e => e.name)
    .sort((a, b) => compareVersions(b.slice(4), a.slice(4)));
  for (const version of versions) {
    const candidate = path.join(installDir, version, exeName);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Where a saved exe is now, following app updates. Returns null if the app is gone.
 */
function locateExecutable(exePath) {
  if (!exePath) return null;
  const dir = path.dirname(exePath);
  if (/^app-\d/i.test(path.basename(dir))) {
    const newest = findNewestVersionedExe(path.dirname(dir), path.basename(exePath));
    if (newest) return newest;
  }
  return fs.existsSync(exePath) ? exePath : null;
}

// ---------------------------------------------------------------------------
// Arguments and environment
// ---------------------------------------------------------------------------

/**
 * Split an argument string the way a shell would, removing the quotes.
 * A quote with no partner is kept as a normal character, e.g. --title=It's
 */
function parseArgsString(str) {
  if (typeof str !== 'string') return [];
  const args = [];
  let current = '';
  let started = false;
  let quote = null;

  for (let i = 0; i < str.length; i++) {
    const char = str[i];
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }
    const canOpen = char === '"' || (char === "'" && (current === '' || current.endsWith('=')));
    if (canOpen && str.indexOf(char, i + 1) !== -1) {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (current || started) args.push(current);
      current = '';
      started = false;
    } else {
      current += char;
    }
  }
  if (current || started) args.push(current);
  return args;
}

function getModeArgs(appMode, dataDir, extsDir) {
  switch (appMode) {
    case 'ide':
      return ['--new-window', '--user-data-dir', dataDir, '--extensions-dir', extsDir];
    case 'browser':
      return [`--user-data-dir=${dataDir}`];
    case 'firefox':
      return ['-no-remote', '-profile', dataDir];
    default:
      return [];
  }
}

function getLaunchArgs(appMode, profileRoot, customArgsStr = '') {
  return [
    ...getModeArgs(appMode, path.join(profileRoot, 'Data'), path.join(profileRoot, 'Exts')),
    ...parseArgsString(customArgsStr)
  ];
}

/**
 * The profile folder split into the two parts Windows expects: HOMEDRIVE + HOMEPATH.
 */
function getHomeParts(profileRoot) {
  const homeDrive = path.parse(profileRoot).root.replace(/[\\/]$/, '') || 'C:';
  return { homeDrive, homePath: profileRoot.slice(homeDrive.length) || '\\' };
}

/**
 * Environment for a space: a copy of the current one with every user folder moved into the profile.
 */
function getEnvironmentVariables(profileRoot) {
  const { homeDrive, homePath } = getHomeParts(profileRoot);
  const local = path.join(profileRoot, 'AppData', 'Local');
  const overrides = {
    USERPROFILE: profileRoot,
    HOME: profileRoot, // Git and other tools from Unix look here first
    HOMEDRIVE: homeDrive,
    HOMEPATH: homePath,
    APPDATA: path.join(profileRoot, 'AppData', 'Roaming'),
    LOCALAPPDATA: local,
    TEMP: path.join(local, 'Temp'),
    TMP: path.join(local, 'Temp'),
    SSH_CONNECTION: FAKE_SSH_CONNECTION
  };

  // Windows variable names ignore case, but a plain object doesn't.
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key.toUpperCase() in overrides || PARENT_ONLY_ENV.test(key)) continue;
    env[key] = value;
  }
  return Object.assign(env, overrides);
}

// ---------------------------------------------------------------------------
// Launch script (.bat)
// ---------------------------------------------------------------------------

function escapeBatPercent(str) {
  return String(str).replace(/%/g, '%%');
}

/**
 * Quote one argument so cmd.exe passes it to the program unchanged.
 */
function quoteArgForBat(arg) {
  if (/^[\w\-./\\:=@+]+$/.test(arg)) return arg;

  const quoted = `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
  if (!arg.includes('"')) return escapeBatPercent(quoted);

  // With quotes inside the value cmd.exe loses track of what is quoted, so escape every special character.
  return quoted.replace(/[()!^"<>&|]/g, '^$&').replace(/%/g, '%%');
}

function formatArgsForBat(args) {
  return args.map(quoteArgForBat).join(' ');
}

/**
 * The lines that go to the app's folder. Apps that install every update into a new
 * app-1.2.3 folder also remove the old one, so the script then looks for the newest.
 */
function getBatFolderLines(exePath) {
  const dir = path.dirname(exePath);
  const version = path.basename(dir);
  if (!/^app-\d/i.test(version)) return [`cd /d "${escapeBatPercent(dir)}"`];
  const exe = escapeBatPercent(path.basename(exePath));
  return [
    `cd /d "${escapeBatPercent(path.dirname(dir))}"`,
    `set "APP_VERSION=${escapeBatPercent(version)}"`,
    `if not exist "%APP_VERSION%\\${exe}" for /f "delims=" %%v in ('dir /b /ad /tc /od app-*') do if exist "%%v\\${exe}" set "APP_VERSION=%%v"`,
    'cd /d "%APP_VERSION%"'
  ];
}

function generateBatContent(space, profileRoot) {
  const { homeDrive, homePath } = getHomeParts(profileRoot);
  const modeArgs = {
    ide: '--new-window --user-data-dir "%PROFILE_ROOT%\\Data" --extensions-dir "%PROFILE_ROOT%\\Exts"',
    browser: '--user-data-dir="%PROFILE_ROOT%\\Data"',
    firefox: '-no-remote -profile "%PROFILE_ROOT%\\Data"'
  };
  const folderLines = getBatFolderLines(space.exePath);
  const startCmd = [
    'start ""',
    folderLines.length > 1 ? `"%CD%\\${escapeBatPercent(path.basename(space.exePath))}"` : `"${escapeBatPercent(space.exePath)}"`,
    modeArgs[space.appMode],
    formatArgsForBat(parseArgsString(space.customArgs))
  ].filter(Boolean).join(' ');

  const title = `${space.appName} [${space.name}]`.replace(/[\r\n]+/g, ' ');
  const lines = [
    `rem Dup Space launcher: ${escapeBatPercent(title)}`,
    `set "PROFILE_ROOT=${escapeBatPercent(profileRoot)}"`,
    ...['AppData\\Roaming', 'AppData\\Local', 'AppData\\Local\\Temp', 'Data', 'Exts'].map(
      dir => `if not exist "%PROFILE_ROOT%\\${dir}" mkdir "%PROFILE_ROOT%\\${dir}"`
    ),
    '',
    'set "USERPROFILE=%PROFILE_ROOT%"',
    'set "HOME=%PROFILE_ROOT%"',
    `set "HOMEDRIVE=${escapeBatPercent(homeDrive)}"`,
    `set "HOMEPATH=${escapeBatPercent(homePath)}"`,
    'set "APPDATA=%PROFILE_ROOT%\\AppData\\Roaming"',
    'set "LOCALAPPDATA=%PROFILE_ROOT%\\AppData\\Local"',
    'set "TEMP=%PROFILE_ROOT%\\AppData\\Local\\Temp"',
    'set "TMP=%PROFILE_ROOT%\\AppData\\Local\\Temp"',
    `set "SSH_CONNECTION=${FAKE_SSH_CONNECTION}"`,
    'set "ELECTRON_RUN_AS_NODE="',
    '',
    ...folderLines,
    startCmd,
    'exit /b 0'
  ];

  // cmd.exe reads .bat files in the old system code page unless told they are UTF-8.
  const needsUtf8 = /[^\x00-\x7f]/.test(lines.join('\n'));
  return ['@echo off', 'setlocal DisableDelayedExpansion', ...(needsUtf8 ? ['chcp 65001 >nul'] : []), ...lines].join('\r\n');
}

/**
 * Write launch.bat into the profile folder, so the space also works without Dup Space.
 */
function writeLaunchScript(space, profileRoot) {
  ensureProfileDirectories(profileRoot);
  const batPath = path.join(profileRoot, 'launch.bat');
  fs.writeFileSync(batPath, generateBatContent(space, profileRoot), 'utf8');
  return batPath;
}

// ---------------------------------------------------------------------------
// Launching
// ---------------------------------------------------------------------------

function describeLaunchError(err, exePath) {
  switch (err.code) {
    case 'EACCES':
    case 'EPERM':
      return new Error('Windows blocked this app. It may need administrator rights, which a separate space can\'t give it.');
    case 'ENOENT':
      return new Error(`App not found: ${exePath}`);
    case 'UNKNOWN':
      return new Error('This file isn\'t a program that Windows can run.');
    default:
      return new Error(`${path.basename(exePath)} didn't start (${err.code || err.message}).`);
  }
}

/**
 * Start the app inside its space. Resolves once Windows has really started the process.
 */
function launchSpace(space, profileRoot) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(space.exePath)) {
      reject(new Error(`App not found: ${space.exePath}`));
      return;
    }
    writeLaunchScript(space, profileRoot);
    const args = getLaunchArgs(space.appMode, profileRoot, space.customArgs);

    let child;
    try {
      child = spawn(space.exePath, args, {
        detached: true,
        stdio: 'ignore',
        cwd: path.dirname(space.exePath),
        env: getEnvironmentVariables(profileRoot)
      });
    } catch (err) {
      reject(describeLaunchError(err, space.exePath));
      return;
    }
    child.once('error', err => reject(describeLaunchError(err, space.exePath)));
    child.once('spawn', () => {
      child.unref();
      resolve({ pid: child.pid, profileRoot, args });
    });
  });
}

// ---------------------------------------------------------------------------
// Saved spaces and settings
// ---------------------------------------------------------------------------

function readStoreFile(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  // Dup Space always writes the list, even an empty one. Without it the file is damaged.
  if (!Array.isArray(data.spaces)) throw new Error('The list of spaces is missing.');
  const settings = data.settings || {};
  return {
    spaces: data.spaces,
    settings: { ...settings, baseDir: settings.baseDir || DEFAULT_BASE_DIR }
  };
}

/**
 * Load the saved spaces. A damaged file is kept next to the original and the last good
 * backup is used instead, so the next save can't replace the list with an empty one.
 */
function loadStore(storePath) {
  if (fs.existsSync(storePath)) {
    try {
      return readStoreFile(storePath);
    } catch (err) {
      fs.copyFileSync(storePath, `${storePath}.damaged-${Date.now()}`);
    }
  }
  try {
    return { ...readStoreFile(`${storePath}.bak`), recovered: true };
  } catch (err) {
    return { spaces: [], settings: { baseDir: DEFAULT_BASE_DIR } };
  }
}

/**
 * Save through a temporary file, so a crash or full disk can't leave half a file behind.
 */
function saveStore(storePath, data) {
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  const payload = {
    spaces: data.spaces || [],
    settings: { baseDir: DEFAULT_BASE_DIR, ...(data.settings || {}) },
    updatedAt: Date.now()
  };

  const tempPath = `${storePath}.tmp`;
  const fd = fs.openSync(tempPath, 'w');
  try {
    fs.writeSync(fd, JSON.stringify(payload, null, 2), null, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    readStoreFile(storePath);
    fs.copyFileSync(storePath, `${storePath}.bak`);
  } catch (err) {
    // Nothing usable to back up yet.
  }
  fs.renameSync(tempPath, storePath);
  return payload;
}

module.exports = {
  DEFAULT_BASE_DIR,
  sanitizeName,
  getProfileFolderName,
  getProfileRoot,
  getUniqueProfileRoot,
  ensureProfileDirectories,
  assertWritableFolder,
  isProfileFolder,
  deleteProfileFolder,
  detectAppMode,
  findNewestVersionedExe,
  locateExecutable,
  parseArgsString,
  getLaunchArgs,
  formatArgsForBat,
  getEnvironmentVariables,
  generateBatContent,
  writeLaunchScript,
  launchSpace,
  loadStore,
  saveStore
};
