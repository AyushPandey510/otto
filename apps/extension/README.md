# LinkVault browser extension

For Chrome, Edge, Brave and other Chromium browsers (version 116 or newer). Plain JavaScript, no build step.

## Install it on your computer

1. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick this folder (`apps/extension`).
4. A sign-in tab opens. Sign in there, or continue on the LinkVault website (needed for Google accounts).
5. Reload tabs that were already open.

After changing the code or pulling a new version, press the reload arrow on the extension's card.

## What it does

- **Select a link**, or text with a web address in it: a **Save** button appears beside the selection. Several
  links become "Save 3 links" (20 at most).
- **Save the page you're on**: click the toolbar icon (with Undo), or press `Alt+Shift+S`.
- **Right-click** a link or a page and pick "Save … to LinkVault".
- Signed out? The link you tried to save is kept for 10 minutes and saved when you sign in.

Nothing is recorded or sent until you save something.

## How it works

| File | Job |
|---|---|
| `background.js` | Holds the session and makes every API call (`source: "extension"`) |
| `content.js` | Runs on web pages: finds links in the selection and draws the button |
| `connect.js` | Runs only on the web app: shares its login with the extension, so Google accounts work |
| `popup.*` | Toolbar popup; also the sign-in tab (`popup.html?signin`) |
| `config.js` | API and web app addresses |

It calls the API directly, so the API needs no CORS or other change. The session token stays in the background
script and is never given to web pages.

**If the API or web app address changes**, update `config.js` and `manifest.json` (`host_permissions` and the
`connect.js` entry), then raise `version`.

## Publishing

To put it on the Chrome Web Store, zip the contents of this folder. The store also needs a developer account, a
privacy policy URL and a reason for running on all sites: the Save button has to appear wherever a link is selected.
