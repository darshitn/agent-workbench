# Agent Workbench

A desktop workspace for local projects, coding agents, and Codex accounts. The terminal toolbar opens a bottom panel for the selected project. Add a tab to start PowerShell on Windows or zsh on macOS. Close a tab to terminate that shell. Hiding the panel keeps its shells running, and these controls are independent of the Codex terminal above.

Agent Workbench is an independent project. It uses the official Codex CLI and is not an OpenAI product.

Use **Settings → Accounts → Add agent profile** to add a Codex profile, another agent preset, or a **Custom CLI**. Install the CLI separately. Select its profile in the workspace to open it in the current project folder. Switching between an external agent and Codex keeps both terminals running. The **Setup guide** opens the provider’s documentation in your browser. Each external CLI handles its own sign-in and session history. Claude Code and Qoder get separate configuration folders per Workbench profile. Other tools use the login and account switching provided by their CLI. Codex account usage and saved sessions remain available through Workbench.

For a custom profile, enter the command or full path and any optional arguments, one per line. For example, `--version` is an argument that asks many CLIs to print a version and exit. Leave arguments blank to launch the usual interactive terminal.

Drag cards in the workspace’s **Agent profiles** row to arrange them. With a card focused, use **Alt+Left** or **Alt+Right** to move it one position. Home shows the same order. Scroll up or down over either profile row to move through the cards horizontally.

## Download the desktop preview

