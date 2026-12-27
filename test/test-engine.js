const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { execSync } = require('child_process');
const engine = require('../isolation-engine');

console.log('--- Starting Isolation Engine Tests ---');

// 1. Sanitize name test
console.log('Testing sanitizeName...');
assert.strictEqual(engine.sanitizeName('Google Chrome'), 'Google_Chrome');
assert.strictEqual(engine.sanitizeName('Work / Personal: 2?'), 'Work_Personal_2');
assert.strictEqual(engine.sanitizeName(''), 'Untitled');
assert.strictEqual(engine.sanitizeName('   '), 'Untitled');

// 2. Folder name & Profile root test
console.log('Testing folder name and profile root...');
assert.strictEqual(engine.getProfileFolderName('Google Chrome', 'Work'), 'Google_Chrome_Work');
const root1 = engine.getProfileRoot(null, 'Chrome', 'Personal');
assert.strictEqual(root1, path.join('C:\\AppSpaces', 'Chrome_Personal'));
const customBase = path.join(os.tmpdir(), 'CustomSpaces');
const root2 = engine.getProfileRoot(customBase, 'Discord', 'Account 2');
assert.strictEqual(root2, path.join(customBase, 'Discord_Account_2'));

// 3. Detect app mode test (including edge cases)
console.log('Testing detectAppMode...');
assert.strictEqual(engine.detectAppMode('C:\\Users\\User\\AppData\\Local\\Programs\\cursor\\Cursor.exe'), 'ide');
assert.strictEqual(engine.detectAppMode('C:\\Program Files\\Microsoft VS Code\\Code.exe'), 'ide');
assert.strictEqual(engine.detectAppMode('A:\\Apps\\antigravity.exe'), 'ide');
assert.strictEqual(engine.detectAppMode('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'), 'browser');
assert.strictEqual(engine.detectAppMode('C:\\Users\\User\\AppData\\Local\\Discord\\app-1.0.9000\\Discord.exe'), 'browser');
assert.strictEqual(engine.detectAppMode('C:\\Windows\\System32\\notepad.exe'), 'standard');
assert.strictEqual(engine.detectAppMode('C:\\Program Files\\7-Zip\\7zFM.exe'), 'standard');

// Attack false positive edge cases
assert.strictEqual(engine.detectAppMode('C:\\Users\\knowledge\\app.exe'), 'standard', 'Substring "edge" in "knowledge" should NOT trigger browser mode');
assert.strictEqual(engine.detectAppMode('C:\\Users\\Code\\Downloads\\calculator.exe'), 'standard', 'User folder named "Code" should NOT misclassify calculator as IDE');

// 4. Launch args and parseArgsString test
console.log('Testing parseArgsString & getLaunchArgs...');
const parsedArgs = engine.parseArgsString('--flag="hello world" --incognito "standalone quote" --num=42');
assert.deepStrictEqual(parsedArgs, [
  '--flag=hello world',
  '--incognito',
  'standalone quote',
  '--num=42'
], 'parseArgsString must preserve quoted key-value pairs without splitting');

const testRoot = path.join(os.tmpdir(), 'Test_Profile');
const ideArgs = engine.getLaunchArgs('ide', testRoot, '--locale=en-US');
assert(ideArgs.includes('--new-window'));
assert(ideArgs.includes('--user-data-dir'));
assert(ideArgs.includes(path.join(testRoot, 'Data')));
assert(ideArgs.includes('--extensions-dir'));
assert(ideArgs.includes(path.join(testRoot, 'Exts')));
assert(ideArgs.includes('--locale=en-US'));

const browserArgs = engine.getLaunchArgs('browser', testRoot, '--incognito "my flag"');
assert.strictEqual(browserArgs[0], `--user-data-dir=${path.join(testRoot, 'Data')}`);
assert.strictEqual(browserArgs[1], '--incognito');
assert.strictEqual(browserArgs[2], 'my flag');

const stdArgs = engine.getLaunchArgs('standard', testRoot);
assert.strictEqual(stdArgs.length, 0);

// 5. Environment variables test
console.log('Testing getEnvironmentVariables...');
const env = engine.getEnvironmentVariables('C:\\AppSpaces\\Test_Work', 'Test_Work');
assert.strictEqual(env.USERPROFILE, 'C:\\AppSpaces\\Test_Work');
assert.strictEqual(env.HOMEPATH, '\\Test_Work');
assert.strictEqual(env.APPDATA, 'C:\\AppSpaces\\Test_Work\\AppData\\Roaming');
assert.strictEqual(env.LOCALAPPDATA, 'C:\\AppSpaces\\Test_Work\\AppData\\Local');
assert.strictEqual(env.SSH_CONNECTION, '127.0.0.1 1234 127.0.0.1 22');
assert.strictEqual(env.TEMP, 'C:\\AppSpaces\\Test_Work\\AppData\\Local\\Temp');
assert.strictEqual(env.TMP, 'C:\\AppSpaces\\Test_Work\\AppData\\Local\\Temp');

