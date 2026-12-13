/**
 * Pipeline structure from the real .gitlab-ci.yml (ci.generated.json), and simulated
 * job logs built from each job's real commands plus the parsed Terraform model.
 */
import ciJson from '../model/ci.generated.json';
import { infra } from '../model/infra';
import type { Branch, CiJob, CiModel, Env, Stack } from '../model/types';
import { initLines, planCounts, planLines, applyTimeline, type LogLine, type Presence, type Tone } from '../sim/terraformLog';

export const ci = ciJson as unknown as CiModel;

/** Which branch deploys an environment (dev and mgmt from main; staging and prod from their own branches). */
export function branchFor(env: Env | 'all'): Branch {
  return env === 'staging' ? 'staging' : env === 'prod' ? 'prod' : 'main';
}

export function stackOf(job: CiJob): Stack | undefined {
  return job.tfRoot ? infra.stacks.find((s) => s.path === job.tfRoot) : undefined;
}

export interface StageColumn { stage: string; jobs: CiJob[] }

/** Jobs that run in a push pipeline on this branch, grouped by stage in file order. */
export function pipelineFor(branch: Branch): StageColumn[] {
  return ci.stages
    .map((stage) => ({ stage, jobs: ci.jobs.filter((j) => j.stage === stage && j.when[branch]) }))
    .filter((c) => c.jobs.length > 0);
}

export type JobStatus = 'passed' | 'manual' | 'running' | 'pending';

/** Short, fixed fake commit per branch (simulation). */
export function fakeSha(branch: Branch): string {
  return { main: '4c1e9a72', staging: '9b03d5e1', prod: 'e72f40c8' }[branch];
}

// ------------------------------------------------------------------ logs

const L = (text: string, tone: Tone = 'plain'): LogLine => ({ text, tone });

function runnerHeader(branch: Branch): LogLine[] {
  return [
    L('Running with gitlab-runner (simulated)', 'muted'),
    L(`  on ${ci.runnerTag}`, 'muted'),
    L('Preparing environment', 'head'),
    L('Getting source from Git repository', 'head'),
    L(`Checking out ${fakeSha(branch)} as detached HEAD (ref is ${branch})...`),
    L(`Executing "step_script" stage of the job script`, 'head'),
  ];
}

const firstLine = (cmd: string) => cmd.split('\n')[0].trim();

/** Output a command prints, matched on the real command text. */
function outputOf(cmd: string, job: CiJob, stack: Stack | undefined, present: Presence, branch: Branch): LogLine[] {
  const c = cmd.trim();
  if (c.startsWith('echo "Environment')) return [L(`Environment ${job.tfEnv}, Proxmox token (ID hidden in this showcase)`)];
  if (c.includes('STATE_NAME=') && stack) return [L(`Stack ${stack.path}, expected state ${stack.stateName}`)];
  if (c.startsWith('terraform init') && stack) return initLines(stack);
  if (c === 'terraform validate') return [L('Success! The configuration is valid.', 'ok')];
  if (c.includes('terraform plan') && stack) {
    const out = planLines(stack, present, true);
    if (planCounts(stack, present).add + planCounts(stack, present).imp > 0) {
      out.push(L(''), L('Saved the plan to: plan.cache'));
    }
    return out;
  }
  if (c.startsWith('terraform apply') && stack) {
    // The last apply of this stack: everything after its `terraform apply` line, from an empty state.
    const lines = applyTimeline([stack], () => false).events.flatMap((e) => (e.line ? [e.line] : []));
    return lines.slice(lines.findIndex((l) => l.text.startsWith('$ terraform apply')) + 1);
  }
  if (c.startsWith('tflint --version') || c === 'gitleaks version') return [L('(version output trimmed in this simulation)', 'muted')];
  if (c.startsWith('gitleaks git')) return [L('INF scanning git history'), L('INF no leaks found', 'ok')];
  if (c.includes('plan-summary/*.json')) return summaryTable(branch, present);
  return [];
}

function summaryTable(branch: Branch, present: Presence): LogLine[] {
  const stacks = ci.jobs.filter((j) => j.stage === 'plan' && j.when[branch]).map(stackOf).filter((s): s is Stack => !!s)
    .sort((a, b) => a.stateName.localeCompare(b.stateName));
  const row = (cols: (string | number)[]) =>
    `${String(cols[0]).padEnd(16)} ${String(cols[1]).padEnd(11)} ${String(cols[2]).padStart(4)} ${String(cols[3]).padStart(7)} ${String(cols[4]).padStart(8)} ${String(cols[5]).padStart(8)} ${String(cols[6]).padStart(7)}`;
  const out = [L(row(['STACK', 'RESULT', 'ADD', 'CHANGE', 'DESTROY', 'REPLACE', 'FORGET']), 'head')];
  for (const s of stacks) {
    const c = planCounts(s, present);
    const changes = c.add + c.imp;
    out.push(L(row([s.id, changes ? 'CHANGES' : 'no changes', c.add, 0, 0, 0, 0]), changes ? 'add' : 'plain'));
  }
  out.push(L(''), L('FORGET = a removed block (read the log). A stack missing here had no plan job in this pipeline.'));
  return out;
}

export function jobLog(job: CiJob, branch: Branch, status: JobStatus, present: Presence): LogLine[] {
  if (status === 'manual') {
    return [
      L(`${job.name} is a manual job.`, 'head'),
      L(''),
      L('Applies never run on their own: someone presses Run after reading the plan.'),
      L('Press Run (or Run apply at the top) to play it in this simulation.', 'muted'),
    ];
  }
  const stack = stackOf(job);
  const out = runnerHeader(branch);
  const commands = [...job.beforeScript, ...job.script];
  for (const cmd of commands) {
    const multi = cmd.trim().includes('\n');
    out.push(L(`$ ${firstLine(cmd)}${multi ? ' # collapsed multi-line command' : ''}`, 'cmd'));
    out.push(...outputOf(cmd, job, stack, present, branch));
  }
  if (job.stage === 'plan') {
    out.push(L('Running after_script', 'head'), L(`$ rm -f "\${CI_PROJECT_DIR}/\${TF_ROOT}/plan.cache"`, 'cmd'));
    out.push(L('Uploading artifacts for successful job', 'head'), L('plan-summary/: found 1 matching artifact files and directories'));
  }
  out.push(L('Cleaning up project directory and file based variables', 'head'), L(''), L('Job succeeded', 'ok'));
  return out;
}
