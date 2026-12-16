---
"@visiolab/effect-firebase": minor
---

The Cloud Logging logger is available to any host from `@visiolab/effect-firebase/logger`. `CloudLogging.layer({ projectId })` takes the project id as an option, and `CloudLogging.layerConfig` reads it from `Config` as `GOOGLE_CLOUD_PROJECT`, failing when built if it is missing. `CloudLogging.make({ projectId })` gives the logger on its own. The copy in `@visiolab/effect-firebase-functions/logger` stays.
