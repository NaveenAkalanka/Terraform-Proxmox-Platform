/**
 * Proves that every machine in the model maps to a real block in a real file:
 * - the file exists in src/demo-repo/ and its content matches files.generated.json
 * - the recorded line range is exactly the module/resource block (header line + matching brace)
 * - that block, parsed on its own by the HCL parser, has the machine's name and VMID
 *   (directly, or through its for_each map entry)
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from '@cdktf/hcl2json';
import { findBlock } from '../../scripts/lib/hcl-blocks';
import { infra, machines, repoFiles, ENVS } from './infra';

const REPO = path.resolve(__dirname, '..', 'demo-repo');
const read = (p: string) => fs.readFileSync(path.join(REPO, p), 'utf8');
const one = (v: any) => (Array.isArray(v) ? v[0] : v);

describe('infra model', () => {
  it('has machines in every environment and unique VMIDs', () => {
    for (const env of ENVS) expect(machines.filter((m) => m.env === env).length).toBeGreaterThan(0);
    const ids = machines.map((m) => m.vmid);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('puts every machine in a pool defined in _pools.tf', () => {
    for (const m of machines) expect(infra.pools.map((p) => p.id)).toContain(m.pool);
  });

  it('marks every fallback value', () => {
    for (const f of infra.fallbacks) {
      const m = machines.find((x) => x.name === f.machine)!;
      expect(m, f.machine).toBeDefined();
      const field = { os: m.os, ip: m.ip }[f.field as 'os' | 'ip'];
      expect(field?.from, `${f.machine}.${f.field}`).toBe('fallback');
    }
  });

  it('ships the synced files unchanged in files.generated.json', () => {
    for (const f of repoFiles) expect(f.content, f.path).toBe(read(f.path));
  });

  describe.each(machines.map((m) => [m.name, m] as const))('%s', (_name, m) => {
    it('points at a real block in a real file', async () => {
      const file = path.join(REPO, m.source.file);
      expect(fs.existsSync(file), m.source.file).toBe(true);
      const src = read(m.source.file);
      const lines = src.split('\n');

      // header line of the recorded range is the block itself
      const labels = m.source.blockLabel.includes('.')
        ? ['resource', ...m.source.blockLabel.split('.')]
        : ['module', m.source.blockLabel];
      const header = labels[0] === 'module'
        ? `module "${labels[1]}" {`
        : `resource "${labels[1]}" "${labels[2]}" {`;
      expect(lines[m.source.startLine - 1].trim()).toBe(header);
      expect(lines[m.source.endLine - 1]).toBe('}');

      // the range is exactly the block: header to matching brace
      const range = findBlock(src, labels)!;
      expect(range.startLine).toBe(m.source.startLine);
      expect(range.endLine).toBe(m.source.endLine);

      // parse the block on its own: it must describe this machine
      const blockText = lines.slice(m.source.startLine - 1, m.source.endLine).join('\n');
      const json = await parse('block.tf', blockText);
      const block = labels[0] === 'module'
        ? one(json.module[labels[1]])
        : one(json.resource[labels[1]][labels[2]]);
      expect(block, 'block parses').toBeDefined();

      if (m.source.forEachKey) {
        // for_each = local.<map>: the key must exist in that map in the same stack, with this VMID
        expect(block.for_each).toMatch(/^\$\{local\.\w+\}$/);
        const localName = block.for_each.slice('${local.'.length, -1);
        const stackDir = path.dirname(m.source.file);
        let map: Record<string, any> | undefined;
        for (const f of fs.readdirSync(path.join(REPO, stackDir)).filter((x) => x.endsWith('.tf'))) {
          const parsed = await parse(f, read(`${stackDir}/${f}`));
          for (const l of parsed.locals ?? []) if (l[localName]) map = l[localName];
        }
        expect(map, `local.${localName}`).toBeDefined();
        expect(Object.keys(map!)).toContain(m.source.forEachKey);
        expect(m.name).toBe(m.source.forEachKey);
        expect(Number(map![m.source.forEachKey].id)).toBe(m.vmid);
      } else if (labels[0] === 'module') {
        const nameKey = m.type === 'LXC' ? 'hostname' : 'vm_name';
        const idKey = m.type === 'LXC' ? 'container_id' : 'vm_id';
        expect(block[nameKey]).toBe(m.name);
        expect(Number(block[idKey])).toBe(m.vmid);
      } else {
        expect(block.name).toBe(m.name);
        expect(Number(block.vm_id)).toBe(m.vmid);
      }
    });
  });
});
