import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";

const chromePath =
  process.env.CHROME_PATH ||
  (await firstExistingPath([
    "/Users/adamholter/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ]));
const extensionDir = process.cwd();
const userDataDir = await mkdtemp(path.join(tmpdir(), "x-boost-blocker-chrome-"));
const port = await getOpenPort();
let chrome;

try {
  const chromeArgs = [
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=1200,800",
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${port}`,
    `--disable-extensions-except=${extensionDir}`,
    `--load-extension=${extensionDir}`,
    "about:blank",
  ];

  if (process.env.CHROME_HEADLESS !== "0") {
    chromeArgs.unshift("--headless=new");
  }

  chrome = spawn(chromePath, chromeArgs);

  chrome.stderr.setEncoding("utf8");
  chrome.stderr.on("data", (chunk) => {
    if (/ERROR|FATAL/i.test(chunk) && !/DevTools listening/i.test(chunk)) {
      process.stderr.write(chunk);
    }
  });

  await waitForChrome(port);
  const target = await createTarget(port, "about:blank");
  const client = await connectCdp(target.webSocketDebuggerUrl);

  client.on("Fetch.requestPaused", async (params) => {
    if (params.resourceType === "Document") {
      await client.send("Fetch.fulfillRequest", {
        requestId: params.requestId,
        responseCode: 200,
        responseHeaders: [
          { name: "content-type", value: "text/html; charset=utf-8" },
        ],
        body: Buffer.from(
          "<!doctype html><html><head><title>X fixture</title></head><body><main id='fixture'></main></body></html>",
        ).toString("base64"),
      });
      return;
    }

    await client.send("Fetch.failRequest", {
      requestId: params.requestId,
      errorReason: "BlockedByClient",
    });
  });

  await client.send("Fetch.enable", {
    patterns: [{ urlPattern: "*", requestStage: "Request" }],
  });
  await client.send("Page.enable");
  await client.send("Runtime.enable");
  await client.send("Page.navigate", { url: "https://x.com/adam/status/123" });
  await waitForReadyState(client);

  const result = await evaluateWithRetry(client, {
    awaitPromise: true,
    returnByValue: true,
    expression: String.raw`
      (async () => {
        document.body.innerHTML = '<main id="fixture"></main>';
        await new Promise((resolve) => setTimeout(resolve, 500));

        document.querySelector('#fixture').insertAdjacentHTML(
          'beforeend',
          '<div role="dialog" aria-modal="true"><h2>Boost this post</h2><p>Reach more people.</p><button>Boost post</button></div><article data-testid="tweet"><div>I do not want to boost this post.</div></article>'
        );

        await new Promise((resolve) => setTimeout(resolve, 700));

        const dialog = document.querySelector('[role="dialog"]');
        const article = document.querySelector('article[data-testid="tweet"]');

        return {
          href: location.href,
          dialogHidden: dialog?.dataset.xBoostBlockerHidden,
          dialogDisplay: dialog ? getComputedStyle(dialog).display : null,
          articleDisplay: article ? getComputedStyle(article).display : null,
        };
      })()
    `,
  });

  if (result.exceptionDetails) {
    throw new Error(
      result.exceptionDetails.exception?.description ||
        result.exceptionDetails.text ||
        "Runtime evaluation failed",
    );
  }

  const value = result.result.value;
  assert.equal(value.dialogHidden, "true");
  assert.equal(value.dialogDisplay, "none");
  assert.notEqual(value.articleDisplay, "none");

  console.log("browser verification passed", value);
  await client.close();
} finally {
  if (chrome && !chrome.killed) {
    chrome.kill("SIGTERM");
    await Promise.race([once(chrome, "exit"), delay(3_000)]);
  }
  await rm(userDataDir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 300,
  });
}

async function getOpenPort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port: openPort } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return openPort;
}

async function waitForChrome(portNumber) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${portNumber}/json/version`);
      if (response.ok) {
        return;
      }
    } catch {
      await delay(250);
    }
  }
  throw new Error("Timed out waiting for Chrome remote debugging");
}

async function createTarget(portNumber, url) {
  const response = await fetch(
    `http://127.0.0.1:${portNumber}/json/new?${encodeURIComponent(url)}`,
    { method: "PUT" },
  );
  if (!response.ok) {
    throw new Error(`Could not create Chrome target: ${response.status}`);
  }
  return response.json();
}

async function waitForReadyState(client) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const result = await client.send("Runtime.evaluate", {
        returnByValue: true,
        expression: "document.readyState",
      });
      if (["interactive", "complete"].includes(result.result.value)) {
        return;
      }
    } catch (error) {
      if (!/execution context/i.test(error.message)) {
        throw error;
      }
    }
    await delay(250);
  }
  throw new Error("Timed out waiting for page readiness");
}

async function evaluateWithRetry(client, params) {
  const deadline = Date.now() + 20_000;
  let lastError;

  while (Date.now() < deadline) {
    try {
      return await client.send("Runtime.evaluate", params);
    } catch (error) {
      lastError = error;
      if (!/execution context/i.test(error.message)) {
        throw error;
      }
      await delay(500);
    }
  }

  throw lastError ?? new Error("Timed out waiting for stable execution context");
}

function connectCdp(url) {
  const socket = new WebSocket(url);
  let nextId = 1;
  const pending = new Map();
  const eventHandlers = new Map();

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) {
      const handler = eventHandlers.get(message.method);
      if (handler) {
        Promise.resolve(handler(message.params)).catch((error) => {
          console.error(error);
        });
      }
      return;
    }

    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);

    if (message.error) {
      reject(new Error(message.error.message));
      return;
    }
    resolve(message.result);
  });

  return new Promise((resolve, reject) => {
    socket.addEventListener("open", () => {
      resolve({
        send(method, params = {}) {
          const id = nextId++;
          socket.send(JSON.stringify({ id, method, params }));
          return new Promise((messageResolve, messageReject) => {
            pending.set(id, { resolve: messageResolve, reject: messageReject });
          });
        },
        close() {
          socket.close();
        },
        on(method, handler) {
          eventHandlers.set(method, handler);
        },
      });
    });
    socket.addEventListener("error", reject);
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function firstExistingPath(paths) {
  for (const candidate of paths) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try the next candidate.
    }
  }

  throw new Error("Could not find Chrome for Testing or Google Chrome");
}
