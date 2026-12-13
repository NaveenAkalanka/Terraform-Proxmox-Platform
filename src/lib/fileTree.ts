import type { RepoFile } from '../model/types';

export interface TreeNode {
  name: string;
  path: string;
  kind: 'dir' | 'file';
  children: TreeNode[];
  file?: RepoFile;
}

/** Build a folder tree from flat paths. Folders first, then files, both alphabetical (case-insensitive). */
export function buildTree(files: RepoFile[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', kind: 'dir', children: [] };
  for (const f of files) {
    const parts = f.path.split('/');
    let node = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join('/');
      const isFile = i === parts.length - 1;
      let child = node.children.find((c) => c.name === part);
      if (!child) {
        child = { name: part, path, kind: isFile ? 'file' : 'dir', children: [], ...(isFile ? { file: f } : {}) };
        node.children.push(child);
      }
      node = child;
    });
  }
  const sort = (n: TreeNode) => {
    n.children.sort((a, b) =>
      a.kind !== b.kind ? (a.kind === 'dir' ? -1 : 1) : a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    n.children.forEach(sort);
  };
  sort(root);
  return root.children;
}

/** Every ancestor folder path of a file path, e.g. a/b/c.tf -> [a, a/b] */
export function ancestors(path: string): string[] {
  const parts = path.split('/');
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
}
