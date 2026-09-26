# Deploy the Auckland Trails Guide

Use this skill when deploying the project to Cloudflare Pages. Covers the full
commit → build → deploy → verify workflow.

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

This produces the `dist/` directory. Verify it created `dist/index.html`:

```bash
ls dist/index.html
```

---

## Step 5: Deploy to Cloudflare Pages

```bash
npx wrangler pages deploy dist --project-name=auckland-trails-guide
```

The deployment URL will be printed. Two URLs are available:
- A unique hash URL (e.g., `https://a1b2c3d4.auckland-trails-guide.pages.dev`)
- The `master` alias: `https://master.auckland-trails-guide.pages.dev`

---

## Step 6: Browser Verify

After deploying, verify the live site:

1. Navigate to the deployment URL
2. Check the trail count in the sidebar footer
3. Click through a few trails — map renders, detail card shows, elevation works
4. If a new trail was added, find it and verify all details
5. Check browser console for errors (F12 → Console)
6. Verify the family biking filter works correctly

Use the `browser-use` agent for automated verification:

```
Navigate to https://master.auckland-trails-guide.pages.dev
Click the new trail in the sidebar
Verify map shows path, detail card shows correct distance, no console errors
```

---

## Troubleshooting

### Build fails with TypeScript errors

```bash
npx tsc --noEmit
```

Fix type errors. Common causes:
- a `public/trails/<id>.json` file is invalid JSON from a failed sync
- A YAML field changed format and the generated JSON doesn't match `types.ts`

### Wrangler deploy fails

Check `wrangler.toml` for correct project name. Verify Cloudflare auth:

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
# Full deploy pipeline
npm run check && \
  git add trails/ public/trails/ public/trail-summaries.json public/route-audit-data.json && \
  git commit -m "feat: description" && \
  npm run build && \
  npx wrangler pages deploy dist --project-name=auckland-trails-guide
```

## Git Safety

- Never `git push --force` — this project deploys from `master`
- Always run `npm run check` before committing
- The pre-commit hook runs lint-staged (Prettier, tsc) automatically
