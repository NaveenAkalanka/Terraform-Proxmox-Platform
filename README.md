# pve-01 Live Preview

A static web app that shows the Terraform code of the pve-01 homelab next to the Proxmox infrastructure it builds: a server rack and resource tree, the GitLab CI pipeline, and a replay of `terraform apply`.

Part of [Terraform-Proxmox-Platform](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform). Everything shown is a sanitized showcase: names, IPs and IDs are fakes, and nothing connects to real infrastructure.

## How it works

- `scripts/sync-repo.ts` copies the Terraform, CI files and READMEs from the other branches into `src/demo-repo/`. It only runs by hand; the copy is committed, so this branch builds on its own.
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

## Updating the demo code

The app shows a committed copy of the code on the `main`, `module-lxc` and `module-vm` branches. The build never refreshes it. After changing one of those branches, push it, then on `live-preview` run:

```sh
npm run sync     # fetch the branches, update src/demo-repo/ and src/model/
npm test
git diff         # review, then commit
```

The sync reads the branches from `origin`, so unpushed commits are not included. It stops without changing anything if a branch is missing or a file looks like a secret. The platform's `PLATFORM.md` appears in the app as `pve-01/README.md`.
