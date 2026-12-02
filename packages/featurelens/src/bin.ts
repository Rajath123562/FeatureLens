#!/usr/bin/env node
import { runCli } from "@featurelens/cli";

runCli(process.argv.slice(2))
  .then((code) => {
    process.exit(code);
  })
  .catch((err) => {
    console.error("FeatureLens fatal error:", err);
    process.exit(3);
  });
