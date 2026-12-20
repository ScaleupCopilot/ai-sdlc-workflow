// What the setup command installs in a consumer repo: the agents (one wrapper workflow each),
// the prompt ids each agent reads overrides for, and the labels the workflows read or write.
//
// Plain JavaScript on purpose: `npx github:` installs this repo under node_modules, where Node
// does not strip TypeScript types. Tests check this file against the agents' own lists
// (AGENT_NAMES, PROMPT_IDS, the called workflows and the label strings they use).

/** The repo the shims call. */
export const CENTRAL_REPO = "ScaleupCopilot/ai-sdlc-workflow";

/**
 * @typedef {object} AgentSpec
 * @property {string} name        the name used in `agents:` and `--agents`
 * @property {string} workflow    the called workflow in the central repo
 * @property {string} shim        the wrapper file written to `.github/workflows/`
 * @property {string[]} promptIds the `.agents/prompts/<id>/` folders this agent reads
 */

/** @type {readonly AgentSpec[]} */
export const AGENTS = [
  { name: "plan", workflow: "plan.yaml", shim: "agent-plan.yaml", promptIds: ["plan"] },
  { name: "implement", workflow: "implement.yaml", shim: "agent-implement.yaml", promptIds: ["implement"] },
  { name: "bug-fix", workflow: "bug-fix.yaml", shim: "agent-bug-fix.yaml", promptIds: ["bug-fix"] },
  { name: "implement-pr", workflow: "implement-pr.yaml", shim: "agent-implement-pr.yaml", promptIds: ["implement-pr"] },
  { name: "review", workflow: "review.yaml", shim: "agent-review.yaml", promptIds: ["review"] },
  { name: "verify", workflow: "verify.yaml", shim: "agent-verify.yaml", promptIds: ["verify"] },
  { name: "update-branch", workflow: "update-branch.yaml", shim: "agent-update-branch.yaml", promptIds: ["update-branch"] },
  { name: "feature-map", workflow: "feature-map.yaml", shim: "agent-feature-map.yaml", promptIds: ["feature-map"] },
  { name: "triage", workflow: "triage.yaml", shim: "agent-triage.yaml", promptIds: ["triage-format", "triage-dedupe"] },
];

export const AGENT_NAMES = AGENTS.map((agent) => agent.name);

/** @param {string} name */
export const agentByName = (name) => AGENTS.find((agent) => agent.name === name);

/**
 * @typedef {object} LabelSpec
 * @property {string} name
 * @property {string} color       six hex digits, no `#`
 * @property {string} description
 */

const TRIGGER = "5319e7";
const MARKER = "c2e0c6";

/**
 * Every label the workflows read or write. `agent:*` labels start a run; `agent-*` (a hyphen)
 * are markers that start nothing. Setup creates all of them, whichever agents a repo chose,
 * because one agent's flow often adds another's label.
 * @type {readonly LabelSpec[]}
 */
export const LABELS = [
  { name: "agent:plan", color: TRIGGER, description: "Agent: plan this issue and write a spec" },
  { name: "agent:implement", color: TRIGGER, description: "Agent: implement this issue, or fix this PR's review comments" },
  { name: "agent:review", color: TRIGGER, description: "Agent: review this PR" },
  { name: "agent:verify", color: TRIGGER, description: "Request the Ticket Verification agent" },
  { name: "agent:update-branch", color: TRIGGER, description: "Agent: merge the base branch into this PR and resolve conflicts" },
  { name: "agent:feature-map", color: TRIGGER, description: "Agent: the feature-map agent is updating docs/feature-map/" },
  { name: "agent:triage", color: TRIGGER, description: "Agent: the triage agent is formatting and labelling this issue" },
  { name: "agent:in-progress", color: "fbca04", description: "An agent is working on this" },
  { name: "agent:blocked", color: "b60205", description: "An agent run failed; see its status comment" },
  { name: "agent-plan", color: MARKER, description: "The plan agent has posted its spec on this issue" },
  { name: "agent-verified", color: MARKER, description: "Every acceptance criterion of the linked issue is verified" },
  { name: "agent-triaged", color: MARKER, description: "Triage has run on this issue" },
  { name: "bug", color: "d73a4a", description: "Something isn't working; agent:implement runs the bug-fix agent" },
];
