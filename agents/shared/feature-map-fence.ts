// Path fence for the feature-map agent. The agent may change only files under
// docs/feature-map/. These helpers are pure so they can be checked without
// running the agent.

export const FEATURE_MAP_PREFIX = "docs/feature-map/";

// Git file modes that are not plain files: symlinks and submodules.
const DISALLOWED_MODES = new Set(["120000", "160000"]);

// Statuses allowed under the prefix. Renames are disabled, so a move shows up as
// a delete plus an add, both of which are under the prefix when the move stays inside it.
const ALLOWED_STATUSES = new Set(["M", "A", "D"]);

export interface RawChange {
  readonly mode: string;
  readonly status: string;
  readonly path: string;
}

// Parses `git diff --raw -z --no-renames` output. Each entry is
// ":<oldmode> <newmode> <oldsha> <newsha> <status>\0<path>\0".
export const parseRawDiff = (raw: string): RawChange[] => {
  const parts = raw.split("\0").filter((part) => part.length > 0);
  const changes: RawChange[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const meta = parts[i];
    const changedPath = parts[i + 1];
    const match = meta.match(/^:\d+ (\d+) \S+ \S+ (\S+)$/);
    if (!match || changedPath === undefined) {
      throw new Error(`Unparseable diff entry: ${meta}`);
    }
    changes.push({ mode: match[1], status: match[2], path: changedPath });
  }
  return changes;
};

// Returns one violation message per change that breaks the fence.
export const fenceViolations = (changes: readonly RawChange[]): string[] => {
  const violations: string[] = [];
  for (const change of changes) {
    if (!change.path.startsWith(FEATURE_MAP_PREFIX)) {
      violations.push(`${change.path} is outside ${FEATURE_MAP_PREFIX}`);
    } else if (!ALLOWED_STATUSES.has(change.status)) {
      violations.push(`${change.path} has status ${change.status}`);
    } else if (DISALLOWED_MODES.has(change.mode)) {
      violations.push(`${change.path} has mode ${change.mode}`);
    }
  }
  return violations;
};

// Parses `git status --porcelain` lines and returns the paths that are not under the prefix.
export const uncommittedOutsidePrefix = (porcelain: string): string[] =>
  porcelain
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => line.slice(3))
    .filter((changedPath) => !changedPath.startsWith(FEATURE_MAP_PREFIX));
