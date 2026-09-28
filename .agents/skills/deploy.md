# Deploy the Auckland Trails Guide

Use this skill when deploying the project to Cloudflare. Covers the full
commit → build → deploy → verify workflow.

> **Migration status (`cf-migration` branch):** build output moved from `dist/`
> to `.cloudflare/output/v0/workers/default/assets/`, and the deploy command is
> `cf deploy` (`npm run deploy`). On `master` the old flow still applies
> (`npm run build` → `dist/` → `npx wrangler pages deploy dist`). Match the flow
> to the branch you are on. Cutover checklist: README → Deploying to Cloudflare.
> Nothing has been cut over yet — the live site is still Pages.

---

## When to Use

- After adding or modifying trail YAML files.
- After running `scripts/sync-trails.mjs` or `scripts/build-route-audit-view.mjs`.
- Any time generated data files change and need to go live.
- User asks to "deploy" or "ship" changes.

---

## Workflow

```
Check passes? → Commit → Build → Deploy → Browser verify
      │                                      │
      └── Fix issues ────────────────────────┘
```

---

## Step 1: Pre-flight Check

Always run the full check before deploying:

```bash
npm run check
```

This runs lint, verify-trails, and tests (currently 58 tests). All must pass.

**If anything fails:** Fix it first. Don't deploy broken code.

---

## Step 2: Regenerate All Generated Files

Make sure all derived data is fresh. Trail metadata should be verified against
the official Auckland Council AKL Paths page:

```
https://www.aucklandcouncil.govt.nz/en/parks-recreation/get-outdoors/aklpaths.html
```

Then regenerate generated files:

```bash
# Regenerate trail geometry from YAMLs
node scripts/sync-trails.mjs --no-elevation

# Regenerate route audit data (fetches latest Auckland Council paths)
node scripts/build-route-audit-view.mjs
```

The `--no-elevation` flag skips the elevation API (faster, avoids rate limits).
Only use full sync (without `--no-elevation`) when adding a brand new trail that
needs its first elevation profile.

---

## Step 3: Commit

Stage all the files that changed:

```bash
git add trails/ public/trails/ public/trail-summaries.json public/route-audit-data.json
```

Use conventional commit format:

```bash
git commit -m "type(scope): description"
```

Examples:
- `feat(trails): add Weona Westmere Coastal Walkway (2.0km)`
- `fix(trails): update Otuataua Stonefields description`
- `chore: regenerate route-audit-data.json with 53 trails`
- `docs: add add-trail skill with gotchas and workflows`

---

## Step 4: Build

```bash
npm run build
```

On this branch the Cloudflare Vite Plugin owns the output, writing the Cloudflare
Build Output to `.cloudflare/output/v0/workers/default/assets/` — **not** `dist/`:

```bash
ls .cloudflare/output/v0/workers/default/assets/index.html
```