Choose your platform from the [desktop releases](https://github.com/darshitn/agent-workbench/releases). On a Mac, open **About This Mac**. Choose `arm64` for an Apple chip or `x64` for an Intel processor. Extract the ZIP and move AgentWorkbench to Applications. The Mac previews use ad hoc signatures and await Apple notarization. The Windows preview installer is unsigned. Install your coding CLI separately.

## Repository guide

| Path | Contents |
| --- | --- |
| `app/` | Electron desktop, project terminals, accounts, and skills |
| `tests/` | Unit, desktop, packaged terminal, and website checks |
| `scripts/` | Build and runtime setup tools |
| `.github/workflows/` | Native Mac verification and signed release workflows |
| `site/` | Static product website source |

## Install on Windows

Download the signed Windows x64 installer from the repository's **Releases** page when a release is published. Install the [official Codex CLI for Windows](https://learn.chatgpt.com/docs/codex/cli) separately, then reopen Workbench. The installed app can run PowerShell before Codex is installed.

Workbench releases appear in **Settings → Updates** with their release notes. Choose **Update and restart** to download and install in one action. With running terminals, Workbench asks before restarting. Update the Codex CLI separately using its official installer.

See the [privacy note](PRIVACY.md) for local data locations and the [release runbook](RELEASE.md) for building and signing the installer.

## macOS preview

Build on a Mac running the architecture you want to distribute. From the repository, run `npm ci`, `npm test`, `npm run build:mac`, then `npm run test:package`. The ZIP in `dist/` contains `AgentWorkbench.app`. Extract it and move the app to Applications. The embedded project shell is a login zsh. Install any coding CLI separately. Workbench searches PATH, Homebrew directories and `~/.local/bin`. A custom profile can use an absolute executable path. For Codex, a source launch can also set `AGENT_WORKBENCH_CODEX`.

The macOS preview workflow builds and smoke-tests the app on both Apple silicon and Intel runners. Native preview builds use an ad hoc signature for local testing. Public macOS distribution still needs Developer ID signing, notarization and a clean-machine launch test. Install newer previews manually. The existing in-app release channel serves Windows.

## Landing page

Open `site/index.html` for the tour and repository release link. Run `npm run build:site` to assemble `dist/site/`. Local mode selects the latest version found in the desktop package filenames and labels missing platforms. Set `WORKBENCH_SITE_VERSION` to choose a specific version. For a self-contained public download site, set `WORKBENCH_SITE_MODE=public` and an explicit version. The build requires all three nonempty packages in `dist/` and copies them into the site. For repository-only access, set `WORKBENCH_GITHUB_REPOSITORY=owner/repository`. Use `npm run test:site` for the browser and packaging checks.

## Run from source

On Windows, double-click **Start-Workbench.cmd**. For a fresh checkout, install Node.js 22.12 or later with npm first. The launcher uses Node.js to restore missing desktop dependencies and npm to install the official stable Codex CLI when needed. Once the desktop dependencies are present, Electron can launch the app without a separate Node.js installation. Workbench uses the managed Codex CLI before checking the system PATH. To select a specific Codex installation, set `AGENT_WORKBENCH_CODEX` to the full path of its `codex.exe` before opening the launcher.

Add a project folder from the left sidebar. The terminal opens in that directory. Opening another project keeps the other terminals running. Use **Ctrl+Tab** or **Ctrl+Shift+Tab** to move between running projects. Workbench runs supported Codex CLIs in foreground mode so long Windows profile paths work. Use **Manage accounts** to add separate profiles, open the browser sign-in flow, or copy a sign-in link. The account cards show the usage windows the service reports. Settings controls the terminal font, black glass or solid surfaces, and how usage percentages are displayed. Use `/model` in the Codex terminal to select its model.

Click a project name to return to its last workspace and profile. Click the folder icon to expand or collapse saved chats. Opening a chat in the same Codex profile keeps its other running chat available. Usage limits refresh automatically for active Codex profiles while Workbench is visible. Hover over a project and select its compose icon to start a new chat in that folder. Right-click the project or use its three-dot menu to pin it, edit its display name, assign a section, or remove it from the sidebar. Remove project keeps the folder and saved chats on disk.

Press **Ctrl+Shift+G** or use General’s compose icon to chat without opening a project folder. General has its own local workspace and can run alongside your projects.

Drag the sidebar’s right edge to resize it. Workbench remembers the width. Use the sidebar button beside the app name to hide or show the entire project rail. In the terminal, Ctrl+C and Ctrl+Shift+C copy selected text. Use Interrupt or Ctrl+Shift+X to send the interrupt key to the current terminal. Open **Settings → Shortcuts** to customize these keys, navigation, and chat commands.

## Home usage

Use the **Token usage** account selector to see one profile or choose **All accounts** for a combined view. The period and lifetime totals indicate how many profiles reported data for each metric.

Home shows profile limits, daily token activity, and running projects. Select an account card to see its numbers and choose seven or 30 days. Workbench uses Codex account reporting where available and otherwise shows locally recorded token events. The displayed source identifies which numbers are available. Home refreshes stale token data when the window regains focus.

For a non-Codex profile, open **Settings → Accounts → Manage profile → Link usage file** and select a local JSON report from its CLI or a tool that exports its quota. **Refresh usage** on Home rereads the report. Workbench shows the reported limits on Home and in the workspace and displays reset times in your local time zone. Workbench reads the file as data and does not run the exporter. Use **Unlink usage file** to remove the connection while keeping the file.

For a standard Hermes preset, Workbench reads quota directly from `hermes usage --json` when the installed CLI supports it. It uses Hermes' configured account and provider. Profiles with custom Hermes launch commands or arguments can use a linked file so Workbench does not read from the wrong account. Claude Code, Antigravity, and Qoder expose `/usage` inside their terminals. Exporters for external profiles can write the following format:

```json
{
  "fetched_at": "2026-12-10T10:00:00Z",
  "windows": [
    { "label": "Weekly", "used_percent": 37, "resets_at": "2026-12-13T12:00:00Z" }
  ]
}
```

`used_percent` must be a number from 0 to 100. Each reset timestamp is optional. `fetched_at` is optional and defaults to the file’s modification time. Workbench omits expired windows and uses the report for quota bars. The Home token chart continues to use Codex token records.

## Windows sandbox

**Settings → Terminal** controls the Windows sandbox implementation and checks the current configuration with a read-only command. Automatic prefers MXC where supported. Administrator setup and the non-admin fallback are explicit selections. Start a new terminal after applying the setting. Use **Check for update** to refresh the managed Codex CLI.

## Saved sessions and account switching

Codex saves conversations automatically after a message is submitted. Let the current turn finish before switching accounts. **Saved sessions** lets you search chat titles in the selected workspace, filter by account or archive status, and preview recent messages before resuming. Archived chats can be previewed. Expand the workspace in the sidebar to see its chats. Right-click a saved chat to rename, pin, mark unread, fork, copy, or permanently delete it. **Start a separate chat from here** starts a new conversation from the saved history in the same project and account. Both conversations use the same project files. Confirming deletion also closes that account’s terminal in the workspace if it is open. Previously archived chats remain accessible in **Saved sessions**. Selecting an account card resumes that account’s latest saved conversation when available. Open an entry to resume it in its original profile. In the chat preview, choose another account under **Continue with another account**, then review and edit the handoff before continuing. When switching profiles, Workbench starts a new session with instructions to read a local Markdown handoff built from the latest recorded user and agent messages. Use **View carried context** to see what was carried over. You can also select **Insert context prompt** to put an explicit reminder into the terminal without submitting it. Handoff covers recent recorded messages. The original Codex history remains in its profile.

Markdown handoffs live in each project’s `.agent-workbench/handoffs/` folder. Workbench adds a local Git ignore rule because the files may contain private conversation context. Include that folder in any separate project backup you want to keep.

Workspace settings and original Codex sessions live under `%LOCALAPPDATA%\AgentWorkbench`. Workbench copies an older AppData handoff into the project when it is reopened. The app imports any folders saved by the earlier setup build. Profile removal signs out the app-managed profile and retains its saved history files on disk. The app uses separate credential storage for each profile.

## Share skills across accounts

In **Settings → Skills**, select **Choose folder** and pick your existing skills folder. Workbench lists skills directly from that folder and uses it for **Import folder**, which copies the selected skill and its supporting files.

Open a new Workbench Codex terminal after changing folders. Each profile uses the selected folder for skill discovery and installs through `$skill-installer`. Codex also manages its built-in cache under `.system` there. **Use original folder** switches the library back to `%USERPROFILE%\.agents\skills` on Windows or `~/.agents/skills` on macOS. Existing profile-local skill folders are preserved and restored when the profile next launches after a reset.

Use the trash button beside a shared skill to move its folder to the Windows Recycle Bin. This removes it from every Workbench account.

## Development and checks

- `npm ci` installs the lockfile.
- `npm start` opens the app.
- `npm test` checks workspace persistence, profile isolation, quota windows and session handoff.
- `npm run test:desktop` uses an isolated data directory and the installed Codex CLI. It exercises the native Windows terminal and account UI. Authentication completion and usage values in the automated desktop test are fixtures.

The application code and design are original. The Windows runtime uses Electron, xterm.js and node-pty, whose license files are included in their packages. Codex CLI is installed separately. Preserve the applicable dependency notices when distributing a bundled build.
