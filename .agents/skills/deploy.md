# Deploy the Auckland Trails Guide

Use this skill when deploying the project to Cloudflare. Covers the full
commit → build → deploy → verify workflow.

> **Migration status: cut over (2026-09-29).** The site is served by a Worker
> (`cf deploy`, output `.cloudflare/output/v0/workers/default/assets/`). The
> legacy Pages project, `wrangler.toml`, and global Wrangler are gone — any
> `wrangler` / `pages deploy` instruction in older notes is dead, and this skill
> is the only deploy path. Background: README → Deploying to Cloudflare.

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

Auth (once per machine): `cf auth login`. Wrangler is uninstalled and its OAuth
token on this machine expired 2026-08-28 — `cf` is the only deploy tool here.

**Workers — live:**
- `https://trail.liu.nz` — canonical; `domains` in `cloudflare.config.ts`
- `https://auckland-trails-guide.8scms9knt8xcaev53874.workers.dev`
- Worker name: `auckland-trails-guide` (read the URL from the `cf deploy` output)

**Pages — retired:** the `auckland-trails-guide` project was deleted
(2026-09-29), so `master.auckland-trails-guide.pages.dev` and its hash aliases
no longer resolve.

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

### Browser shows old content

HTML ships `max-age=0, must-revalidate`, so a normal reload is enough; edge
caches settle within a minute or two of a deploy. If workers.dev answers
`error code: 1042`, see the workers.dev entry above.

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
# Full deploy pipeline (cf/Workers — the only path)
npm run check && \
  git add trails/ public/trails/ public/trail-summaries.json public/route-audit-data.json && \
  git commit -m "feat: description" && \
  npm run deploy
```

## Git Safety

- Never `git push --force` — deploys run from this branch with `cf deploy`
- Always run `npm run check` before committing
- The pre-commit hook runs lint-staged (Prettier, tsc) automatically
