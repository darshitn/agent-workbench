# Agent Workbench

**A desktop workspace for AI coding agents and project terminals on Windows and macOS.**

Run Codex CLI and other terminal-based coding agents in your local repositories. Switch projects while their terminals keep running, resume saved Codex chats with their original account, and manage multiple Codex profiles from one window.

[Download the desktop preview](https://github.com/darshitn/agent-workbench/releases) · [See Workbench in action](#workbench-in-action) · [Workbench guide](docs/workbench-guide.md) · [Privacy](PRIVACY.md)

![Agent Workbench showing project navigation, coding agent profiles, and a project terminal](landing/assets/screens/workspace.png)

*A project workspace with sample projects and Codex profiles.*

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

## Workbench in action

### Run coding agents across local projects

Leave a Codex terminal running in one repository while you work in another. Return to a project to pick up its last workspace and profile. Open a separate PowerShell or zsh shell from the terminal toolbar for commands such as `git status` or a local test run.

### Resume saved Codex chats

Open **Saved sessions** to search conversations in the current project, filter by account, and preview recent messages. Open a chat to resume it with the original Codex profile. To continue with another account, review and edit the handoff before starting a new session with that context.

### Check Codex account limits and token usage

On **Home**, profile cards show available quota windows and reset times. The **Token usage** chart shows daily activity over seven or 30 days for one Codex profile or all accounts. The chart labels its data source, including locally recorded activity when applicable. For a supported external CLI, link a local usage report from the profile settings.

![Codex token usage chart with a seven-day view, daily bars, and totals for today and lifetime](landing/assets/screens/usage-glass.png)

*The token usage chart uses sample data. Account limits appear separately on the profile cards.*

### Share a Codex skills library

Go to **Settings → Skills → Choose folder** to use an existing skills directory. Open a new Workbench Codex terminal to pick up the change. Codex profiles use the selected directory for skill discovery and future skill installs.

![Shared Skills settings showing the selected skills folder, import control, and three example skills](landing/assets/screens/skills-glass.png)

*Shared Skills settings with a sample folder and skill list.*

## Supported CLI setup and local data

Workbench is an independent project. Use a preset for a separately installed coding CLI or configure an executable and arguments with **Custom CLI**. The CLI handles its own sign-in and provider connections. Saved-chat resume and shared skills here refer to Workbench Codex profiles. [Local data and network connections](PRIVACY.md)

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
