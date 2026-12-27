const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

function createShortcut({ shortcutPath, targetPath, args, iconPath, workingDir, description }) {
  // Use a temporary VBScript executed by cscript to create the .lnk via WScript.Shell
  const vbsPath = path.join(os.tmpdir(), `create_shortcut_${Date.now()}_${Math.random().toString(36).substr(2, 6)}.vbs`);
  const lines = [
    'Set ws = CreateObject("WScript.Shell")',
    `Set sc = ws.CreateShortcut(${JSON.stringify(shortcutPath)})`,
    `sc.TargetPath = ${JSON.stringify(targetPath)}`,
    args ? `sc.Arguments = ${JSON.stringify(args)}` : '',
    iconPath ? `sc.IconLocation = ${JSON.stringify(iconPath + ',0')}` : '',
    workingDir ? `sc.WorkingDirectory = ${JSON.stringify(workingDir)}` : '',
    description ? `sc.Description = ${JSON.stringify(description)}` : '',
    'sc.WindowStyle = 1',
    'sc.Save',
    'Set sc = Nothing',
    'Set ws = Nothing'
  ].filter(Boolean);

  fs.writeFileSync(vbsPath, lines.join('\r\n'), 'utf8');
  try {
    execSync(`cscript.exe //NoLogo "${vbsPath}"`, { stdio: 'pipe' });
  } finally {
    try { fs.unlinkSync(vbsPath); } catch (e) {}
  }
}

const desktop = path.join(os.homedir(), 'Desktop');
const testLnk = path.join(desktop, 'TestSpacesProbe.lnk');

console.log('Testing shortcut creation to:', testLnk);
createShortcut({
  shortcutPath: testLnk,
  targetPath: process.execPath,
  description: 'Spaces Test Probe'
});

console.log('Exists after create:', fs.existsSync(testLnk));
if (fs.existsSync(testLnk)) {
  fs.unlinkSync(testLnk);
  console.log('Successfully cleaned up probe shortcut!');
}
