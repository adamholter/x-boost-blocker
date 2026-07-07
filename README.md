# X Boost Blocker

Chrome extension that hides X/Twitter prompts asking you to boost or promote your own posts.

## Use

```sh
npm install
npm run validate
npm run verify:browser
```

Then load the repo folder as an unpacked extension in Chrome:

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Choose Load unpacked.
4. Select the `x-boost-blocker` folder.

The extension has no popup and requests no Chrome permissions. It only injects a content script on `x.com` and `twitter.com`.

`npm run verify:browser` launches an isolated temporary headless Chrome-for-Testing profile when the local Playwright cache is available. It does not use your normal signed-in Chrome profile or steal focus. Set `CHROME_HEADLESS=0` only when visibly debugging the browser run.

## What It Hides

- Boost/promote dialogs.
- Inline cards or controls asking to boost/promote a post.
- Late-rendered prompts added after the page loads.

It intentionally does not hide normal posts, normal action buttons, or posts that merely mention boosting in their text.

## Privacy

The extension has no background service worker, no analytics, and no network calls. It only reads and updates the current page DOM on `x.com` and `twitter.com`.

## License

MIT
