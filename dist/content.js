(() => {
  // src/boost-filter.mjs
  var HIDDEN_ATTR = "data-x-boost-blocker-hidden";
  var BOOST_PATTERNS = [
    /\bboost\s+(this\s+)?(post|tweet)\b/i,
    /\bpromote\s+(your\s+|this\s+)?(post|tweet)\b/i,
    /\bget\s+more\s+views\b/i,
    /\breach\s+more\s+people\b/i,
    /\bincrease\s+your\s+reach\b/i,
    /\bturn\s+your\s+post\s+into\s+an\s+ad\b/i
  ];
  var BOUNDARY_SELECTOR = [
    "[role='dialog']",
    "[aria-modal='true']",
    "[data-testid]",
    "aside",
    "section",
    "button",
    "a",
    "[role='button']"
  ].join(",");
  function findBoostPromptTargets(root = document) {
    const doc = root.ownerDocument ?? root;
    const elements = Array.from(root.querySelectorAll(BOUNDARY_SELECTOR));
    const targets = [];
    for (const element of elements) {
      if (isAlreadyHidden(element) || isInvisible(element)) {
        continue;
      }
      const text = elementText(element);
      if (!looksLikeBoostPrompt(text)) {
        continue;
      }
      const target = chooseHideTarget(element, doc);
      if (!target || isAuthoredPost(target) || isAlreadyHidden(target)) {
        continue;
      }
      targets.push(target);
    }
    return compactTargets(targets);
  }
  function hideBoostPrompts(root = document) {
    const targets = findBoostPromptTargets(root);
    for (const target of targets) {
      target.setAttribute(HIDDEN_ATTR, "true");
      target.style.setProperty("display", "none", "important");
    }
    return { hiddenCount: targets.length, targets };
  }
  function createBoostPromptObserver(root = document, options = {}) {
    const doc = root.ownerDocument ?? root;
    const win = doc.defaultView;
    let observer2;
    return {
      start() {
        hideAndReport(doc, options);
        if (!win?.MutationObserver || observer2) {
          return;
        }
        observer2 = new win.MutationObserver(() => hideAndReport(doc, options));
        observer2.observe(doc.body || doc.documentElement, {
          childList: true,
          subtree: true
        });
      },
      stop() {
        observer2?.disconnect();
        observer2 = void 0;
      }
    };
  }
  function hideAndReport(doc, options) {
    const result = hideBoostPrompts(doc);
    if (result.hiddenCount > 0) {
      options.onHidden?.(result);
    }
  }
  function chooseHideTarget(element, doc) {
    if (isDialog(element)) {
      return closestDialogShell(element, doc) ?? element;
    }
    if (isActionElement(element)) {
      return closestPromptBoundary(element, doc) ?? element;
    }
    if (hasPromptTestId(element) || hasMultipleBoostSignals(element)) {
      return element;
    }
    return closestPromptBoundary(element, doc);
  }
  function closestDialogShell(element, doc) {
    let current = element.parentElement;
    while (current && current !== doc.body && current !== doc.documentElement) {
      const testId = current.getAttribute("data-testid") || "";
      const role = current.getAttribute("role") || "";
      const text = elementText(current);
      if (text.length <= 1e3 && (/(modal|backdrop|sheet|layer|dialog)/i.test(testId) || role === "presentation")) {
        return current;
      }
      current = current.parentElement;
    }
    return void 0;
  }
  function closestPromptBoundary(element, doc) {
    let current = element;
    while (current && current !== doc.body && current !== doc.documentElement) {
      if (isDialog(current)) {
        return current;
      }
      if (current !== element && isAuthoredPost(current)) {
        return void 0;
      }
      if (current !== element && isPromptBoundary(current)) {
        return current;
      }
      current = current.parentElement;
    }
    return void 0;
  }
  function isPromptBoundary(element) {
    if (hasPromptTestId(element)) {
      return true;
    }
    if (!["ASIDE", "SECTION", "DIV"].includes(element.tagName)) {
      return false;
    }
    const text = elementText(element);
    return text.length <= 700 && hasMultipleBoostSignals(text);
  }
  function compactTargets(targets) {
    const uniqueTargets = [...new Set(targets)];
    return uniqueTargets.filter((target) => {
      const nestedInExistingTarget = uniqueTargets.some(
        (other) => other !== target && other.contains(target)
      );
      return !nestedInExistingTarget;
    });
  }
  function looksLikeBoostPrompt(text) {
    return BOOST_PATTERNS.some((pattern) => pattern.test(text));
  }
  function hasMultipleBoostSignals(element) {
    const text = typeof element === "string" ? normalizeText(element) : elementText(element);
    return BOOST_PATTERNS.filter((pattern) => pattern.test(text)).length >= 2;
  }
  function hasPromptTestId(element) {
    const testId = element.getAttribute("data-testid") || "";
    return /(boost|promote|promotion|advertis(e|ing))/i.test(testId);
  }
  function isDialog(element) {
    return element.getAttribute("role") === "dialog" || element.getAttribute("aria-modal") === "true";
  }
  function isActionElement(element) {
    return element.tagName === "BUTTON" || element.tagName === "A" || element.getAttribute("role") === "button";
  }
  function isAuthoredPost(element) {
    const testId = element.getAttribute("data-testid") || "";
    return element.tagName === "ARTICLE" || testId === "tweet";
  }
  function isAlreadyHidden(element) {
    return element.getAttribute(HIDDEN_ATTR) === "true";
  }
  function isInvisible(element) {
    return element.hidden || element.getAttribute("aria-hidden") === "true";
  }
  function normalizeText(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }
  function elementText(element) {
    const doc = element.ownerDocument;
    const win = doc?.defaultView;
    if (!doc?.createTreeWalker || !win?.NodeFilter) {
      return normalizeText(element.textContent);
    }
    const walker = doc.createTreeWalker(element, win.NodeFilter.SHOW_TEXT);
    const chunks = [];
    let node = walker.nextNode();
    while (node) {
      chunks.push(node.nodeValue);
      node = walker.nextNode();
    }
    return normalizeText(chunks.join(" "));
  }

  // src/content-entry.mjs
  var observer = createBoostPromptObserver(document);
  observer.start();
  window.addEventListener(
    "pagehide",
    () => {
      observer.stop();
    },
    { once: true }
  );
})();
