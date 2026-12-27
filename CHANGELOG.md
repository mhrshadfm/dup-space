# Changelog

## v1.1.0 (27 December 2026)

First public release. The app was called **Spaces** before this version.

### New

- **New name:** the app is now Dup Space. Spaces made with version 1.0.0 are imported the first time it starts.
- **Installer and portable ZIP** for Windows.
- **Firefox mode** gives each Firefox space its own profile.
- **Drop a shortcut:** desktop shortcuts work as well as `.exe` files, including the ones Discord and Slack make.
- **Space shortcuts** start the app directly, without a script or a console window.

### Fixes

- **Lost spaces:** if the saved list got damaged, the next save replaced it with an empty one. The damaged file is now kept and the last backup is restored.
- **Two copies of the app open at once** could overwrite each other's spaces. A second start now brings the open window forward.
- **Shared logins:** two similar names, such as "Work 1" and "Work_1", used the same folder. Every space now gets its own.
- **Deleting:** the delete window could show a different folder from the one being deleted. If the app was still running, only part of the data was removed while the message said it worked. Now nothing is deleted until the app is closed.
- **Persian and other non-English names** broke the launch script and the desktop shortcut.
- **Home folder:** `HOMEPATH` pointed to a folder that doesn't exist.
- **Discord and Slack** stopped launching after an update, because each update moves them to a new folder.
- **JetBrains IDEs, Visual Studio, Sublime Text and Telegram** were started with options they don't understand.
- **Exported `.bat` files** broke on arguments that contain `&`, `%`, `|`, `<` or `>`.
- **Failed launches** could be shown as successful.
- **Window:** the New Space form had a white scrollbar, the options menu could open off screen, the drop overlay could get stuck, the header always showed `C:\AppSpaces`, and Ctrl+N cleared a form that was being filled in.
- **Desktop shortcut:** it came back on every start after being deleted.

### Known limitations

- Firefox mode follows Firefox's documented options but hasn't been tried with a real Firefox yet.
- The installer isn't code-signed, so Windows SmartScreen may warn about an unknown publisher.
