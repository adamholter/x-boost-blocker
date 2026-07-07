import { createBoostPromptObserver } from "./boost-filter.mjs";

const observer = createBoostPromptObserver(document);
observer.start();

window.addEventListener(
  "pagehide",
  () => {
    observer.stop();
  },
  { once: true },
);
