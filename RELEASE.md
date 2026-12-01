# Desktop releases

The **Release desktop builds** workflow builds Windows x64, Apple silicon, and Intel Mac packages for application changes pushed to main. Each run assigns a monotonically increasing 0.2 build version, runs unit tests and a packaged shell test on each architecture, and publishes when all three jobs pass. The default is a private preview with manual installation.

For automatic updates enable the repository variable `SIGNED_UPDATES=true`. Set `UPDATE_REPOSITORY` to a public GitHub repository for signed release assets and provide `UPDATE_PUBLISH_TOKEN` with contents write access there. Configure repository secrets for Windows and Mac signing, and the publisher variable, using the names below. The automatic workflow reads repository-level secrets. Apple notarization and a trusted Windows signature are required. Users install a signed build once. Subsequent releases are offered in Settings → Updates, with a restart confirmation when terminals are open. Test the first signed upgrade across two releases on clean Windows and Mac installations before promoting the update channel.

## Manual Windows release runbook

Agent Workbench ships as a per-user Windows x64 installer. The installer includes Electron and the native terminal library. Users install the [official Windows Codex CLI](https://learn.chatgpt.com/docs/codex/cli) separately. The supported app update channel is stable GitHub Releases.

## Local verification

1. Use Windows x64 and Node.js 24. Run `npm ci`, then `npm test`.
2. Run `npm run test:desktop` with the official Codex CLI installed. The desktop suite uses test profiles and fixtures for account services.
3. Run `npm run build:win`, then `npm run test:package` to exercise the archived renderer and packaged native terminal. The unsigned installer in `dist/` is for local testing. It has no update feed and should not be published to end users.
4. Test installation, first launch, official CLI discovery, and uninstall in a clean Windows VM. Confirm existing `%LOCALAPPDATA%\AgentWorkbench` data is preserved during upgrades and uninstall. Test running PowerShell alongside Codex.

To test the installer manually, copy `dist/Agent-Workbench-Setup-<version>-x64.exe` into the VM and run it. Open **Agent Workbench** from Start, add a test folder, and run `Get-Location` in the PowerShell panel. It should report that folder. **Settings → Updates** shows the installed version and explains that the local build has no update feed. Rebuild and run the installer again for local changes. The desktop suite exercises the update screen with a fixture, while the signed release test below exercises the actual GitHub download and installer.

## First GitHub release

1. Choose a license for the original Workbench code before offering it under an open-source license. Review the third-party notices and privacy note before uploading. Commit source files and the lockfile. The installer and generated files stay out of Git.
2. Create a public GitHub repository and push the source. Create a GitHub Actions environment named `windows-release`, ideally with a required reviewer. Add `WINDOWS_SIGNING_CERTIFICATE` (base64 of the Windows code-signing PFX), `WINDOWS_SIGNING_PASSWORD` (its password), and the `WINDOWS_PUBLISHER` variable (the certificate's publisher common name). Use a certificate Windows trusts for code signing. If your provider signs through a cloud service or hardware token, configure that provider's signing integration before the first release.
3. Put the exact version at the top of `RELEASE-NOTES.md`, with user-facing notes below it. Keep the notes readable as plain text. Create and push the corresponding stable tag, for example `v0.1.0`.
4. Run **Prepare Windows release** from GitHub Actions with that tag. It signs the installer and uploads a draft containing the installer, its block map, and `latest.yml`. Inspect the workflow result, draft and assets. Publish the draft manually when ready. The same files must come from one build.
5. Point your landing page at the published GitHub Releases page. Keep the GitHub owner, repository, signing identity, and app ID stable for clients already installed.

## Updates and subsequent releases

- Bump the application version and commit the lockfile. Write that release's notes, push the matching tag, and repeat the draft workflow. Never replace already published assets. Fix a bad release by shipping a higher version.
- Before the public launch, use a separate public staging repository and two successive signed versions. Install the lower version, publish the higher one, and verify the in-app notice, notes, download, restart, and upgraded version. Repeat with an active terminal to check the restart prompt and with an interrupted download to check retry. Retain real test installation results with your release checklist.
- Workbench checks its release feed after startup and periodically while open. Users can also check in **Settings → Updates**. Update and restart downloads the package and asks for confirmation when terminals are running. The installer is checked against the release manifest checksum and the Windows signing publisher.
- First-time users need the signed installer. Users of the source checkout or unsigned test build must install that signed build once to join the update channel.

Run `npm audit --omit=dev` for shipped dependencies and `npm audit` for the full build toolchain at each release. Record the results with that version.

## macOS preview

The **Verify macOS preview** workflow runs unit tests on Intel and Apple silicon Mac runners, packages a ZIP for each CPU, verifies its local signature, and executes a command in the packaged zsh terminal. Download the artifact matching your Mac for testing. For a public Mac release, sign with a Developer ID Application identity, notarize the distribution, staple the ticket to the app, repackage it, and test opening the downloaded ZIP on a clean Mac. Mac previews currently use manual replacement. The Windows release workflow and update feed are separate.

## Signed macOS downloads

Configure the `macos-release` GitHub environment with `MAC_SIGNING_CERTIFICATE` (base64 Developer ID Application P12), `MAC_SIGNING_PASSWORD`, `APPLE_ID`, `APPLE_TEAM_ID`, and `APPLE_APP_SPECIFIC_PASSWORD`. Run **Prepare signed macOS downloads** against the version tag. It builds on both Mac architectures, tests the packaged terminal, checks the Developer ID signature, submits to Apple, staples the ticket, and verifies Gatekeeper acceptance after extracting the final ZIP. Attach both inner ZIP files to the matching draft release and test a browser download on a clean Mac before making it public. Public downloads require a publicly accessible release or file host.

## Landing page distribution

Install the landing dependencies with `npm ci --prefix landing`, then use `npm run build:site`. The output is `dist/landing/`. Run `npm run test:site` to verify the browser experience.

- **Local preview** detects the latest version present in `dist/` and marks missing platforms as unavailable. Override the selection with `WORKBENCH_SITE_VERSION`.
- **Repository access** uses `WORKBENCH_GITHUB_REPOSITORY=owner/repo` or `WORKBENCH_SITE_MODE=restricted` to link to GitHub Releases. Private releases require repository access.
- **Public downloads** use `WORKBENCH_SITE_MODE=public` and an explicit `WORKBENCH_SITE_VERSION`. Supply all three nonempty platform packages in `dist/`. Deploy the contents of `dist/landing/` to a static host and verify each download while signed out.
