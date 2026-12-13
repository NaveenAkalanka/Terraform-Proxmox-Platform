# pve-01 Live Preview

A static web app that shows the Terraform code of the pve-01 homelab next to the Proxmox infrastructure it builds: a server rack and resource tree, the GitLab CI pipeline, and a replay of `terraform apply`.

Part of [Terraform-Proxmox-Platform](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform). Everything shown is a sanitized showcase: names, IPs and IDs are fakes, and nothing connects to real infrastructure.

## How it works

- `scripts/sync-repo.ts` copies the Terraform, CI files and READMEs from the sibling repos into `src/demo-repo/`. When those folders are missing it keeps the committed copy, so this branch builds on its own.
- `scripts/build-model.ts` parses the HCL with `@cdktf/hcl2json` and writes the machine, stack and pipeline model to `src/model/`.
- The site is React, Vite, TypeScript and Tailwind, with Shiki for highlighting. No backend, no runtime requests.

## Run it

```sh
npm ci
npm run dev      # http://localhost:5173
npm test         # model and pipeline tests
npm run build    # static output in dist/
```

Deploy `dist/` to any static host (Vercel, Netlify). Build command `npm run build`, output directory `dist`.
