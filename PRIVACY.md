# Local data and network connections

Agent Workbench stores settings, profile credentials, and Codex session records under `%LOCALAPPDATA%\AgentWorkbench` on Windows or `~/Library/Application Support/AgentWorkbench` on macOS. The app uses separate Codex homes for each account. Codex signs in through OpenAI and sends requests to its own services. Workbench does not include analytics or a developer-operated account service.

Selecting an account's usage view invokes Codex account services where available, or reads token counts from local session records. A release-channel Windows installation contacts GitHub to check for Workbench updates. Downloading an update requires choosing that action. Workbench does not send your projects or local chat history to GitHub.

Linking an external agent’s usage report saves the selected file path in local settings. Workbench reads quota information from that file on startup and when usage is refreshed. Unlinking removes the saved path and leaves the report on disk.

For standard Hermes profiles without a linked report, Workbench asks the local Hermes CLI to read quota for its configured provider. Hermes handles authentication and any provider network request.

Account handoffs can contain excerpts from private chats. They are stored under `.agent-workbench/handoffs/` in the project folder. Shared skills are stored in `%USERPROFILE%\.agents\skills` on Windows or `~/.agents/skills` on macOS and may be read by all local Codex profiles.

Uninstalling the application retains local data. To remove it too, close Workbench and remove its platform-specific data directory listed above manually. Shared skills and project handoffs have separate locations.
