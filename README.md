<div align="center">

<img src="docs/images/icon.png" alt="Dup Space Logo" width="110" height="110" />

# Dup Space

**Run Separate Copies of Your Windows Apps, Each With Its Own Login**  
Created & Owned by **[@mhrshadfm](https://www.instagram.com/mhrshadfm/)**

[![Windows](https://img.shields.io/badge/Windows-10_%26_11-4285F4?style=for-the-badge)](#installation)
[![Creator](https://img.shields.io/badge/Created_by-%40mhrshadfm-E4405F?style=for-the-badge&logo=instagram&logoColor=white)](https://www.instagram.com/mhrshadfm/)
[![Electron](https://img.shields.io/badge/Built_with-Electron-0F9D58?style=for-the-badge&logo=electron&logoColor=white)](#project-structure)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b?style=for-the-badge)](LICENSE)

<br />

<img src="docs/images/social-preview.png" alt="Dup Space by @mhrshadfm Banner" width="100%" />

</div>

---

## Overview

**Dup Space** (by **[@mhrshadfm](https://www.instagram.com/mhrshadfm/)**) lets you use the same Windows app with several accounts at the same time. Pick an app, give the copy a name such as **Work** or **Personal**, and it opens with its own logins, settings and data.

It works with browsers, chat apps, code editors and many other desktop programs. Everything stays on your PC: there is no account, no server and no tracking.

---

## Key Features

- **As many spaces as you like:** make a separate copy of an app for every account, client or project.
- **Drag and drop:** drop an `.exe` or a desktop shortcut on the window to start.
- **Picks the right mode:** Dup Space recognises browsers, Chromium apps, Firefox and VS Code-style editors, and starts each one the right way.
- **One-click shortcuts:** put a space on your desktop and open it without opening Dup Space first.
- **Follows app updates:** Discord, Slack and similar apps keep working after they update themselves.
- **Careful with your data:** the list of spaces has an automatic backup, and a space is never half-deleted while its app is running.
- **Any language:** space names can be in Persian, Arabic, emoji or anything else.

<img src="docs/images/my-spaces.png" alt="The My Spaces screen with six spaces" width="100%" />

---

## How It Works

Each space has its own folder, `C:\AppSpaces\<App>_<Space>` by default. Dup Space starts the app with its Windows user folders pointing there, plus the option that kind of app needs:

| Mode | For | What it adds |
| :--- | :--- | :--- |
| **Chromium** | Chrome, Edge, Brave, Discord, Slack, Notion, Obsidian | `--user-data-dir` |
| **IDE** | VS Code, Cursor, Windsurf, Antigravity | `--user-data-dir` and `--extensions-dir` |
| **Firefox** | Firefox, Waterfox, LibreWolf | `-no-remote -profile` |
| **Standard** | Everything else | Only the separate user folders |

You can change the mode and add your own options under **Advanced Options** when you create a space.

### Good to know

- **It is not a security sandbox.** It keeps accounts apart, but an app in a space can still reach the rest of your PC. Don't use it to run programs you don't trust.
- **Some things are shared.** Apps that keep their login in the Windows registry or Credential Manager will see the same login in every space.
- **Microsoft Store apps and apps that need administrator rights** can't be used in a space.
- **Some apps allow only one running copy,** whatever folder they use.

---

## Installation

### Option A: Download (easiest)

Get one of these from [Releases](https://github.com/mhrshadfm/dup-space/releases/latest):

- **`Dup-Space-Setup-v1.1.0.exe`:** the installer.
- **`Dup-Space-v1.1.0.zip`:** no installation. Unzip it anywhere and open `Dup Space.exe`.

The app isn't code-signed, so Windows may show **Windows protected your PC**. Choose **More info**, then **Run anyway**.

### Option B: Run from source

You need [Node.js](https://nodejs.org/) 22.12 or newer.

```bash
git clone https://github.com/mhrshadfm/dup-space.git
cd dup-space
npm install
npm start
```

To build the installer and ZIP yourself, run `npm run dist`. They are saved in `dist/`.

---

## Usage

1. Click **+ New Space**, or drop an app on the window.
2. Give the space a name, then click **Create Space**.
3. Click **Launch** and sign in with the account you want in that space.

The **⋮** button on a card lets you create a desktop shortcut, export a `.bat` file, open the data folder or delete the space.

<img src="docs/images/new-space.png" alt="Creating a new space for Google Chrome" width="100%" />

---

## Project Structure

```text
dup-space/
├── main.js               App window, shortcuts and startup
├── isolation-engine.js   Folders, launching, .bat files and saved data
├── preload.js            Safe bridge between the window and the app
├── index.html            Window layout
├── renderer.js           Window behaviour
├── styles.css            Window design
├── assets/               App icon
├── docs/images/          Images for this page
└── test/                 Automatic tests
```

## Testing

```bash
npm test
```

This runs three test suites at once: the engine, the window, and the whole app on a temporary desktop.

---

## Contributing

Found a bug or have an idea? [CONTRIBUTING.md](CONTRIBUTING.md) explains how to report it, run the project from source and send a change.

---

## Author & License

- **Creator & Owner:** [@mhrshadfm](https://www.instagram.com/mhrshadfm/)
- **License:** Distributed under the [MIT License](LICENSE).
