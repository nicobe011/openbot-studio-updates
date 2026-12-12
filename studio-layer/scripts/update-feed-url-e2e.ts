import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  applyUpdateFeedURL,
  createDisabledUpdateAdapter,
  resolveUpdateFeedURL,
  UPDATE_FEED_URL_ENV,
  type UpdateAdapter,
} from "../src/main/update-service";

const OUT = resolve(import.meta.dirname, "../.openbot-build/update-feed-url-e2e");

let assertCount = 0;
function equal(actual: unknown, expected: unknown, message: string): void {
  assertCount += 1;
  assert.equal(actual, expected, message);
}
function deepEqual(actual: unknown, expected: unknown, message: string): void {
  assertCount += 1;
  assert.deepEqual(actual, expected, message);
}

const report: { passed: boolean; assertCount: number; unverified: string[]; failure?: string } = {
  passed: false,
  assertCount: 0,
  unverified: [
    "A real electron-updater check against a generic feed: this E2E drives the real feed resolution and application code with a recording adapter; no update is downloaded.",
    "Signature behavior of a custom feed on macOS and Windows, and the unsigned Linux AppImage path, need a packaged build.",
  ],
};

try {
  await mkdir(OUT, { recursive: true });
  equal(UPDATE_FEED_URL_ENV, "OPENBOT_UPDATE_FEED_URL", "the environment variable name is stable");
  equal(resolveUpdateFeedURL({}), null, "no variable keeps updates disabled");
  equal(resolveUpdateFeedURL({ [UPDATE_FEED_URL_ENV]: "  " }), null, "a blank variable keeps updates disabled");
  equal(
    resolveUpdateFeedURL({ [UPDATE_FEED_URL_ENV]: "https://updates.example.com/openbot/" }),
    "https://updates.example.com/openbot/",
    "an https feed is accepted",
  );
  equal(
    resolveUpdateFeedURL({ [UPDATE_FEED_URL_ENV]: "http://127.0.0.1:8787/openbot/" }),
    "http://127.0.0.1:8787/openbot/",
    "a loopback http feed is accepted for local testing",
  );
  equal(
    resolveUpdateFeedURL({ [UPDATE_FEED_URL_ENV]: "http://updates.example.com/openbot/" }),
    null,
    "a remote http feed is refused",
  );
  equal(resolveUpdateFeedURL({ [UPDATE_FEED_URL_ENV]: "not a url" }), null, "an invalid URL is refused");
  equal(
    resolveUpdateFeedURL({ [UPDATE_FEED_URL_ENV]: "https://user:secret@updates.example.com/openbot/" }),
    null,
    "a feed URL with credentials is refused",
  );
  equal(resolveUpdateFeedURL({ [UPDATE_FEED_URL_ENV]: "file:///tmp/openbot/" }), null, "a file feed is refused");

  const calls: Array<{ provider: "generic"; url: string }> = [];
  const adapter: UpdateAdapter = {
    ...createDisabledUpdateAdapter(),
    setFeedURL: (options) => {
      calls.push(options);
    },
  };
  equal(applyUpdateFeedURL(adapter, {}), null, "apply without the variable does nothing");
  deepEqual(calls, [], "setFeedURL is not called without the variable");
  equal(
    applyUpdateFeedURL(adapter, { [UPDATE_FEED_URL_ENV]: "https://updates.example.com/openbot/" }),
    "https://updates.example.com/openbot/",
    "apply returns the feed it set",
  );
  deepEqual(
    calls,
    [{ provider: "generic", url: "https://updates.example.com/openbot/" }],
    "setFeedURL receives the generic provider and the explicit URL",
  );
  equal(
    applyUpdateFeedURL(createDisabledUpdateAdapter(), {
      [UPDATE_FEED_URL_ENV]: "https://updates.example.com/openbot/",
    }),
    null,
    "an adapter without setFeedURL keeps updates disabled",
  );
  report.passed = true;
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  report.assertCount = assertCount;
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
}
process.stdout.write(
  `${report.passed ? "passed" : `failed: ${report.failure}`} - ${report.assertCount} asserts - ${join(OUT, "report.json")}\n`,
);
