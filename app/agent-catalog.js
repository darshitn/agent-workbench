'use strict';

const agentCatalog = Object.freeze({
  codex: { name: 'Codex', icon: 'codex', command: 'codex', guide: 'https://learn.chatgpt.com/docs/codex/cli', signIn: 'Managed sign-in, saved sessions, and usage' },
  claude: { name: 'Claude Code', icon: 'claude', command: 'claude', guide: 'https://code.claude.com/docs/en/setup', signIn: 'Sign in through Claude Code', configEnv: 'CLAUDE_CONFIG_DIR', usageCommand: '/usage' },
  antigravity: { name: 'Antigravity', icon: 'antigravity', command: 'agy', guide: 'https://antigravity.google/docs/install/', signIn: 'Follow the Google sign-in prompts in Antigravity', usageCommand: '/usage' },
  opencode: { name: 'OpenCode', icon: 'opencode', command: 'opencode', guide: 'https://opencode.ai/docs/cli/providers', signIn: 'Use /connect to choose a provider and account' },
  qoder: { name: 'Qoder', icon: 'qoder', command: 'qoder', guide: 'https://docs.qoder.com/cli/installation', signIn: 'Use /login in Qoder', configEnv: 'QODER_CONFIG_DIR', usageCommand: '/usage' },
  hermes: { name: 'Hermes Agent', icon: 'hermes', command: 'hermes', guide: 'https://hermes-agent.nousresearch.com/docs/getting-started/installation', signIn: 'Set up providers through Hermes', usageCommand: '/usage' },
  copilot: { name: 'GitHub Copilot', icon: 'copilot', command: 'copilot', guide: 'https://docs.github.com/en/copilot/get-started/cli-quickstart', signIn: 'Use /login in Copilot CLI' },
  gemini: { name: 'Gemini CLI', icon: 'gemini', command: 'gemini', guide: 'https://geminicli.com/docs/get-started/authentication/', signIn: 'Follow Gemini CLI’s browser sign-in' },
  cursor: { name: 'Cursor', icon: 'cursor', command: 'agent', guide: 'https://cursor.com/docs/cli/installation', signIn: 'Follow Cursor Agent’s sign-in prompts' },
  custom: { name: 'Custom CLI', signIn: 'Launch an installed command of your choice' }
});

function isCodexAccount(account) {
  return Boolean(account && (!account.provider || account.provider === 'codex'));
}

function hasNativeAgentUsage(account) {
  return account?.provider === 'hermes' && !account.command && !account.args?.length;
}

function hasAgentUsage(account) {
  return Boolean(account?.usageFile || hasNativeAgentUsage(account));
}

if (typeof module !== 'undefined') module.exports = { agentCatalog, isCodexAccount, hasNativeAgentUsage, hasAgentUsage };
