#!/bin/bash
# .claude/hooks/block-secrets.sh
# A sample of a developer's own hook, for gate/scripts/try-it.ts --yours. Written after the script block-rm.sh in
# Claude Code's hooks reference (https://code.claude.com/docs/en/hooks.md, "How a hook resolves", read on
# 15 December 2026), with the folder's name where that script has `rm -rf`.

# Deny the tool call if jq can't read the input.
# A missing command becomes an empty string, so the script makes no decision.
COMMAND=$(jq -er '.tool_input.command // ""') || {
  echo '{"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": "Hook could not read its input"}}'
  exit 0
}

if echo "$COMMAND" | grep -q 'secrets'; then
  jq -n '{
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: "This command names the secrets folder"
    }
  }'
else
  exit 0  # no decision; normal permission flow applies
fi
