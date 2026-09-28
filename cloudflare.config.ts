import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    "name": "auckland-trails-guide",
    "compatibilityDate": "2026-09-25",
    // Custom domain moved off the legacy Pages project (which still lists it
    // until it is deleted). cf converts this to
    // routes: [{ pattern: "trail.liu.nz", custom_domain: true }].
    "domains": ["trail.liu.nz"],
    // Explicit: with routes/domains present, workers_dev and preview_urls
    // default to false and silently kill the workers.dev URL.
    "workersDev": true,
    "previewUrls": true,
    "observability": {
      "enabled": true
    },
    "assets": {
      "notFoundHandling": "single-page-application"
    }
  }
});
