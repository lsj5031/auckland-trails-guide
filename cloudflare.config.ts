import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    "name": "auckland-trails-guide",
    "compatibilityDate": "2026-09-25",
    "observability": {
      "enabled": true
    },
    "assets": {
      "notFoundHandling": "single-page-application"
    }
  }
});
