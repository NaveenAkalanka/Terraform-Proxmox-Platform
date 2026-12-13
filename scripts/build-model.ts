/**
 * build-model.ts
 *
 * Parses the synced .tf files in src/demo-repo/ with a real HCL parser
 * (@cdktf/hcl2json) and writes:
 *   src/model/infra.generated.json  machines, pools, fallbacks
 *   src/model/files.generated.json  every synced file (path, language, content) for the code viewer
 *
 * Values come from the parsed HCL only. Line ranges come from scripts/lib/hcl-blocks.ts.
 * When a value is not set in the stack, the module's own variable default is used
 * (read by parsing the module's variables.tf). Anything that still can't be derived
 * gets a clearly marked fallback, listed in the output.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@cdktf/hcl2json';
import { findBlock } from './lib/hcl-blocks.ts';
import { buildCi } from './lib/ci.ts';
import type {
  BuildMode, Derived, Env, FileLang, InfraModel, Machine, MachineType, PlannedResource, Pool, RepoFile, Stack,
} from '../src/model/types.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.join(ROOT, 'src', 'demo-repo');
const OUT_DIR = path.join(ROOT, 'src', 'model');
const ENV_DIRS: Env[] = ['dev', 'staging', 'prod', 'mgmt'];
const ENV_TAGS = ['dev', 'stage', 'prod', 'mgmt'];

type Json = Record<string, any>;

// ---------------------------------------------------------------- helpers

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : [full];
  });
}
const rel = (full: string) => path.relative(REPO, full).split(path.sep).join('/');

async function parseFile(file: string): Promise<Json> {
  return parse(file, fs.readFileSync(file, 'utf8'));
}

/** hcl2json wraps blocks in arrays; take the single item. */
const one = <T = Json>(v: any): T => (Array.isArray(v) ? v[0] : v);

const isExpr = (v: unknown): v is string => typeof v === 'string' && /^\$\{[\s\S]*\}$/.test(v);
const exprBody = (v: string) => v.slice(2, -1).trim();

interface StackCtx {
  env: Env;
  stack: 'lxc' | 'vms';
  locals: Json;
  /** proxmox_download_file / proxmox_virtual_environment_file resources, by type then name */
  resources: Json;
}

interface ResolveCtx extends StackCtx {
  eachKey?: string;
  eachValue?: Json;
}

/** Resolve the small set of expressions the stacks use. Returns undefined for unknowns (e.g. var.*). */
function resolve(v: unknown, ctx: ResolveCtx): unknown {
  if (!isExpr(v)) return v;
  const e = exprBody(v);
  let m: RegExpMatchArray | null;
  if (e === 'each.key') return ctx.eachKey;
  if ((m = e.match(/^each\.value\.(\w+)$/))) return ctx.eachValue?.[m[1]];
  if ((m = e.match(/^local\.(\w+)$/))) return ctx.locals[m[1]];
  if ((m = e.match(/^proxmox_download_file\.(\w+)\.id$/))) {
    const r = one(ctx.resources.proxmox_download_file?.[m[1]]);
    if (!r) return undefined;
    const fileName = r.file_name ?? String(r.url).split('/').pop();
    return `${r.datastore_id ?? 'local'}:${r.content_type ?? 'import'}/${fileName}`;
  }
  if ((m = e.match(/^proxmox_virtual_environment_file\.(\w+)\.id$/))) {
    const r = one(ctx.resources.proxmox_virtual_environment_file?.[m[1]]);
    if (!r) return undefined;
    return `${r.datastore_id ?? 'local'}:${r.content_type ?? 'snippets'}/${one(r.source_raw).file_name}`;
  }
  return undefined; // var.* (secrets), data sources, functions: not resolved on purpose
}

