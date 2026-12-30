// The checklist order stays stable. Within assistant visits, automatic
// setup precedes a manual handoff. A saved ID is never a client selection.
export const clients = {
  openclaw: 'OpenClaw', hermes: 'Hermes', claude: 'Claude Code',
  codex: 'Codex', opencode: 'OpenCode', other: 'Other MCP app', a2a: 'A2A app',
};

export function validateAssistant(channel, value) {
  if (!value || typeof value.app !== 'string' || !Object.hasOwn(clients, value.app) || channel !== (value.app === 'a2a' ? 'a2a' : 'mcp') ||
      Object.keys(value).some(key => !['app', 'profile', 'skill', 'deferred'].includes(key)) ||
      value.profile !== undefined && (typeof value.profile !== 'string' || !value.profile.trim() || /[\x00-\x1f\x7f]/.test(value.profile)) ||
      value.skill !== undefined && typeof value.skill !== 'boolean' ||
      value.deferred !== undefined && value.deferred !== true)
    throw new Error('Check the selected assistant, profile and skill in your private settings.');
}
