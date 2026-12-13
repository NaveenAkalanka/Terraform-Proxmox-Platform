import type { BuildMode, Machine } from '../../model/types';

/** Pools top to bottom in the rack: same order as the promotion path, platform last. */
export const POOL_ORDER = ['dev', 'stage', 'prod', 'mgmt'];

export const BUILD_MODE_LABEL: Record<BuildMode, string> = {
  'lxc-template': 'LXC from template',
  clone: 'Clone of a VM template',
  'clone+cloud-init': 'Clone + cloud-init',
  'direct-image': 'Cloud image, direct',
  'direct-image+vendor-data': 'Cloud image + vendor snippet',
  'direct-image+user-data': 'Cloud image + user-data snippet',
  imported: 'Built by hand, imported',
};

/** Address without the prefix length, or the code's own word for it (dhcp / set in guest). */
export function ipLabel(m: Machine): string {
  return m.ip.value.replace(/\/\d+$/, '');
}
