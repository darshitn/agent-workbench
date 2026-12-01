# Agent Workbench

**A desktop workspace for coding agents, local projects, and terminals.**

Switch between repositories while their terminals keep running. Reopen a saved Codex chat with the profile that recorded it, check account limits, and use one skills library across your Workbench profiles.

[Desktop preview](https://github.com/darshitn/agent-workbench/releases) · [Workbench guide](docs/workbench-guide.md) · [Privacy](PRIVACY.md) · [Release runbook](RELEASE.md)

![Agent Workbench showing project navigation, coding agent profiles, and a project terminal](landing/assets/screens/workspace.png)

## Download the desktop preview

Open **Releases** and choose the package for your machine. Access to the preview requires access to this repository.

| Platform | Package | Setup |
| --- | --- | --- |
| Windows x64 | `Agent-Workbench-Setup-<version>-x64.exe` | Run the installer. The preview installer is unsigned. |
| macOS Apple silicon | `Agent-Workbench-<version>-mac-arm64.zip` | Extract the ZIP and move AgentWorkbench to Applications. |
| macOS Intel | `Agent-Workbench-<version>-mac-x64.zip` | Extract the ZIP and move AgentWorkbench to Applications. |

Use **About This Mac** to check the chip. Mac previews use ad hoc signatures and await Apple notarization. Install preview updates manually from Releases. The release runbook describes the signed update channel.

## Open your first workspace

1. Install the coding CLI you plan to use.
2. Open Workbench and add a local repository or folder from the sidebar.
3. Go to **Settings → Accounts → Add agent profile**. Choose a preset or enter your own command with **Custom CLI**.
4. Select the profile in your workspace to start its terminal in that folder. Use the terminal toolbar to open a separate PowerShell or zsh panel.

## What you can do

- **Keep projects running in parallel.** Switch workspaces and return to their terminals while Workbench stays open.
- **Resume Codex in the original profile.** Search saved chats by project and account. To continue with another account, review the local handoff before starting a new session.
- **Review usage.** See reported account limits and locally recorded Codex token activity. External CLI usage depends on the provider and can be linked from a supported local report.
- **Share skills.** Choose a folder in **Settings → Skills**. Newly opened Workbench Codex terminals discover and install skills there across profiles.

Workbench is an independent project. It runs separately installed coding CLIs, each with its own sign-in and provider connections. See [where Workbench stores data and when it connects to network services](PRIVACY.md).

## Development

Install Node.js 22.12 or later and npm.

```sh
npm ci
npm test
npm start
```

Windows users can also launch through `Start-Workbench.cmd`. It can install the managed Codex CLI when needed. To point a source build at a specific Codex executable, set `AGENT_WORKBENCH_CODEX` to its full path.

The interactive product website lives in [`landing/`](landing/). Build it from the repository root.

```sh
npm ci --prefix landing
npm run build:site
npm run test:site
```

Open `dist/landing/index.html` to preview the build. The [release runbook](RELEASE.md#landing-page-distribution) covers restricted access and public downloads.

| Path | Contents |
| --- | --- |
| [`app/`](app/) | Electron desktop app, terminals, profiles, chats, and skills |
| [`landing/`](landing/) | Product site, sample workspace, and browser QA |
| [`scripts/`](scripts/) | Runtime setup and release helpers |
| [`tests/`](tests/) | Unit, desktop, and packaged terminal checks |
| [`.github/workflows/`](.github/workflows/) | Build, verification, and release workflows |

See [third-party notices](THIRD-PARTY-NOTICES.md) for bundled dependencies.
