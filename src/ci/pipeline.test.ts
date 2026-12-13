import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ci, pipelineFor, stackOf, jobLog } from './pipeline';
import { infra, machines } from '../model/infra';
import { applyTimeline, planLines } from '../sim/terraformLog';

const CI_FILE = path.resolve(__dirname, '..', 'demo-repo', ci.file);

describe('CI model', () => {
  const lines = fs.readFileSync(CI_FILE, 'utf8').split('\n');

  it('points every job at its own line in .gitlab-ci.yml', () => {
    for (const j of ci.jobs) expect(lines[j.line - 1], j.name).toBe(`${j.name}:`);
  });

  it('maps every plan/apply job to a real stack folder', () => {
    for (const j of ci.jobs.filter((x) => x.tfRoot)) expect(stackOf(j), j.name).toBeDefined();
  });

  it('runs applies manually and only on their own branch', () => {
    for (const j of ci.jobs.filter((x) => x.stage === 'apply')) {
      const branches = Object.keys(j.when);
      expect(branches.length, j.name).toBe(1);
      expect(Object.values(j.when)[0], j.name).toBe('manual');
    }
  });

  it('has a pipeline on every deploy branch', () => {
    for (const b of ['main', 'staging', 'prod'] as const) expect(pipelineFor(b).length).toBeGreaterThan(0);
  });

  it('writes job logs from the real commands', () => {
    const plan = ci.jobs.find((j) => j.name === 'plan-dev-lxc')!;
    const log = jobLog(plan, 'main', 'passed', () => true).map((l) => l.text);
    expect(log).toContain('$ terraform init -reconfigure # CI always starts from a clean folder'.split(' #')[0]);
    expect(log).toContain('No changes. Your infrastructure matches the configuration.');
  });
});

describe('simulated terraform', () => {
  it('plans every resource of a stack when it is empty', () => {
    for (const s of infra.stacks) {
      const text = planLines(s, () => false, false).map((l) => l.text).join('\n');
      for (const r of s.resources) expect(text, r.address).toContain(r.address);
    }
  });

  it('creates every resource exactly once and every machine ends present', () => {
    const { events } = applyTimeline(infra.stacks, () => false);
    const created = events.filter((e) => e.state === 'created').map((e) => e.address);
    const all = infra.stacks.flatMap((s) => s.resources.map((r) => r.address));
    expect(created.sort()).toEqual([...all].sort());
    const machineAddresses = new Set(infra.stacks.flatMap((s) => s.resources.filter((r) => r.machineId).map((r) => r.machineId)));
    for (const m of machines) expect(machineAddresses.has(m.id), m.name).toBe(true);
  });
});
