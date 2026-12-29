# Contributing to Dup Space

Thank you for helping. Bug reports, ideas and pull requests are all welcome.

## What helps most

- Reports of apps that don't open as a separate copy, or that share a login with the original.
- Problems on Windows 10.
- Clearer wording in the app or the README.

## Report a problem or share an idea

[Open an issue](https://github.com/mhrshadfm/dup-space/issues/new/choose) and say what you did, what you expected and what happened instead. A screenshot often helps.

For questions, use [Discussions](https://github.com/mhrshadfm/dup-space/discussions).

## Run it from source

```bash
git clone https://github.com/mhrshadfm/dup-space.git
cd dup-space
npm install
npm start
```

You need Windows and Node.js 22.12 or newer.

## Test your change

```bash
npm test
```

This runs three test suites at once: the engine, the window, and the whole app on a temporary desktop.

## Please keep

- A copy must never touch the data of the original app.
- Everything stays on the PC: no server and no tracking.

## Send a pull request

1. Fork the repository and make a branch.
2. Keep it to one topic. For something big, open an issue first.
3. Say what changed and how you tested it.

By contributing, you agree that your work is shared under the [MIT License](LICENSE).
