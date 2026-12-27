const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execSync } = require('child_process');

const DEFAULT_BASE_DIR = 'C:\\AppSpaces';

/**
 * Sanitize a string to be safe for Windows file and folder names.
 */
function sanitizeName(str, fallback = 'Untitled') {
  if (!str) return fallback;
  return str
    .replace(/[<>:"/\\|?*]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .substring(0, 64) || fallback;
}

/**
 * Returns the folder name for a given app and space name.
 * e.g. Chrome_Work
 */
function getProfileFolderName(appName, spaceName) {
  const cleanApp = sanitizeName(appName);
  const cleanSpace = sanitizeName(spaceName);
  return `${cleanApp}_${cleanSpace}`;
}

/**
 * Returns the full profile root path.
 */
function getProfileRoot(baseDir, appName, spaceName) {
  const resolvedBase = baseDir ? path.resolve(baseDir) : DEFAULT_BASE_DIR;
  const folderName = getProfileFolderName(appName, spaceName);
  return path.join(resolvedBase, folderName);
}

/**
 * Creates the required isolation directory structure.
 */
function ensureProfileDirectories(profileRoot) {
  const dirs = [
    profileRoot,
    path.join(profileRoot, 'AppData', 'Roaming'),
    path.join(profileRoot, 'AppData', 'Local'),
    path.join(profileRoot, 'AppData', 'Local', 'Temp'),
    path.join(profileRoot, 'Data'),
    path.join(profileRoot, 'Exts')
  ];

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  return dirs;
}

/**
 * Detect application mode based on executable path / file name.
 * Returns: 'ide' | 'browser' | 'standard'
 */
function detectAppMode(exePath) {
  if (!exePath) return 'standard';
  const parsed = path.parse(exePath);
  const name = parsed.name.toLowerCase();
  const parentFolder = path.basename(parsed.dir).toLowerCase();

  const ideKeywords = [
    'antigravity',
    'cursor',
    'code',
    'vscodium',
    'vscode',
    'windsurf',
    'sublime',
    'sublime_text',
    'idea64',
    'idea',
    'pycharm64',
    'pycharm',
    'webstorm64',
    'webstorm',
    'clion64',
    'clion',
    'studio64',
    'devenv'
  ];

  for (const kw of ideKeywords) {
    if (
      name === kw ||
      name.startsWith(`${kw}_`) ||
      name.startsWith(`${kw}-`) ||
      name.endsWith(`_${kw}`) ||
      name.endsWith(`-${kw}`) ||
      (kw.length >= 6 && name.includes(kw))
    ) {
      return 'ide';
    }
  }

  if (
    parentFolder.includes('vs code') ||
    parentFolder.includes('vscode') ||
    parentFolder.includes('cursor') ||
    parentFolder.includes('antigravity') ||
    parentFolder.includes('windsurf')
  ) {
    return 'ide';
  }

  const browserKeywords = [
    'chrome',
    'chromium',
    'discord',
    'slack',
    'brave',
    'msedge',
    'edge',
    'opera',
    'vivaldi',
    'teams',
    'spotify',
    'telegram',
    'signal',
    'whatsapp',
    'notion',
    'obsidian',
    'electron'
  ];

  for (const kw of browserKeywords) {
    if (
      name === kw ||
      name.startsWith(`${kw}_`) ||
      name.startsWith(`${kw}-`) ||
      (kw.length >= 5 && name.includes(kw))
    ) {
      return 'browser';
    }
  }

  if (
    parentFolder.includes('chrome') ||
    parentFolder.includes('discord') ||
    parentFolder.includes('slack') ||
    parentFolder.includes('brave') ||
    parentFolder === 'msedge' ||
    parentFolder === 'edge'
  ) {
    return 'browser';
  }

  return 'standard';
}

/**
 * Parse an argument string respecting double and single quotes.
 */
function parseArgsString(str) {
  if (!str || typeof str !== 'string' || !str.trim()) return [];
  const args = [];
  let current = '';
  let inDouble = false;
  let inSingle = false;

  for (let i = 0; i < str.length; i++) {
    const char = str[i];
    if (char === '"' && !inSingle) {
      inDouble = !inDouble;
      current += char;
    } else if (char === "'" && !inDouble) {
      inSingle = !inSingle;
      current += char;
    } else if (/\s/.test(char) && !inDouble && !inSingle) {
      if (current.length > 0) {
        args.push(cleanArgQuotes(current));
        current = '';
      }
    } else {
      current += char;
    }
  }

  if (current.length > 0) {
    args.push(cleanArgQuotes(current));
  }

  return args;
}

function cleanArgQuotes(arg) {
  if (!arg) return '';
  if ((arg.startsWith('"') && arg.endsWith('"')) || (arg.startsWith("'") && arg.endsWith("'"))) {
    return arg.slice(1, -1);
  }
  const eqIndex = arg.indexOf('=');
  if (eqIndex !== -1) {
    const key = arg.slice(0, eqIndex);
    const val = arg.slice(eqIndex + 1);
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      return `${key}=${val.slice(1, -1)}`;
    }
  }
  return arg;
}

/**
 * Generate launch arguments for child_process.spawn array format.
 */
function getLaunchArgs(appMode, profileRoot, customArgsStr = '') {
  const args = [];
  const mode = appMode || 'standard';

  if (mode === 'ide') {
    args.push(
      '--new-window',
      '--user-data-dir',
      path.join(profileRoot, 'Data'),
      '--extensions-dir',
      path.join(profileRoot, 'Exts')
    );
  } else if (mode === 'browser') {
    args.push(`--user-data-dir=${path.join(profileRoot, 'Data')}`);
  }

  if (customArgsStr && typeof customArgsStr === 'string' && customArgsStr.trim()) {
    const extra = parseArgsString(customArgsStr);
    args.push(...extra);
  }

  return args;
}

/**
 * Format arguments into a CLI command string suitable for .bat files.
 */
function formatArgsForBat(args) {
  return args
    .map(arg => {
      if (arg.includes(' ') || arg.includes('\t') || arg.includes('"')) {
        return `"${arg.replace(/"/g, '""')}"`;
      }
      return arg;
    })
    .join(' ');
}

/**
 * Generate the isolated environment variables dictionary.
 */
function getEnvironmentVariables(profileRoot, folderName) {
  const parsedRoot = path.parse(profileRoot);
  const homeDrive = parsedRoot.root.replace(/[\\\/]$/, '') || 'C:';

  const env = { ...process.env };
  env.USERPROFILE = profileRoot;
  env.HOMEPATH = `\\${folderName}`;
  env.HOMEDRIVE = homeDrive;
  env.APPDATA = path.join(profileRoot, 'AppData', 'Roaming');
  env.LOCALAPPDATA = path.join(profileRoot, 'AppData', 'Local');
  env.TEMP = path.join(profileRoot, 'AppData', 'Local', 'Temp');
  env.TMP = path.join(profileRoot, 'AppData', 'Local', 'Temp');
  env.SSH_CONNECTION = '127.0.0.1 1234 127.0.0.1 22';

  return env;
}

/**
 * Generate launch.bat file content.
 */
function generateBatContent(space, profileRoot, folderName) {
  const parsedRoot = path.parse(profileRoot);
  const homeDrive = parsedRoot.root.replace(/[\\\/]$/, '') || 'C:';
  const exeDir = path.dirname(space.exePath);

  let launchArgsStr = '';
  if (space.appMode === 'ide') {
    launchArgsStr = '--new-window --user-data-dir "%PROFILE_ROOT%\\Data" --extensions-dir "%PROFILE_ROOT%\\Exts"';
  } else if (space.appMode === 'browser') {
    launchArgsStr = '--user-data-dir="%PROFILE_ROOT%\\Data"';
  }

  if (space.customArgs && typeof space.customArgs === 'string' && space.customArgs.trim()) {
    const customParsed = parseArgsString(space.customArgs);
    const customBatStr = formatArgsForBat(customParsed);
    if (customBatStr) {
      launchArgsStr = launchArgsStr ? `${launchArgsStr} ${customBatStr}` : customBatStr;
    }
  }

  const startCmd = launchArgsStr
    ? `start "" "${space.exePath}" ${launchArgsStr}`
    : `start "" "${space.exePath}"`;

  return [
    '@echo off',
    'setlocal',
    `rem Spaces Multi-Account Profile Launcher: ${space.appName} [${space.name}]`,
    `set "PROFILE_ROOT=${profileRoot}"`,
    'if not exist "%PROFILE_ROOT%\\AppData\\Roaming" mkdir "%PROFILE_ROOT%\\AppData\\Roaming"',
    'if not exist "%PROFILE_ROOT%\\AppData\\Local" mkdir "%PROFILE_ROOT%\\AppData\\Local"',
    'if not exist "%PROFILE_ROOT%\\AppData\\Local\\Temp" mkdir "%PROFILE_ROOT%\\AppData\\Local\\Temp"',
    'if not exist "%PROFILE_ROOT%\\Data" mkdir "%PROFILE_ROOT%\\Data"',
    'if not exist "%PROFILE_ROOT%\\Exts" mkdir "%PROFILE_ROOT%\\Exts"',
    '',
    'set "USERPROFILE=%PROFILE_ROOT%"',
    `set "HOMEPATH=\\${folderName}"`,
    `set "HOMEDRIVE=${homeDrive}"`,
    'set "APPDATA=%PROFILE_ROOT%\\AppData\\Roaming"',
    'set "LOCALAPPDATA=%PROFILE_ROOT%\\AppData\\Local"',
    'set "TEMP=%PROFILE_ROOT%\\AppData\\Local\\Temp"',
    'set "TMP=%PROFILE_ROOT%\\AppData\\Local\\Temp"',
    'set "SSH_CONNECTION=127.0.0.1 1234 127.0.0.1 22"',
    '',
    `cd /d "${exeDir}"`,
    startCmd,
    'exit /b 0'
  ].join('\r\n');
}

/**
 * Generate launch_silent.vbs content.
 */
function generateSilentVbsContent(batPath) {
  const profileDir = path.dirname(batPath);
  return [
    'Set WshShell = CreateObject("WScript.Shell")',
    `WshShell.CurrentDirectory = "${profileDir.replace(/"/g, '""')}"`,
    `WshShell.Run chr(34) & "${batPath.replace(/"/g, '""')}" & chr(34), 0, False`,
    'Set WshShell = Nothing'
  ].join('\r\n');
}

/**
 * Create a Windows .lnk shortcut using WScript.Shell via temporary VBScript.
 */
function createWindowsShortcut({ shortcutPath, targetPath, args, iconPath, workingDir, description, windowStyle = 1 }) {
  const tempVbs = path.join(
    os.tmpdir(),
    `spaces_lnk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.vbs`
  );

  // In VBScript, strings are enclosed in double quotes. Double quotes inside are escaped by doubling ("").
  // Backslashes are NOT escape characters in VBScript!
  const cleanShortcut = shortcutPath.replace(/"/g, '""');
  const cleanTarget = targetPath.replace(/"/g, '""');
  const cleanArgs = args ? args.replace(/"/g, '""') : '';
  const cleanIcon = iconPath ? (iconPath + ',0').replace(/"/g, '""') : '';
  const cleanWorkDir = workingDir ? workingDir.replace(/"/g, '""') : '';
  const cleanDesc = description ? description.replace(/"/g, '""') : '';

  const vbsLines = [
    'Set ws = CreateObject("WScript.Shell")',
    `Set sc = ws.CreateShortcut("${cleanShortcut}")`,
    `sc.TargetPath = "${cleanTarget}"`,
    cleanArgs ? `sc.Arguments = "${cleanArgs}"` : '',
    cleanIcon ? `sc.IconLocation = "${cleanIcon}"` : '',
    cleanWorkDir ? `sc.WorkingDirectory = "${cleanWorkDir}"` : '',
    cleanDesc ? `sc.Description = "${cleanDesc}"` : '',
    `sc.WindowStyle = ${windowStyle}`,
    'sc.Save',
    'Set sc = Nothing',
    'Set ws = Nothing'
  ].filter(Boolean);

  fs.writeFileSync(tempVbs, vbsLines.join('\r\n'), 'utf8');
  try {
    execSync(`cscript.exe //NoLogo "${tempVbs}"`, { stdio: 'pipe' });
  } finally {
    try {
      if (fs.existsSync(tempVbs)) fs.unlinkSync(tempVbs);
    } catch (e) {}
  }
}

/**
 * Write launch.bat and launch_silent.vbs into the profile directory.
 */
function writeLaunchScripts(space, profileRoot) {
  ensureProfileDirectories(profileRoot);
  const folderName = path.basename(profileRoot);

  const batPath = path.join(profileRoot, 'launch.bat');
  const batContent = generateBatContent(space, profileRoot, folderName);
  fs.writeFileSync(batPath, batContent, 'utf8');

  const vbsPath = path.join(profileRoot, 'launch_silent.vbs');
  const vbsContent = generateSilentVbsContent(batPath);
  fs.writeFileSync(vbsPath, vbsContent, 'utf8');

  return { batPath, vbsPath };
}

/**
 * Launch an isolated Space process directly from Electron.
 */
function launchSpace(space, profileRoot) {
  if (!fs.existsSync(space.exePath)) {
    throw new Error(`Executable not found at path: ${space.exePath}`);
  }

  ensureProfileDirectories(profileRoot);
  const { batPath } = writeLaunchScripts(space, profileRoot);
  const folderName = path.basename(profileRoot);
  const customEnv = getEnvironmentVariables(profileRoot, folderName);
  const args = getLaunchArgs(space.appMode, profileRoot, space.customArgs);

  const child = spawn(space.exePath, args, {
    detached: true,
    stdio: 'ignore',
    cwd: path.dirname(space.exePath),
    env: customEnv
  });

  child.on('error', (err) => {
    console.error(`Failed to launch child process for space "${space.name}":`, err.message);
  });

  child.unref();

  return {
    pid: child.pid,
    profileRoot,
    batPath,
    args
  };
}

/**
 * Create a silent Desktop shortcut for a space.
 */
function createSpaceDesktopShortcut(space, profileRoot, desktopDir) {
  const targetDesktop = desktopDir || path.join(os.homedir(), 'Desktop');
  if (!fs.existsSync(targetDesktop)) {
    fs.mkdirSync(targetDesktop, { recursive: true });
  }

  const { vbsPath } = writeLaunchScripts(space, profileRoot);
  const safeAppName = sanitizeName(space.appName);
  const safeSpaceName = sanitizeName(space.name);
  const shortcutFilename = `${safeAppName} (${safeSpaceName}).lnk`;
  const shortcutPath = path.join(targetDesktop, shortcutFilename);

  // Silent shortcut: points to wscript.exe running launch_silent.vbs with window style 0
  const systemRoot = process.env.SystemRoot || 'C:\\Windows';
  const wscriptPath = path.join(systemRoot, 'System32', 'wscript.exe');

  createWindowsShortcut({
    shortcutPath,
    targetPath: fs.existsSync(wscriptPath) ? wscriptPath : 'wscript.exe',
    args: `"${vbsPath}"`,
    iconPath: space.exePath,
    workingDir: path.dirname(space.exePath),
    description: `Spaces Isolated Profile: ${space.appName} (${space.name})`,
    windowStyle: 1
  });

  return {
    shortcutPath,
    shortcutFilename
  };
}

/**
 * Create a desktop shortcut for the Spaces application itself.
 */
function createAppDesktopShortcut(appDir, desktopDir) {
  const targetDesktop = desktopDir || path.join(os.homedir(), 'Desktop');
  if (!fs.existsSync(targetDesktop)) {
    fs.mkdirSync(targetDesktop, { recursive: true });
  }

  const shortcutPath = path.join(targetDesktop, 'Spaces.lnk');
  const targetDir = path.resolve(appDir || __dirname);
  const iconPath = path.join(targetDir, 'assets', 'icon.ico');

  // We create a launch.bat and launch_silent.vbs inside appDir for Spaces
  const batPath = path.join(targetDir, 'launch_spaces.bat');
  const vbsPath = path.join(targetDir, 'launch_spaces_silent.vbs');

  const batContent = [
    '@echo off',
    'cd /d "%~dp0"',
    'if exist "%~dp0node_modules\\electron\\dist\\electron.exe" (',
    '    start "" "%~dp0node_modules\\electron\\dist\\electron.exe" .',
    ') else (',
    '    start "" npx electron .',
    ')',
    'exit /b 0'
  ].join('\r\n');
  fs.writeFileSync(batPath, batContent, 'utf8');

  const vbsContent = [
    'Set WshShell = CreateObject("WScript.Shell")',
    `WshShell.CurrentDirectory = "${targetDir.replace(/"/g, '""')}"`,
    `WshShell.Run chr(34) & "${batPath.replace(/"/g, '""')}" & chr(34), 0, False`,
    'Set WshShell = Nothing'
  ].join('\r\n');
  fs.writeFileSync(vbsPath, vbsContent, 'utf8');

  const systemRoot = process.env.SystemRoot || 'C:\\Windows';
  const wscriptPath = path.join(systemRoot, 'System32', 'wscript.exe');

  createWindowsShortcut({
    shortcutPath,
    targetPath: fs.existsSync(wscriptPath) ? wscriptPath : 'wscript.exe',
    args: `"${vbsPath}"`,
    iconPath: fs.existsSync(iconPath) ? iconPath : undefined,
    workingDir: targetDir,
    description: 'Spaces - Multi-Account App Isolator',
    windowStyle: 1
  });

  return { shortcutPath };
}

/**
 * Storage manager: loads spaces and settings from a JSON file.
 */
function loadStore(storePath) {
  try {
    if (fs.existsSync(storePath)) {
      const raw = fs.readFileSync(storePath, 'utf8');
      const data = JSON.parse(raw);
      return {
        spaces: Array.isArray(data.spaces) ? data.spaces : [],
        settings: {
          baseDir: data.settings?.baseDir || DEFAULT_BASE_DIR,
          ...(data.settings || {})
        }
      };
    }
  } catch (err) {
    console.error('Failed to read store, initializing default:', err);
  }

  return {
    spaces: [],
    settings: {
      baseDir: DEFAULT_BASE_DIR
    }
  };
}

/**
 * Storage manager: saves spaces and settings to a JSON file.
 */
function saveStore(storePath, data) {
  const dir = path.dirname(storePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const payload = {
    spaces: data.spaces || [],
    settings: {
      baseDir: DEFAULT_BASE_DIR,
      ...(data.settings || {})
    },
    updatedAt: Date.now()
  };
  fs.writeFileSync(storePath, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

module.exports = {
  DEFAULT_BASE_DIR,
  sanitizeName,
  getProfileFolderName,
  getProfileRoot,
  ensureProfileDirectories,
  detectAppMode,
  parseArgsString,
  getLaunchArgs,
  formatArgsForBat,
  getEnvironmentVariables,
  generateBatContent,
  generateSilentVbsContent,
  createWindowsShortcut,
  writeLaunchScripts,
  launchSpace,
  createSpaceDesktopShortcut,
  createAppDesktopShortcut,
  loadStore,
  saveStore
};