function prettyImage(id: string): string {
  const f = id.split('/').pop() ?? id;
  let m: RegExpMatchArray | null;
  if ((m = f.match(/^ubuntu-(\d+\.\d+)-standard/))) return `Ubuntu ${m[1]}`;
  if ((m = f.match(/^alpine-(\d+\.\d+)/))) return `Alpine ${m[1]}`;
  if ((m = f.match(/^debian-(\d+)/))) return `Debian ${m[1]}`;
  if (/^ubuntu-noble/.test(f)) return 'Ubuntu 24.04 (Noble)';
  if ((m = f.match(/^Rocky-\d+-GenericCloud-Base-([\d.]+?)-/))) return `Rocky Linux ${m[1]}`;
  return f;
}

// ---------------------------------------------------------------- module defaults

async function moduleDefaults(dir: string): Promise<Json> {
  const vars = (await parseFile(path.join(REPO, dir, 'variables.tf'))).variable as Json;
  const out: Json = {};
  for (const [name, decl] of Object.entries(vars)) {
    const d = one(decl);
    if ('default' in d) out[name] = d.default;
  }
  return out;
}


// ---------------------------------------------------------------- stacks (for simulated plan/apply logs)

const MODULE_RESOURCES: Record<MachineType, (firewall: boolean) => string[]> = {
  // From terraform-proxmox-lxc/main.tf: the container, plus firewall rules + options when firewall_enabled (count = 1)
  LXC: (fw) => ['proxmox_virtual_environment_container.this', ...(fw ? ['proxmox_virtual_environment_firewall_rules.this[0]', 'proxmox_virtual_environment_firewall_options.this[0]'] : [])],
  // From terraform-proxmox-vm/main.tf: one VM
  VM: () => ['proxmox_virtual_environment_vm.this'],
};

function literalAttrs(block: Json): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(block)) {
    if (['for_each', 'count', 'depends_on', 'lifecycle', 'provider'].includes(k)) continue;
    if (typeof v === 'string' && !v.includes('${') && !v.includes('\n') && v.length <= 90) out.push([k, JSON.stringify(v)]);
    else if (typeof v === 'number' || typeof v === 'boolean') out.push([k, String(v)]);
    if (out.length >= 6) break;
  }
  return out;
}

