/**
 * sync-repo.ts
 *
 * Copies the infrastructure code shown in the app from the sanitized repo copies
 * (../pve-01, ../terraform-proxmox-lxc, ../terraform-proxmox-vm) into
 * src/demo-repo/, keeping the folder structure.
 *
 * - Read-only on the repo folders.
 * - Only infrastructure code, CI and READMEs: no docs, runbooks or scripts.
 *   Stack lock files are copied too, only so the simulated logs can name the exact provider
 *   version; they are not shown in the app.
 * - Skips (exit 0) when the repo folders are absent, so the committed copy in
 *   src/demo-repo/ still builds on its own (e.g. on Vercel).
 * - Refuses to copy anything that looks unsafe (state, .env, keys, tokens).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_PARENT = path.resolve(ROOT, '..');
const DEST = path.join(ROOT, 'src', 'demo-repo');

interface RepoSpec {
  name: string;
  /** Return true for repo-relative paths (forward slashes) that should be copied. */
  include: (rel: string) => boolean;
}

const REPOS: RepoSpec[] = [
  {
    name: 'pve-01',
    include: (rel) =>
      rel === '.gitlab-ci.yml' ||
      rel === 'README.md' ||
      rel === 'Documentation/Templates/module-repo.gitlab-ci.template' ||
      (rel.startsWith('environments/') && (rel.endsWith('.tf') || rel.endsWith('/.terraform.lock.hcl'))),
  },
  {
    name: 'terraform-proxmox-lxc',
    include: (rel) => rel === '.gitlab-ci.yml' || rel === 'README.md' || (!rel.includes('/') && rel.endsWith('.tf')),
  },
  {
    name: 'terraform-proxmox-vm',
    include: (rel) => rel === '.gitlab-ci.yml' || rel === 'README.md' || (!rel.includes('/') && rel.endsWith('.tf')),
  },
];

/** Never walk into or copy these. */
const FORBIDDEN_DIRS = new Set(['.git', '.terraform', 'node_modules']);
const FORBIDDEN_FILE = [/\.tfstate/i, /\.tfplan$/i, /^\.env(?!.*\.example$)/i, /\.pem$/i, /\.key$/i, /^id_(rsa|ed25519|ecdsa)/i];
const FORBIDDEN_CONTENT: [string, RegExp][] = [
  ['private key', /BEGIN [A-Z ]*PRIVATE KEY/],
  ['GitLab token', /\b(glpat|gldt|glrt)-[A-Za-z0-9_-]{10,}/],
  ['GitHub token', /\b(ghp_|github_pat_)[A-Za-z0-9_]{10,}/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  // Proxmox token secrets: only the all-zero dummy is allowed
  ['Proxmox token secret', /![\w-]+=(?!00000000-0000-0000-0000-000000000000)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i],
];

function walk(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (FORBIDDEN_DIRS.has(entry.name)) {
        if (entry.name !== 'node_modules') throw new Error(`Unsafe folder in repo copy: ${path.relative(SOURCE_PARENT, full)}`);
        continue;
      }
      out.push(...walk(full, base));
    } else {
      if (FORBIDDEN_FILE.some((re) => re.test(entry.name))) {
        throw new Error(`Unsafe file in repo copy: ${path.relative(SOURCE_PARENT, full)}`);
      }
      out.push(path.relative(base, full).split(path.sep).join('/'));
    }
  }
  return out;
}

function main(): void {
  const present = REPOS.filter((r) => fs.existsSync(path.join(SOURCE_PARENT, r.name)));
  if (present.length === 0) {
    console.log('sync-repo: repo folders not found next to this project; keeping the committed src/demo-repo/.');
    return;
  }
  if (present.length !== REPOS.length) {
    const missing = REPOS.filter((r) => !present.includes(r)).map((r) => r.name);
    throw new Error(`sync-repo: some repo folders are missing (${missing.join(', ')}); refusing a partial sync.`);
  }

  // Collect and check everything first, write only if all of it is safe.
  const plan: { repo: string; rel: string; content: string }[] = [];
  for (const repo of REPOS) {
    const repoDir = path.join(SOURCE_PARENT, repo.name);
    for (const rel of walk(repoDir).filter(repo.include).sort()) {
      const content = fs.readFileSync(path.join(repoDir, rel), 'utf8').replace(/\r\n/g, '\n');
      for (const [label, re] of FORBIDDEN_CONTENT) {
        if (re.test(content)) throw new Error(`sync-repo: ${label} pattern found in ${repo.name}/${rel}; aborting.`);
      }
      plan.push({ repo: repo.name, rel, content });
    }
  }

  fs.rmSync(DEST, { recursive: true, force: true });
  for (const { repo, rel, content } of plan) {
    const target = path.join(DEST, repo, ...rel.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }

  const perRepo = REPOS.map((r) => `${r.name}: ${plan.filter((p) => p.repo === r.name).length}`).join(', ');
  console.log(`sync-repo: copied ${plan.length} files (${perRepo}) into src/demo-repo/`);
}

main();