// 6. Directory structure creation test
console.log('Testing ensureProfileDirectories...');
const tmpDir = path.join(os.tmpdir(), `spaces_test_${Date.now()}`);
try {
  const dirs = engine.ensureProfileDirectories(tmpDir);
  assert(fs.existsSync(tmpDir));
  assert(fs.existsSync(path.join(tmpDir, 'AppData', 'Roaming')));
  assert(fs.existsSync(path.join(tmpDir, 'AppData', 'Local')));
  assert(fs.existsSync(path.join(tmpDir, 'AppData', 'Local', 'Temp')));
  assert(fs.existsSync(path.join(tmpDir, 'Data')));
  assert(fs.existsSync(path.join(tmpDir, 'Exts')));
  console.log('Profile directories successfully verified!');

  // 7. Script generation test
  console.log('Testing writeLaunchScripts...');
  const fakeSpace = {
    appName: 'TestApp',
    name: 'Work',
    exePath: 'C:\\Windows\\notepad.exe',
    appMode: 'browser',
    customArgs: '--test-flag'
  };
  const { batPath, vbsPath } = engine.writeLaunchScripts(fakeSpace, tmpDir);
  assert(fs.existsSync(batPath));
  assert(fs.existsSync(vbsPath));

  const batContent = fs.readFileSync(batPath, 'utf8');
  assert(batContent.includes('@echo off'));
  assert(batContent.includes('set "USERPROFILE='));
  assert(batContent.includes('set "SSH_CONNECTION=127.0.0.1 1234 127.0.0.1 22"'));
  assert(batContent.includes('--user-data-dir='));
  assert(batContent.includes('notepad.exe'));
  assert(batContent.includes('cd /d "C:\\Windows"'), 'bat file should set working directory to executable directory');

  const vbsContent = fs.readFileSync(vbsPath, 'utf8');
  assert(vbsContent.includes('WScript.Shell'));
  assert(vbsContent.includes(', 0, False'));
  assert(vbsContent.includes('WshShell.CurrentDirectory = '));
  console.log('Scripts generation successfully verified!');

  // 8. Desktop shortcut test & Windows COM inspection
  console.log('Testing createSpaceDesktopShortcut in temporary dir...');
  const testDesktop = path.join(tmpDir, 'Desktop');
  const res = engine.createSpaceDesktopShortcut(fakeSpace, tmpDir, testDesktop);
  assert(fs.existsSync(res.shortcutPath));
  console.log('Shortcut created at:', res.shortcutPath);

  // Deep inspection: verify NO double-backslashes in shortcut fields
  const inspectVbs = path.join(tmpDir, 'inspect.vbs');
  fs.writeFileSync(inspectVbs, `
Set ws = CreateObject("WScript.Shell")
Set sc = ws.CreateShortcut("${res.shortcutPath.replace(/"/g, '""')}")
WScript.Echo "TargetPath: " & sc.TargetPath
WScript.Echo "Arguments: " & sc.Arguments
WScript.Echo "WorkingDirectory: " & sc.WorkingDirectory
WScript.Echo "IconLocation: " & sc.IconLocation
`, 'utf8');
  const inspectOutput = execSync(`cscript.exe //NoLogo "${inspectVbs}"`, { encoding: 'utf8' });
  console.log('Inspected Space Shortcut:\n' + inspectOutput);
  assert(!inspectOutput.includes('\\\\'), 'Shortcut paths must NOT contain corrupted double backslashes');
  assert(inspectOutput.includes(fakeSpace.exePath), 'Shortcut IconLocation must reference the real executable');

  // 10. App Desktop Shortcut test (target directory does not exist initially)
  console.log('Testing createAppDesktopShortcut when targetDesktop does not exist...');
  const freshDesktop = path.join(tmpDir, 'Sub', 'FreshDesktop');
  const appRes = engine.createAppDesktopShortcut(tmpDir, freshDesktop);
  assert(fs.existsSync(appRes.shortcutPath));
  console.log('Spaces App shortcut created at:', appRes.shortcutPath);

  const inspectAppVbs = path.join(tmpDir, 'inspect_app.vbs');
  fs.writeFileSync(inspectAppVbs, `
Set ws = CreateObject("WScript.Shell")
Set sc = ws.CreateShortcut("${appRes.shortcutPath.replace(/"/g, '""')}")
WScript.Echo "TargetPath: " & sc.TargetPath
WScript.Echo "Arguments: " & sc.Arguments
WScript.Echo "WorkingDirectory: " & sc.WorkingDirectory
WScript.Echo "IconLocation: " & sc.IconLocation
`, 'utf8');
  const appInspectOutput = execSync(`cscript.exe //NoLogo "${inspectAppVbs}"`, { encoding: 'utf8' });
  console.log('Inspected App Shortcut:\n' + appInspectOutput);
  assert(!appInspectOutput.includes('\\\\'), 'App shortcut paths must NOT contain corrupted double backslashes');
} finally {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    console.log('Cleaned up temp test directory.');
  } catch (e) {
    console.warn('Cleanup warning:', e.message);
  }
}

// 9. Store load / save test
console.log('Testing loadStore & saveStore...');
const testStoreFile = path.join(os.tmpdir(), `test_store_${Date.now()}.json`);
try {
  const init = engine.loadStore(testStoreFile);
  assert.deepStrictEqual(init.spaces, []);
  assert.strictEqual(init.settings.baseDir, 'C:\\AppSpaces');

  engine.saveStore(testStoreFile, {
    spaces: [{ id: '1', name: 'Work', appName: 'Code' }],
    settings: { baseDir: 'D:\\MySpaces' }
  });

  const loaded = engine.loadStore(testStoreFile);
  assert.strictEqual(loaded.spaces.length, 1);
  assert.strictEqual(loaded.spaces[0].name, 'Work');
  assert.strictEqual(loaded.settings.baseDir, 'D:\\MySpaces');
  console.log('Store persistence verified!');
} finally {
  try {
    if (fs.existsSync(testStoreFile)) fs.unlinkSync(testStoreFile);
  } catch (e) {}
}

console.log('✅ ALL ISOLATION ENGINE TESTS PASSED SUCCESSFULLY!');
