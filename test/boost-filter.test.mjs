import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { JSDOM } from "jsdom";

import {
  createBoostPromptObserver,
  findBoostPromptTargets,
  hideBoostPrompts,
} from "../src/boost-filter.mjs";

function domFor(html) {
  return new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
    url: "https://x.com/adam/status/123",
    pretendToBeVisual: true,
  });
}

describe("findBoostPromptTargets", () => {
  it("finds modal dialogs that ask to boost a post", () => {
    const dom = domFor(`
      <main>
        <div data-testid="cellInnerDiv">A normal post</div>
        <div role="dialog" aria-modal="true">
          <h2>Boost this post</h2>
          <p>Reach more people with your best content.</p>
          <button>Boost post</button>
        </div>
      </main>
    `);

    const targets = findBoostPromptTargets(dom.window.document);

    assert.equal(targets.length, 1);
    assert.equal(targets[0].getAttribute("role"), "dialog");
  });

  it("hides the modal shell when a boost dialog has a backdrop wrapper", () => {
    const dom = domFor(`
      <div data-testid="modalBackdrop">
        <div role="dialog" aria-modal="true">
          <h2>Boost this post</h2>
          <button>Boost post</button>
        </div>
      </div>
    `);

    const targets = findBoostPromptTargets(dom.window.document);

    assert.equal(targets.length, 1);
    assert.equal(targets[0].dataset.testid, "modalBackdrop");
  });

  it("finds inline boost cards without hiding the surrounding post", () => {
    const dom = domFor(`
      <article data-testid="tweet">
        <div>I shipped something today.</div>
        <div data-testid="boost-education-card">
          <span>Get more views</span>
          <button>Boost post</button>
        </div>
      </article>
    `);

    const targets = findBoostPromptTargets(dom.window.document);

    assert.equal(targets.length, 1);
    assert.equal(targets[0].dataset.testid, "boost-education-card");
  });

  it("ignores normal post text that mentions boosting", () => {
    const dom = domFor(`
      <article data-testid="tweet">
        <div>I do not want to boost this post because promoted posts are noisy.</div>
      </article>
    `);

    assert.deepEqual(findBoostPromptTargets(dom.window.document), []);
  });

  it("hides each matched target once and marks it for debugging", () => {
    const dom = domFor(`
      <section>
        <div role="dialog"><h2>Promote your post</h2><button>Promote</button></div>
        <div data-testid="cellInnerDiv">Keep this visible</div>
      </section>
    `);

    const first = hideBoostPrompts(dom.window.document);
    const second = hideBoostPrompts(dom.window.document);

    assert.equal(first.hiddenCount, 1);
    assert.equal(second.hiddenCount, 0);
    const dialog = dom.window.document.querySelector("[role='dialog']");
    assert.equal(dialog.dataset.xBoostBlockerHidden, "true");
    assert.equal(dialog.style.display, "none");
  });
});

describe("createBoostPromptObserver", () => {
  it("hides boost prompts that X renders after the page loads", async () => {
    const dom = domFor("<main></main>");
    const observer = createBoostPromptObserver(dom.window.document);

    observer.start();
    dom.window.document.querySelector("main").insertAdjacentHTML(
      "beforeend",
      `<div role="dialog"><h2>Boost post</h2><button>Boost post</button></div>`,
    );

    await new Promise((resolve) => dom.window.queueMicrotask(resolve));
    observer.stop();

    const dialog = dom.window.document.querySelector("[role='dialog']");
    assert.equal(dialog.dataset.xBoostBlockerHidden, "true");
    assert.equal(dialog.style.display, "none");
  });
});
