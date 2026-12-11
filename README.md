# poseCAPTCHA

[Try the five-round demo](https://posecaptcha.vercel.app) · [Install with an agent](#install-with-an-agent) · [Get a TypeSafe key](https://console.typesafe.ai/) · [Security notes](#security)

The traffic light is exempt. You're the one being tested.

poseCAPTCHA asks someone to raise a hand, look suspicious or eat an invisible sandwich. After they enable their camera, your server sends frames to TypeSafe's Jev image classifier. A passing pose earns a single-use token that your server checks when the form is submitted.

The demo uses our key. Your app uses yours. A new install starts with one round and 25 editable poses. **Keep your existing abuse defenses.** A recording or virtual camera can pass this check.

## Installation

Run this from your app directory with Node 22.15+ and npm or pnpm.

```sh
npx posecaptcha init
```

1. Enter a [TypeSafe API key](https://console.typesafe.ai/) at the hidden prompt. Press Enter to skip it and configure the key later. The installer keeps the key in the gitignored `.env.local` file.
2. Studio opens in your browser. Edit a question, click **Save changes**, then try **Playground**. Press Ctrl+C in the terminal when you're done.
3. In Next.js App Router, start your dev server and visit `/posecaptcha-example`. Try submitting before completing a pose. You should get a 403. Complete a pose and submit again to see `{"verified":true}`.
4. Add the [widget and server check](#nextjs-app-router) to your own form. The example page only protects its own test action.

In pnpm projects you can also use `pnpm dlx posecaptcha init`. The installer checks the package manager declaration, lockfiles and workspace configuration. In a monorepo, run it inside the app package.

| Command | What it does |
| --- | --- |
| `npx posecaptcha init --no-studio` | Set up the project and prompt for a key without opening Studio |
| `npx posecaptcha init --no-prompt` | Set up files without asking for a key or starting a server |
| `npx posecaptcha studio` | Reopen the local editor and Playground |
| `npx posecaptcha doctor` | Check the installed package, widget files, settings, route and key locally |
| `npx posecaptcha doctor --production` | Check the default production setup using server environment variables |
| `npx posecaptcha dev` | Start a Vite app with the challenge API attached |

Studio skips automatic startup in CI. Add `--json` to either doctor command for machine-readable results. The command exits with status 1 if a check fails. It makes no network requests, prints no key values and cannot verify credentials, connectivity or your application's authorization logic.

## Install with an agent

Copy a prompt into your coding agent from the project directory. Keep API keys in the terminal or your deployment settings. You never need to paste a secret into chat.

### Try it locally

```text
Set up posecaptcha in this repo so I can try it locally. Read
https://github.com/grp06/posecaptcha#installation and inspect the app,
package manager and existing routes first. Work inside the app package.
Run npx --yes posecaptcha init --no-prompt, then npx posecaptcha doctor --json.
Preserve my edits, lockfile choice and existing config. Never print secrets
or ask me to put a key in chat. If the key is missing, tell me how to
enter it locally. Start the example and give me its URL. If this isn't
Next.js App Router, use the documented Vite or Node setup instead.
Don't change a live form, commit or deploy.
```

### Protect an existing form

Replace `[form]` with something specific, like “the waitlist form on /early-access”.

```text
Add posecaptcha to [form]. Follow https://github.com/grp06/posecaptcha
and use the existing package manager. Trace the submission all the way
to the server action before editing. Use the same config and action for
the widget endpoint and verifier. Check the single-use token inside the
handler before it writes or sends anything. Keep existing authentication,
CSRF checks and rate limits. Preserve a non-camera alternative.
Test missing, invalid and reused tokens, plus a successful submission
with a simulated judge. Run the app's build and report what you verified,
what still needs a real camera, and which server settings I need.
Never expose keys or deploy.
```

### Customize the questions

```text
Edit posecaptcha.config.json to make a three-round verification that gets
progressively more absurd. Start with an easy hand gesture, then a facial
expression, then an imaginary object. Give each active difficulty level
at least three options. Every pose should be possible while seated, with
no props, and recognizable in one still frame. Write a short instruction,
a helpful hint, a literal visual check and a deadpan retry message.
Preserve my other settings. Run npx posecaptcha doctor --json, then
start npx posecaptcha studio so I can try the saved questions.
```

The server picks one random pose from each enabled difficulty level, easiest first. For example, if levels 1, 2 and 3 are enabled for two rounds, a level 3 question won't appear.

## Add it to your app

### Next.js App Router

Run your usual dev command and visit `/posecaptcha-example`. Both `localhost` and `127.0.0.1` work in development. Use the same address throughout a challenge. The installer creates a working example page, a challenge handler at `/api/posecaptcha`, a sample protected POST route, the widget files in `public/posecaptcha/` and a config file in your project root. Commit the assets and config. Never commit keys.

To use it in an existing form, put the component inside the form. It adds a hidden field named `posecaptcha` after a successful challenge.

```tsx
import { PoseCaptcha } from 'posecaptcha'

export default function Form() {
  return (
    <form method="post" action="/api/submit">
      <PoseCaptcha />
      <button type="submit">Submit</button>
    </form>
  )
}
```

Verify the token **inside the route that performs the protected action**. This example assumes `app/api/submit/route.ts`. Add one more `../` for `src/app`.

```ts
import { createPoseCaptcha } from 'posecaptcha/server'
import config from '../../../posecaptcha.config.json'

const captcha = createPoseCaptcha({ config })

export async function POST(request: Request) {
  const form = await request.formData()
  if (!await captcha.verify(request, form.get('posecaptcha'))) {
    return Response.json({ error: 'Complete verification' }, { status: 403 })
  }
  // Validate the other fields and perform the protected action here.
  return Response.json({ ok: true })
}
```

A successful verification consumes the proof. Don't verify it in a separate preflight request. Remove the example page and example route once you've integrated it. For multiple protected actions, set the same explicit `action` on the challenge issuer and its matching verifier, and keep each action separate. For signed-in flows, supply the same `session(request)` callback returning your authenticated session ID on both sides.

### React, Vite and plain JavaScript

With Vite, run `npx posecaptcha dev` to start Vite with the API attached. In React, import the component above. In a client component you can also use `onVerify(token)` and `onReset()` for UI state. Plain JavaScript works without React.

```js
import { mountPoseCaptcha } from 'posecaptcha/browser'

const unmount = mountPoseCaptcha(document.querySelector('#verification'), {
  onVerify(token) { /* include the token in your form submission */ }
})
// Call unmount() when you remove the form.
```

For Node apps, mount the default export from the generated `posecaptcha.server.mjs` on `POST /api/posecaptcha` before body parsing. It accepts Node HTTP requests. The named `captcha` export exposes `verify(webRequest, token)` and `handle(webRequest)` for Fetch API servers. Run the server in production alongside your frontend, serve the widget files at `/posecaptcha/`, and use the same origin for both. A static frontend alone cannot verify challenges.

## Studio

```sh
npx posecaptcha studio
```

Run this command to reopen Studio. It runs on your computer at [127.0.0.1:4190](http://127.0.0.1:4190) by default. If that port is busy, Studio opens on a free port and prints the URL. To pick a port, set `POSECAPTCHA_STUDIO_PORT`. Add or disable poses, write hints and rejection messages, and group them by difficulty. Leave the visual check blank to judge the question and hint directly. For precise checks, describe what should be visible in a single frame.

Settings control rounds, consecutive matches, probability threshold, sample interval, request limits, swapping, brand and color. The server draws a pose from each enabled level in ascending order until it reaches the requested number of rounds. Save to `posecaptcha.config.json`, test the saved settings in Playground, then restart or redeploy your app. Playground calls use your key and a separate local counter.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Studio says the key is missing | Run `npx posecaptcha init` again, enter the key privately, then restart the dev server. |
| The example returns 403 | Submit after completing the pose. Stay on the same scheme, host and port. A used token or one older than 90 seconds needs a new challenge. |
| The camera is blocked | Use HTTPS or localhost and grant the site camera access. Check any iframe permissions policy. |
| A changed pose never appears | Save in Studio, check the number of rounds and active levels, then restart or redeploy the app. |
| Verification is unavailable in production | Run `npx posecaptcha doctor --production` in the server environment. Check the TypeSafe and shared store connections separately. |

To upgrade, run `npm install posecaptcha@latest` or `pnpm add posecaptcha@latest`, followed by `npx posecaptcha init --no-prompt` to refresh the widget files. Your saved questions and existing routes stay in place.

## Production

Set these server variables in your deployment environment.

| Variable | Purpose |
| --- | --- |
| `TYPESAFE_API_KEY` | Your TypeSafe key for image checks |
| `POSECAPTCHA_ORIGIN` | Exact public origin, e.g. `https://example.com`, with no trailing slash. Set this behind a proxy |
| `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` | Shared Redis REST endpoint and write token. Vercel's `KV_REST_API_URL` and `KV_REST_API_TOKEN` also work |

Use HTTPS and allow same-origin camera access. Set `NODE_ENV=production` when self-hosting. Production and Vercel fail closed without shared storage. Local development uses memory. A custom store needs atomic `take` (get and delete), `put` with expiry and atomic `count` with expiry. Use independent stores for unrelated deployments.

The defaults allow 75 frame submissions and 30 starts or swaps per minute per IP on Vercel. Elsewhere provide a trusted `clientId(request)` on the issuer or all visitors share one bucket. The default daily budget is 1,500 image attempts per action, reset at midnight UTC. This limits requests. Actual charges depend on provider pricing and input size. Add upstream limits for requests, bodies and spending.

## Security

This is an experimental abuse check. It has no trusted camera or liveness attestation. Recorded, synthetic or virtual camera input can pass. The image classifier can accept incorrect poses or reject legitimate users. Use independent bot protection, authentication, authorization, CSRF defenses and rate limits for sensitive workflows. Provide an accessible alternative for people who cannot use a camera or perform the poses.

The server selects the pose, tracks progress for up to ten minutes, rejects exact repeats among recent frames and consumes each step atomically. The default rule requires two consecutive matches at 0.76 or higher. That threshold is a starting point, not a measured fraud rate. A successful run returns a random single-use proof valid for 90 seconds, bound to the origin, HTTP-only browser cookie, action, config and optional app session. Never trust a client callback alone.

If TypeSafe times out, loses its connection or returns a server error, the widget backs off and tries up to two fresh frames. Completed rounds stay intact. The current pose needs a fresh streak of matches.

The camera starts after the user enables it. The browser sends square JPEGs to your backend, which sends them to [TypeSafe](https://docs.typesafe.ai/images) for classification. The widget records no audio. The server keeps short-lived frame hashes and state rather than photos. Review downstream data retention and disclose processing to users. Pause, hide the tab or finish to stop capture. An already submitted request may finish.

## Run this repository

Run `npm ci`, set `TYPESAFE_API_KEY` in `.env.local`, and run `npm start` for [the demo](http://127.0.0.1:4187). Use `npm run studio` for the local editor. Run `npm test` for server tests that use simulated scores and require no credentials.

MIT licensed.