(`master` has no Cloudflare Vite Plugin and still produces `dist/index.html`.
A `failed to connect to the docker API` line after the build is harmless — the
plugin probing for Cloudflare Containers, which this project doesn't use.)

---

## Step 5: Deploy

```bash
npm run deploy              # = cf deploy; add --dry-run to build only
```

Auth (once per machine): `cf auth login`. The Wrangler OAuth token on this
machine expired 2026-08-28, so `npx wrangler ...` needs a re-login too.

`cf` cannot deploy the legacy Pages project ("Legacy Pages is not supported in
`cf`"), and deploying this branch with Wrangler would upload stale `dist/` — so
`npm run deploy` is the only correct command from this branch.

**Workers — live:**
- `https://trail.liu.nz` — canonical; `domains` in `cloudflare.config.ts`
- `https://auckland-trails-guide.8scms9knt8xcaev53874.workers.dev`
- Worker name: `auckland-trails-guide` (read the URL from the `cf deploy` output)

**Pages — legacy, still exists until the checklist item in the README is done:**
- The `master` alias: `https://master.auckland-trails-guide.pages.dev`
- A unique hash URL (e.g., `https://a1b2c3d4.auckland-trails-guide.pages.dev`)

---

## Step 6: Browser Verify

After deploying, verify the live site:

1. Navigate to <https://trail.liu.nz> (the canonical URL — the workers.dev URL
   serves the same build)
2. Check the trail count in the sidebar footer
3. Click through a few trails — map renders, detail card shows, elevation works
4. Open `/route-audit` directly — it must render the audit view, **not** redirect
   to `/` (a 307 here means `_redirects` came back; it must stay deleted)
5. If a new trail was added, find it and verify all details
6. Check browser console for errors (F12 → Console)
7. Verify the family biking filter works correctly

Use the `browser-use` agent for automated verification:

```
Navigate to https://trail.liu.nz
Click the new trail in the sidebar
Verify map shows path, detail card shows correct distance, no console errors
Also check https://trail.liu.nz/route-audit
```

---

## Troubleshooting

### workers.dev / Preview URLs silently turned off after adding `domains`

`cf` (like Wrangler) defaults `workers_dev` and `preview_urls` to **false once
routes exist**. Adding a custom domain creates a route, so the next deploy
disables both with only a `▲` warning — the site then answers
`error code: 1042` on workers.dev. `cloudflare.config.ts` sets
`"workersDev": true` / `"previewUrls": true` explicitly for this reason; if the
warning reappears, check that those keys are still there.

### Domain already has DNS records (error 100117)

Attaching a hostname that still has an externally-managed CNAME/A record fails
with `100117`. For `trail.liu.nz` the record belonged to the legacy Pages
project: delete the domain from the project
(`cf pages projects domains delete <domain> --project-name auckland-trails-guide -f`)
and remove the leftover CNAME (`cf dns records delete <id> -z liu.nz -f`)
before re-running `cf deploy`.

### Build fails with TypeScript errors

```bash
npx tsc --noEmit
```

Fix type errors. Common causes:
- a `public/trails/<id>.json` file is invalid JSON from a failed sync
- A YAML field changed format and the generated JSON doesn't match `types.ts`

### cf deploy fails

```bash
cf auth login      # re-authenticate
cf deploy --dry-run
```

- `[100324] Invalid _redirects configuration: Infinite loop detected` — `public/_redirects`
  is a Pages-only file; the Workers API rejects `/* /index.html 200` at upload.
  It must stay deleted (SPA fallback is `notFoundHandling`), not restored.
- A build-time `[vite:css] [postcss] ... got null` error means `@tailwindcss/vite`
  is older than 4.3.3 and clashes with the Cloudflare plugin's module hooks — keep
  it at `^4.3.3`.

### Wrangler deploy fails

Check `wrangler.toml` for correct project name. Verify Cloudflare auth (the
token on this machine expired 2026-08-28, so this needs a re-login):

```bash
npx wrangler whoami
```

### Browser shows old content

Cloudflare Pages caches aggressively. Wait 1-2 minutes for the deployment
to propagate. Use the hash URL (not `master`) for immediate verification.

### Route audit data is stale

If verify-trails warns about `route-audit-data.json` being older than trails,
first verify trail metadata against AKL Paths (parking coordinates, distances):

```
https://www.aucklandcouncil.govt.nz/en/parks-recreation/get-outdoors/aklpaths.html
```

Then regenerate the audit data:

```bash
node scripts/build-route-audit-view.mjs
```

Then commit the updated JSON.

---

## Quick Reference

```bash
# Full deploy pipeline (this branch — cf/Workers)
npm run check && \
  git add trails/ public/trails/ public/trail-summaries.json public/route-audit-data.json && \
  git commit -m "feat: description" && \
  npm run deploy

# Legacy pipeline (master — Wrangler/Pages)
npm run build && \
  npx wrangler pages deploy dist --project-name=auckland-trails-guide
```

## Git Safety

- Never `git push --force` — this project deploys from `master`
- Always run `npm run check` before committing
- The pre-commit hook runs lint-staged (Prettier, tsc) automatically
