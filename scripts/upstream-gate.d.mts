export function branchMayAutoMerge(branch: string): boolean;
export function checksVerdict(checks: { name?: string; state?: string }[]): 'pass' | 'fail' | 'wait';
export function runsVerdict(runs: { name?: string; conclusion?: string; status?: string; event?: string }[], expected: string[]): 'pass' | 'fail' | 'wait';
export function dispatchedRunId(runs: { name?: string; conclusion?: string; status?: string; event?: string; databaseId?: number; createdAt?: string }[], name: string): number | '';