async function buildStacks(machines: Machine[]): Promise<Stack[]> {
  const stacks: Stack[] = [];
  for (const env of ENV_DIRS) {
    const envDir = path.join(REPO, 'pve-01', 'environments', env);
    for (const stackName of fs.readdirSync(envDir).sort()) {
      const dir = path.join(envDir, stackName);
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.tf')).sort();
      const parsed = await Promise.all(files.map((f) => parseFile(path.join(dir, f))));
      const locals: Json = {};
      for (const j of parsed) for (const l of j.locals ?? []) Object.assign(locals, l);

      const imports = new Set<string>();
      for (const j of parsed) for (const imp of j.import ?? []) imports.add(String(imp.to).replace(/^\$\{|\}$/g, ''));

      // Instance keys of each top-level resource (for for_each over a local map or another resource)
      const keysOf = new Map<string, (string | null)[]>();
      const resolveKeys = (block: Json): (string | null)[] => {
        if ('for_each' in block && isExpr(block.for_each)) {
          const e = exprBody(block.for_each);
          let m: RegExpMatchArray | null;
          if ((m = e.match(/^local\.(\w+)$/)) && locals[m[1]] && typeof locals[m[1]] === 'object') return Object.keys(locals[m[1]]);
          if ((m = e.match(/^([a-z0-9_]+\.[a-z0-9_]+)$/)) && keysOf.has(m[1])) return keysOf.get(m[1])!;
          throw new Error(`${env}/${stackName}: cannot expand for_each ${block.for_each}`);
        }
        if (typeof block.count === 'number') return Array.from({ length: block.count }, (_, i) => String(i));
        return [null];
      };

      // Resolve instance keys first, repeating until references between resources settle
      // (a for_each over another resource may sit in a file read earlier).
      const decls = parsed.flatMap((j) => Object.entries((j.resource ?? {}) as Json)
        .flatMap(([type, byName]) => Object.entries(byName as Json).map(([name, d]) => ({ id: `${type}.${name}`, block: one(d) }))));
      for (let pass = 0; pass < decls.length + 1 && keysOf.size < decls.length; pass++) {
        for (const d of decls) {
          if (keysOf.has(d.id)) continue;
          try { keysOf.set(d.id, resolveKeys(d.block)); } catch { /* retry next pass */ }
        }
      }

      const resources: PlannedResource[] = [];
      const dataSources: string[] = [];
      const modules: Stack['modules'] = [];
      const outputs: string[] = [];
      for (const j of parsed) {
        for (const [type, byName] of Object.entries((j.data ?? {}) as Json)) for (const name of Object.keys(byName)) dataSources.push(`data.${type}.${name}`);
        for (const name of Object.keys(j.output ?? {})) outputs.push(name);
        for (const [type, byName] of Object.entries((j.resource ?? {}) as Json)) {
          for (const [name, decl] of Object.entries(byName as Json)) {
            const block = one(decl);
            const keys = keysOf.get(`${type}.${name}`) ?? resolveKeys(block);
            const machine = machines.find((m) => m.env === env && m.source.address === `${type}.${name}`);
            for (const k of keys) {
              const address = `${type}.${name}${k === null ? '' : /^\d+$/.test(k) ? `[${k}]` : `["${k}"]`}`;
              resources.push({ address, type, attrs: literalAttrs(block), ...(machine ? { machineId: machine.id } : {}), ...(imports.has(address) ? { imported: true } : {}) });
            }
          }
        }
        for (const [label, decl] of Object.entries((j.module ?? {}) as Json)) {
          const block = one(decl);
          modules.push({ name: label, source: String(block.source), version: String(block.version) });
          for (const m of machines.filter((x) => x.env === env && x.stack === stackName && x.source.blockLabel === label)) {
            for (const inner of MODULE_RESOURCES[m.type](m.guestFirewall)) {
              resources.push({ address: `${m.source.address}.${inner}`, type: inner.split('.')[0], attrs: [], ...(inner.includes('container.this') || inner.includes('_vm.this') ? { machineId: m.id } : {}) });
            }
          }
        }
      }
      stacks.push({ id: `${env}/${stackName}`, env, path: `environments/${env}/${stackName}`, stateName: `${env}-${stackName}`, resources, dataSources, modules, outputs });
    }
  }
  return stacks;
}

function providerVersion(): string {
  const versions = new Set<string>();
  for (const f of walk(path.join(REPO, 'pve-01', 'environments')).filter((x) => x.endsWith('.terraform.lock.hcl'))) {
    const m = fs.readFileSync(f, 'utf8').match(/provider "registry\.terraform\.io\/bpg\/proxmox" \{\s*version\s*=\s*"([^"]+)"/);
    if (m) versions.add(m[1]);
  }
  if (versions.size !== 1) throw new Error(`expected one bpg/proxmox version across lock files, found: ${[...versions].join(', ') || 'none'}`);
  return [...versions][0];
}

// ---------------------------------------------------------------- main

const fallbacks: InfraModel['fallbacks'] = [];

function derive<T>(machineName: string, field: string, block: Json, key: string, defaults: Json, ctx: ResolveCtx,
  transform: (v: any) => T = (v) => v): Derived<T> {
  if (key in block) {
    const v = resolve(block[key], ctx);
    if (v !== undefined) return { value: transform(v), from: 'code' };
  }
  if (key in defaults && defaults[key] !== null) return { value: transform(defaults[key]), from: 'module-default', note: `module default for ${key}` };
  throw new Error(`${machineName}: cannot derive ${field} (${key})`);
}

function fallback<T>(machine: string, field: string, value: T, note: string): Derived<T> {
  fallbacks.push({ machine, field, note });
  return { value, from: 'fallback', note };
}

