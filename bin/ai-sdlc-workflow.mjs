#!/usr/bin/env node
// Entry point for `npx github:ScaleupCopilot/ai-sdlc-workflow#v1 setup`.
import { main } from "../setup/cli.mjs";

process.exitCode = await main({ argv: process.argv.slice(2) });
