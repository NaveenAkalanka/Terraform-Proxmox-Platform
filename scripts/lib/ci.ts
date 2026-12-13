/**
 * Reads .gitlab-ci.yml with a YAML parser and resolves what the pipeline view needs:
 * stages, jobs (with `extends` merged like GitLab does), their scripts, and how each
 * job runs in a push pipeline on main / staging / prod, by evaluating its real `rules:`.
 */
import fs from 'node:fs';
import { parseDocument } from 'yaml';
import type { Branch, CiJob, CiModel } from '../../src/model/types.ts';

type Json = Record<string, any>;
const BRANCHES: Branch[] = ['main', 'staging', 'prod'];

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** GitLab `extends`: hashes merge deeply, everything else is replaced. */
function deepMerge(a: Json, b: Json): Json {
  const out: Json = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : v;
  return out;
}

/**
 * Evaluate a rules `if:` for a push pipeline on `branch`. Supports exactly the forms used
 * in this file; anything else throws so a new rule can't be silently misread.
 */
function evalIf(cond: string, branch: Branch): boolean {
  let e = cond
    .replace(/\$CI_COMMIT_BRANCH\s*==\s*"([^"]+)"/g, (_, b) => String(b === branch))
    .replace(/\$CI_PIPELINE_SOURCE\s*==\s*"([^"]+)"/g, (_, s) => String(s === 'push'))
    .replace(/\$CI_MERGE_REQUEST_TARGET_BRANCH_NAME\s*==\s*"[^"]+"/g, 'false')
    .replace(/\$CI_COMMIT_BRANCH/g, 'true');
  e = e.replace(/\s+/g, ' ').trim();
  if (!/^[truefals&|() ]+$/.test(e)) throw new Error(`ci: unsupported rule condition: ${cond}`);
  // Only true/false/&&/||/() remain: safe to evaluate.
  return Boolean(new Function(`return (${e});`)());
}

function whenOn(rules: Json[] | undefined, branch: Branch): CiJob['when'][Branch] | undefined {
  if (!rules) return 'on_success';
  for (const r of rules) {
    if (r.if === undefined || evalIf(String(r.if), branch)) {
      const w = r.when ?? 'on_success';
      return w === 'never' ? undefined : w;
    }
  }
  return undefined;
}

const lines = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []);

export function buildCi(file: string, displayPath: string): CiModel {
  const src = fs.readFileSync(file, 'utf8');
  const doc = parseDocument(src);
  if (doc.errors.length) throw new Error(`ci: ${doc.errors[0].message}`);
  const y = doc.toJS() as Json;

  const resolve = (name: string, seen: string[] = []): Json => {
    if (seen.includes(name)) throw new Error(`ci: extends loop at ${name}`);
    const own = y[name];
    if (!isObj(own)) throw new Error(`ci: unknown job or template ${name}`);
    let base: Json = {};
    for (const parent of lines(own.extends)) base = deepMerge(base, resolve(parent, [...seen, name]));
    const { extends: _ignored, ...rest } = own;
    return deepMerge(base, rest);
  };

  const reserved = new Set(['default', 'variables', 'workflow', 'stages', 'include', 'image', 'services', 'cache', 'before_script', 'after_script']);
  const srcLines = src.split('\n');
  const jobs: CiJob[] = [];
  for (const name of Object.keys(y)) {
    if (reserved.has(name) || name.startsWith('.')) continue;
    const j = resolve(name);
    const when: CiJob['when'] = {};
    for (const b of BRANCHES) {
      const w = whenOn(j.rules, b);
      if (w) when[b] = w;
    }
    jobs.push({
      name,
      stage: String(j.stage ?? 'test'),
      line: srcLines.findIndex((l) => l.startsWith(`${name}:`)) + 1,
      extends: lines(y[name].extends),
      ...(j.variables?.TF_ROOT ? { tfRoot: String(j.variables.TF_ROOT) } : {}),
      ...(j.variables?.TF_ENV ? { tfEnv: String(j.variables.TF_ENV) } : {}),
      when,
      beforeScript: lines(j.before_script),
      script: lines(j.script),
    });
  }

  return { file: displayPath, stages: lines(y.stages), runnerTag: lines(y.default?.tags)[0] ?? '', jobs };
}
