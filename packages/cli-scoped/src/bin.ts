#!/usr/bin/env node
import process from "node:process";

// Dynamic import inside try/catch — a broken install (missing dependency
// build output) should print a readable message instead of Node's raw
// ERR_MODULE_NOT_FOUND trace. main() itself handles in-process errors.
async function start(): Promise<void> {
  try {
    const { main } = await import("sverka");
    process.exitCode = await main(process.argv.slice(2));
  } catch (e: unknown) {
    const msg = e instanceof Error ? (e.stack ?? e.message) : String(e);
    process.stderr.write(`fatal: ${msg}\n`);
    process.exitCode = 3;
  }
}

void start();
