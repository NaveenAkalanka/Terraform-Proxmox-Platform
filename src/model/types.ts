export type Env = 'dev' | 'staging' | 'prod' | 'mgmt';
export const ENVS: Env[] = ['dev', 'staging', 'prod', 'mgmt'];

export type MachineType = 'VM' | 'LXC';

export type BuildMode =
  | 'lxc-template'
  | 'clone'
  | 'clone+cloud-init'
  | 'direct-image'
  | 'direct-image+vendor-data'
  | 'direct-image+user-data'
  | 'imported';

/**
 * A value read from the code. When it could not be read directly (only a module
 * default, or something Terraform can't know before apply), `fallback` explains
 * why, and the UI marks the value.
 */
export interface Derived<T> {
  value: T;
  /** 'module-default' = taken from the module's variables.tf; otherwise a human-readable reason. */
  from: 'code' | 'module-default' | 'fallback';
  note?: string;
}

export interface SourceRef {
  /** Path inside src/demo-repo, e.g. "pve-01/environments/dev/lxc/Dev-App-01.tf" */
  file: string;
  /** 1-based, inclusive: the whole module/resource block */
  startLine: number;
  endLine: number;
  /** Terraform address, e.g. module.dev-workers["Dev-Worker-01"] */
  address: string;
  /** Block label as written in the file, e.g. "dev-workers" or "proxmox_virtual_environment_vm.import_vm" */
  blockLabel: string;
  /** for_each key, when the machine comes from a map */
  forEachKey?: string;
}

export interface Machine {
  id: string;
  env: Env;
  /** Proxmox pool, picked by the environment tag (staging machines use "stage") */
  pool: string;
  stack: 'lxc' | 'vms';
  type: MachineType;
  name: string;
  vmid: number;
  cores: Derived<number>;
  memoryMb: Derived<number>;
  diskGb: Derived<number>;
  ip: Derived<string>;
  os: Derived<string>;
  buildMode: BuildMode;
  /** Image or template file ID the machine is built from, when known */
  image?: string;
  tags: string[];
  protection: boolean;
  onBoot: Derived<boolean>;
  /** Declared power state after apply (started = true/false) */
  started: Derived<boolean>;
  guestFirewall: boolean;
  description?: string;
  module?: { source: string; version: string };
  source: SourceRef;
}

export interface Pool {
  id: string;
  env: Env;
  comment: string;
}

export type FileLang = 'hcl' | 'yaml' | 'markdown';

export interface RepoFile {
  path: string;
  lang: FileLang;
  content: string;
  /** Environment folder the file belongs to, for the explorer filter */
  env?: Env;
}

/** One resource instance Terraform would create for a stack. */
export interface PlannedResource {
  /** Full address, e.g. module.dev-workers["Dev-Worker-01"].proxmox_virtual_environment_container.this */
  address: string;
  type: string;
  /** Set when this resource is one of the machines in the model */
  machineId?: string;
  /** Literal attributes from the code, printed in plan output (top-level resources only) */
  attrs: [string, string][];
  /** Brought in by an import {} block instead of being created */
  imported?: boolean;
}

/** A Terraform root (one folder under environments/, one state). */
export interface Stack {
  id: string; // e.g. "dev/lxc"
  env: Env;
  path: string; // e.g. "environments/dev/lxc"
  stateName: string; // e.g. "dev-lxc"
  resources: PlannedResource[];
  dataSources: string[];
  modules: { name: string; source: string; version: string }[];
  outputs: string[];
}

export interface InfraModel {
  node: string;
  /** bpg/proxmox version from the stacks' lock files */
  providerVersion: string;
  pools: Pool[];
  machines: Machine[];
  stacks: Stack[];
  /** Every fallback used, for transparency */
  fallbacks: { machine: string; field: string; note: string }[];
}

// ------------------------------------------------------------------ CI

export type Branch = 'main' | 'staging' | 'prod';
export const BRANCHES: Branch[] = ['main', 'staging', 'prod'];

export interface CiJob {
  name: string;
  stage: string;
  /** Line of the job in .gitlab-ci.yml (1-based) */
  line: number;
  extends: string[];
  tfRoot?: string;
  tfEnv?: string;
  /** How the job runs in a push pipeline on each branch; absent = not in that pipeline */
  when: Partial<Record<Branch, 'on_success' | 'manual' | 'always'>>;
  beforeScript: string[];
  script: string[];
}

export interface CiModel {
  file: string;
  stages: string[];
  runnerTag: string;
  jobs: CiJob[];
}
