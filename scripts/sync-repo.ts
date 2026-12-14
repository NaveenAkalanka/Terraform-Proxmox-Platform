/**
 * sync-repo.ts: run by hand with `npm run sync`, never by the build.
 *
 * Copies the infrastructure code shown in the app from the other branches of this
 * repository (main, module-lxc, module-vm) into src/demo-repo/.
 *
 * - Fetches the branches from origin, then reads them with git. It never reads
 *   folders outside this repository, and unpushed commits are not picked up.
 * - Stops before changing anything if a branch or an expected file is missing.
 * - Only infrastructure code, CI and READMEs: no docs, runbooks or scripts.
 *   Stack lock files are copied too, only so the simulated logs can name the exact provider
 *   version; they are not shown in the app.
 * - Refuses to copy anything that looks unsafe (state, .env, keys, tokens).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEST = path.join(ROOT, 'src', 'demo-repo');

interface RepoSpec {
  /** Folder name in src/demo-repo/. */
  name: string;
  branch: string;
  /** Branch paths that must exist, so a renamed file fails loudly instead of vanishing from the app. */
  required: string[];
  /** Branch path -> path in the app, or null to leave the file out. */
  target: (rel: string) => string | null;
}

const moduleFile = (rel: string): string | null =>
  rel === '.gitlab-ci.yml' || rel === 'README.md' || (!rel.includes('/') && rel.endsWith('.tf')) ? rel : null;

const MODULE_REQUIRED = ['.gitlab-ci.yml', 'README.md', 'main.tf', 'variables.tf'];
const CI_TEMPLATE = 'Documentation/Templates/module-repo.gitlab-ci.template';

const REPOS: RepoSpec[] = [
  {
    name: 'pve-01',
    branch: 'main',
    required: ['.gitlab-ci.yml', 'PLATFORM.md', CI_TEMPLATE],
    target: (rel) => {
      // On main, README.md is the landing page of the whole project; the platform's own README is PLATFORM.md.
      if (rel === 'PLATFORM.md') return 'README.md';
      if (rel === '.gitlab-ci.yml' || rel === CI_TEMPLATE) return rel;
      return rel.startsWith('environments/') && (rel.endsWith('.tf') || rel.endsWith('/.terraform.lock.hcl')) ? rel : null;
    },
  },
  { name: 'terraform-proxmox-lxc', branch: 'module-lxc', required: MODULE_REQUIRED, target: moduleFile },
  { name: 'terraform-proxmox-vm', branch: 'module-vm', required: MODULE_REQUIRED, target: moduleFile },
];

/** Never copy from a branch that contains these. */
const FORBIDDEN_FILE = [/\.tfstate/i, /\.tfplan$/i, /^\.env(?!.*\.example$)/i, /\.pem$/i, /\.key$/i, /^id_(rsa|ed25519|ecdsa)/i];
const FORBIDDEN_CONTENT: [string, RegExp][] = [
  ['private key', /BEGIN [A-Z ]*PRIVATE KEY/],
  ['GitLab token', /\b(glpat|gldt|glrt)-[A-Za-z0-9_-]{10,}/],
  ['GitHub token', /\b(ghp_|github_pat_)[A-Za-z0-9_]{10,}/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  // Proxmox token secrets: only the all-zero dummy is allowed
  ['Proxmox token secret', /![\w-]+=(?!00000000-0000-0000-0000-000000000000)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i],
];

function git(...args: string[]): string {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const { stderr, message } = e as { stderr?: string; message: string };
    throw new Error(`git ${args[0]} failed: ${stderr?.trim() || message}`);
  }
}

/** Fetches the source branches and returns the commit each one points at. */
function fetchBranches(): Map<string, string> {
  const branches = REPOS.map((r) => r.branch);
  const refs = branches.map((b) => `refs/heads/${b}`);
  const onOrigin = new Set(
    git('ls-remote', 'origin', ...refs).split('\n').filter(Boolean).map((line) => line.split('\t')[1]),
  );
  const missing = branches.filter((b) => !onOrigin.has(`refs/heads/${b}`));
  if (missing.length > 0) throw new Error(`branch not found on origin: ${missing.join(', ')}.`);

  // Explicit refspecs, so this also works in a single-branch clone.
  git('fetch', '--no-tags', 'origin', ...branches.map((b) => `+refs/heads/${b}:refs/remotes/origin/${b}`));
  return new Map(branches.map((b) => [b, git('rev-parse', '--verify', `refs/remotes/origin/${b}^{commit}`).trim()]));
}

let writing = false;

function main(): void {
  const commits = fetchBranches();

  // Collect and check everything first, write only if all of it is safe.
  const plan: { repo: string; rel: string; content: string }[] = [];
  for (const repo of REPOS) {
    const commit = commits.get(repo.branch)!;
    const files = git('ls-tree', '-r', '-z', '--full-tree', '--name-only', commit).split('\0').filter(Boolean);

    const absent = repo.required.filter((f) => !files.includes(f));
    if (absent.length > 0) throw new Error(`expected files not found on branch ${repo.branch}: ${absent.join(', ')}.`);

    for (const file of files) {
      const parts = file.split('/');
      if (parts.includes('.terraform') || FORBIDDEN_FILE.some((re) => re.test(parts[parts.length - 1]))) {
        throw new Error(`unsafe file on branch ${repo.branch}: ${file}.`);
      }
      const rel = repo.target(file);
      if (rel === null) continue;
      const content = git('show', `${commit}:${file}`).replace(/\r\n/g, '\n');
      for (const [label, re] of FORBIDDEN_CONTENT) {
        if (re.test(content)) throw new Error(`${label} pattern found in ${repo.branch}:${file}.`);
      }
      plan.push({ repo: repo.name, rel, content });
    }
  }

  writing = true;
  fs.rmSync(DEST, { recursive: true, force: true });
  for (const { repo, rel, content } of plan) {
    const target = path.join(DEST, repo, ...rel.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }

  for (const r of REPOS) {
    const count = plan.filter((p) => p.repo === r.name).length;
    console.log(`sync-repo: ${r.name}: ${count} files from origin/${r.branch} (${commits.get(r.branch)!.slice(0, 7)})`);
  }
}

try {
  main();
} catch (e) {
  console.error(`sync-repo: ${(e as Error).message}`);
  console.error(writing ? 'src/demo-repo/ may be incomplete: fix the problem and run npm run sync again.' : 'Nothing was changed.');
  process.exit(1);
}