async function main(): Promise<void> {
  if (!fs.existsSync(REPO)) throw new Error('src/demo-repo/ is missing: run npm run sync first');

  const lxcDefaults = await moduleDefaults('terraform-proxmox-lxc');
  const vmDefaults = await moduleDefaults('terraform-proxmox-vm');

  const machines: Machine[] = [];
  let node = '';

  for (const env of ENV_DIRS) {
    for (const stack of ['lxc', 'vms'] as const) {
      const dir = path.join(REPO, 'pve-01', 'environments', env, stack);
      if (!fs.existsSync(dir)) continue;
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.tf')).sort();
      const parsed = await Promise.all(files.map(async (f) => ({ file: f, json: await parseFile(path.join(dir, f)) })));

      // stack-wide context: locals and helper resources from every file
      const ctx: StackCtx = { env, stack, locals: {}, resources: {} };
      for (const { json } of parsed) {
        for (const l of json.locals ?? []) Object.assign(ctx.locals, l);
        for (const [type, byName] of Object.entries((json.resource ?? {}) as Json)) {
          ctx.resources[type] = { ...(ctx.resources[type] ?? {}), ...(byName as Json) };
        }
      }

      for (const { file, json } of parsed) {
        const filePath = `pve-01/environments/${env}/${stack}/${file}`;
        const src = fs.readFileSync(path.join(dir, file), 'utf8');

        // ---- module calls
        for (const [label, decl] of Object.entries((json.module ?? {}) as Json)) {
          const block = one(decl);
          const source = String(block.source);
          const type: MachineType = source.includes('/lxc/') ? 'LXC' : 'VM';
          const range = findBlock(src, ['module', label]);
          if (!range) throw new Error(`block module.${label} not found in ${filePath}`);

          const instances: { key?: string; value?: Json }[] = [];
          if ('for_each' in block) {
            const map = resolve(block.for_each, ctx);
            if (!map || typeof map !== 'object') throw new Error(`${filePath}: cannot expand for_each of module.${label}`);
            for (const [k, v] of Object.entries(map as Json)) instances.push({ key: k, value: v as Json });
          } else instances.push({});

          for (const inst of instances) {
            const rctx: ResolveCtx = { ...ctx, eachKey: inst.key, eachValue: inst.value };
            const defaults = type === 'LXC' ? lxcDefaults : vmDefaults;
            const nameKey = type === 'LXC' ? 'hostname' : 'vm_name';
            const name = String(resolve(block[nameKey], rctx));
            const vmid = Number(resolve(block[type === 'LXC' ? 'container_id' : 'vm_id'], rctx));
            if (!name || name === 'undefined' || !Number.isFinite(vmid)) throw new Error(`${filePath}: name/vmid not derivable for module.${label}`);
            const tags = (resolve(block.tags, rctx) as string[]) ?? [];
            const pool = tags.find((t) => ENV_TAGS.includes(t));
            if (!pool) throw new Error(`${name}: no environment tag`);
            node ||= String(defaults.node_name);

            let os: Derived<string>;
            let ip: Derived<string>;
            let buildMode: BuildMode;
            let image: string | undefined;

            if (type === 'LXC') {
              const tpl = derive(name, 'os', block, 'template_file_id', defaults, rctx, String);
              image = tpl.value;
              os = { ...tpl, value: prettyImage(tpl.value) };
              ip = derive(name, 'ip', block, 'ip_address', defaults, rctx, String);
              buildMode = 'lxc-template';
            } else {
              const direct = resolve(block.direct_image_enabled, rctx) === true;
              const cloudInit = resolve(block.cloud_init_enabled, rctx) === true;
              if (direct) {
                image = String(resolve(block.direct_image_id, rctx));
                os = { value: prettyImage(image), from: 'code' };
                buildMode = block.cloud_init_user_data_file_id ? 'direct-image+user-data'
                  : block.cloud_init_vendor_data_file_id ? 'direct-image+vendor-data' : 'direct-image';
              } else {
                const tplName = ctx.locals.alpine_template_name as string | undefined;
                os = fallback(name, 'os', tplName ? `${prettyImage(tplName)} (clone)` : 'Template clone',
                  `cloned from the template looked up by name${tplName ? ` ("${tplName}")` : ''}; OS taken from the template name`);
                buildMode = cloudInit ? 'clone+cloud-init' : 'clone';
              }
              ip = cloudInit
                ? derive(name, 'ip', block, 'cloud_init_ipv4_address', defaults, rctx, String)
                : fallback(name, 'ip', 'set in guest', 'no cloud-init: the address is configured inside the guest, not in Terraform');
            }

            machines.push({
              id: `${env}/${stack}/${label}${inst.key ? `/${inst.key}` : ''}`,
              env, pool, stack, type, name, vmid,
              cores: derive(name, 'cores', block, 'cpu_cores', defaults, rctx, Number),
              memoryMb: derive(name, 'memory', block, 'memory_mb', defaults, rctx, Number),
              diskGb: derive(name, 'disk', block, 'disk_size_gb', defaults, rctx, Number),
              ip, os, buildMode, image,
              tags,
              protection: type === 'LXC' ? Boolean(resolve(block.protection, rctx) ?? defaults.protection) : false,
              onBoot: derive(name, 'onBoot', block, 'on_boot', defaults, rctx, Boolean),
              started: type === 'LXC'
                ? { value: true, from: 'module-default', note: 'the LXC module sets started = true' }
                : { value: true, from: 'module-default', note: 'the VM module leaves started unset: the provider default is true' },
              guestFirewall: type === 'LXC' ? Boolean(resolve(block.firewall_enabled, rctx) ?? defaults.firewall_enabled) : false,
              description: (resolve(block.description, rctx) as string | undefined) ?? undefined,
              module: { source, version: String(block.version) },
              source: {
                file: filePath, startLine: range.startLine, endLine: range.endLine,
                address: `module.${label}${inst.key ? `["${inst.key}"]` : ''}`,
                blockLabel: label, forEachKey: inst.key,
              },
            });
          }
        }

        // ---- raw resources (hand-built machines imported into Terraform)
        for (const rtype of ['proxmox_virtual_environment_vm', 'proxmox_virtual_environment_container']) {
          for (const [label, decl] of Object.entries((json.resource?.[rtype] ?? {}) as Json)) {
            const r = one(decl);
            const range = findBlock(src, ['resource', rtype, label]);
            if (!range) throw new Error(`block ${rtype}.${label} not found in ${filePath}`);
            const type: MachineType = rtype.endsWith('_vm') ? 'VM' : 'LXC';
            const name = String(r.name ?? one(r.initialization)?.hostname);
            const tags: string[] = r.tags ?? [];
            const cpu = one(r.cpu) ?? {};
            const disks: Json[] = r.disk ?? [];
            const ipAddr = one(one(one(r.initialization)?.ip_config)?.ipv4)?.address;
            machines.push({
              id: `${env}/${stack}/${label}`,
              env, pool: tags.find((t) => ENV_TAGS.includes(t)) ?? env, stack, type, name,
              vmid: Number(r.vm_id),
              cores: { value: (cpu.cores ?? 1) * (cpu.sockets ?? 1), from: 'code', note: `${cpu.sockets ?? 1} socket(s) × ${cpu.cores ?? 1} core(s)` },
              memoryMb: { value: Number(one(r.memory)?.dedicated), from: 'code' },
              diskGb: { value: disks.reduce((s, d) => s + Number(d.size ?? 0), 0), from: 'code', note: `${disks.length} disks: ${disks.map((d) => `${d.size} GB on ${d.datastore_id}`).join(', ')}` },
              ip: ipAddr ? { value: String(ipAddr), from: 'code' } : fallback(name, 'ip', 'unknown', 'no ip_config in the resource'),
              os: fallback(name, 'os', `Linux (${one(r.operating_system)?.type ?? 'unknown'})`,
                'hand-built VM: the code only records the OS type, not the distribution'),
              buildMode: 'imported',
              tags,
              protection: Boolean(r.protection),
              onBoot: { value: Boolean(r.on_boot), from: 'code' },
              started: { value: r.started !== false, from: 'code' },
              guestFirewall: false,
              description: r.description,
              source: {
                file: filePath, startLine: range.startLine, endLine: range.endLine,
                address: `${rtype}.${label}`, blockLabel: `${rtype}.${label}`,
              },
            });
          }
        }
      }
    }
  }

  // ---- pools: from mgmt/vms/_pools.tf (local.pools map: id => comment)
  const poolsJson = await parseFile(path.join(REPO, 'pve-01/environments/mgmt/vms/_pools.tf'));
  const poolMap = Object.assign({}, ...(poolsJson.locals ?? [])).pools as Record<string, string>;
  if (!poolMap) throw new Error('local.pools not found in mgmt/vms/_pools.tf');
  const envOfPool = (p: string): Env => (p === 'stage' ? 'staging' : (p as Env));
  const pools: Pool[] = Object.entries(poolMap).map(([id, comment]) => ({ id, env: envOfPool(id), comment }));

  // ---- sanity checks
  const ids = new Map<number, string>();
  for (const m of machines) {
    if (ids.has(m.vmid)) throw new Error(`duplicate VMID ${m.vmid}: ${ids.get(m.vmid)} and ${m.name}`);
    ids.set(m.vmid, m.name);
    if (!pools.some((p) => p.id === m.pool)) throw new Error(`${m.name}: pool ${m.pool} not defined in _pools.tf`);
  }

  const stacks = await buildStacks(machines);
  for (const m of machines) {
    if (!stacks.some((s) => s.resources.some((r) => r.machineId === m.id))) throw new Error(`${m.name}: no planned resource`);
  }
  const model: InfraModel = { node, providerVersion: providerVersion(), pools, machines, stacks, fallbacks };

  // ---- files for the code viewer
  const langOf = (p: string): FileLang => (p.endsWith('.md') ? 'markdown' : p.endsWith('.tf') ? 'hcl' : 'yaml');
  // Lock files are synced only for the provider version; they are not shown in the app.
  const repoFiles: RepoFile[] = walk(REPO).map(rel).filter((p) => !p.endsWith('.terraform.lock.hcl')).sort().map((p) => {
    const envMatch = p.match(/^pve-01\/environments\/(dev|staging|prod|mgmt)\//);
    return { path: p, lang: langOf(p), content: fs.readFileSync(path.join(REPO, p), 'utf8'), ...(envMatch ? { env: envMatch[1] as Env } : {}) };
  });

  fs.writeFileSync(path.join(OUT_DIR, 'infra.generated.json'), JSON.stringify(model, null, 2) + '\n');
  fs.writeFileSync(path.join(OUT_DIR, 'files.generated.json'), JSON.stringify(repoFiles) + '\n');
  const ci = buildCi(path.join(REPO, 'pve-01', '.gitlab-ci.yml'), 'pve-01/.gitlab-ci.yml');
  fs.writeFileSync(path.join(OUT_DIR, 'ci.generated.json'), JSON.stringify(ci, null, 2) + '\n');
  console.log(`build-model: ${stacks.length} stacks, ${stacks.reduce((s, x) => s + x.resources.length, 0)} planned resources; CI: ${ci.stages.length} stages, ${ci.jobs.length} jobs`);

  const byEnv = ENV_DIRS.map((e) => `${e}: ${machines.filter((m) => m.env === e).length}`).join(', ');
  console.log(`build-model: ${machines.length} machines (${byEnv}), ${pools.length} pools, ${repoFiles.length} files`);
  console.log(`build-model: ${fallbacks.length} fallback value(s):`);
  for (const f of fallbacks) console.log(`  - ${f.machine}.${f.field}: ${f.note}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
