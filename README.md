# poseCAPTCHA

[Try the five-round demo](https://posecaptcha.vercel.app) · [Install with an agent](#install-with-an-agent) · [Get a TypeSafe key](https://console.typesafe.ai/) · [Security notes](#security)

The traffic light is exempt. You're the one being tested.

poseCAPTCHA asks someone to raise a hand, look suspicious or eat an invisible sandwich. After they enable their camera, your server sends frames to TypeSafe's Jev image classifier. A passing pose earns a single-use token that your server checks when the form is submitted.

Choose **Absurd**, **Standard**, **Invisible** or **Adaptive** in [Studio](#choose-a-mode). The demo uses our key. Your app uses its own key for image checks. New installs start with an Adaptive localhost preview that works without keys. The game includes 25 editable poses. **Keep your existing abuse defenses.** A recording or virtual camera can pass this check.

## Installation

Run this from your app directory with Node 22.15+ and npm or pnpm.

```sh
npx posecaptcha init
```

1. Studio opens automatically. Choose **Try a check**, then **Start trial**. No key is needed for the local browser preview.
2. In Next.js App Router, run your dev server and visit `/posecaptcha-example`. Complete a check and submit to see `{"verified":true}`.
3. Use **Setup** to connect your own form and check production requirements. Keep the local Studio terminal open while you edit. Press Ctrl+C when done.

In pnpm projects you can also use `pnpm dlx posecaptcha init`. The installer checks the package manager declaration, lockfiles and workspace configuration. In a monorepo, run it inside the app package.

| Command | What it does |
| --- | --- |
| `npx posecaptcha init --no-studio` | Install the project without opening Studio |
| `npx posecaptcha init --no-prompt` | Set up files without starting a server |
| `npx posecaptcha studio` | Reopen the local editor and Playground |
| `npx posecaptcha doctor` | Check the installed package, widget files, settings, route and key locally |
| `npx posecaptcha doctor --production` | Check the default production setup using server environment variables |
| `npx posecaptcha dev` | Start a Vite app with the challenge API attached |

Studio skips automatic startup in CI. Add `--json` to either doctor command for machine-readable results. The command exits with status 1 if a check fails. It makes no network requests, prints no key values and cannot verify credentials, connectivity or your application's authorization logic.

### Connect a form

For a new Next.js App Router installation, try the example first. Then list your forms and preview the edits for one of them.

```sh
npx posecaptcha protect
npx posecaptcha protect app/signup/page.tsx
npx posecaptcha protect app/signup/page.tsx --apply
```

The last command adds the widget, puts a one-use guard at the start of the matching POST handler and binds the generated issuer to the form action. Review the diff and run your app's tests. The sample endpoint no longer accepts those proofs. A previously installed or customized issuer may need a manual integration.

Automatic edits target one unambiguous native POST form with a literal local API route, a named async POST function and a form-data request. They skip dynamic paths, custom submit handlers, server actions and ambiguous matches. Discovery checks up to 400 JS/TS files under app, src, components and pages. For everything else, open **Setup**, pick a form, then choose **Copy agent prompt**. Always test the real handler before deploying. A widget on its own cannot protect a write.

### What the local preview does

New configs select Adaptive and require Turnstile on every production path. With neither Turnstile key set, on a loopback origin outside production and Vercel, the protected preset provides a labeled proof-of-work preview. A missing camera key also keeps this preview camera-free. Adding only one Turnstile key fails closed. External liveness disables the preview. Existing configs keep their previous behavior until you change them.

To test camera checks locally, run `npx posecaptcha init --key` and enter your [TypeSafe key](https://console.typesafe.ai/) privately. Select Standard or simulate medium risk in Playground. For production, set both Turnstile keys, the exact origin and shared storage. Configure your TypeSafe key for camera paths or use a custom judge. The Setup checklist inspects local files and variable presence. It cannot attest to remote settings, endpoint protection or successful provider calls.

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

In Absurd mode the server picks one random pose from each enabled difficulty level, easiest first. For example, if levels 1, 2 and 3 are enabled for two rounds, a level 3 question won't appear.

## Add it to your app

### Next.js App Router

Run your usual dev command and visit `/posecaptcha-example`. Both `localhost` and `127.0.0.1` work in development. Use the same address throughout a challenge. The installer creates a working example page, a challenge handler at `/api/posecaptcha`, a sample protected POST route, the widget files in `public/posecaptcha/` and a config file in your project root. Commit the assets and config. Never commit keys.

For manual integration, set `action` in your config to a unique label for this route, for example `/api/submit`. The generated issuer reads that value. For an existing form, put the component inside the form. It adds a hidden field named `posecaptcha` after a successful challenge.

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

const captcha = createPoseCaptcha({ config, action: config.action })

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

## Choose a mode

Open **Modes** in Studio, choose a mode and click **Save changes**. Restart your app or redeploy to load the saved JSON. The widget and protected action must share the same server policy. A browser cannot pick a weaker mode.

| Mode | What visitors see | What to configure |
| --- | --- | --- |
| Absurd | One random prompt per round, starting at the easiest enabled level. The public game always plays five. | Edit the 25 starter prompts in Questions. Change rounds and swaps in Settings. |
| Standard | Two, three or four distinct hand gestures. The target switches sides after each successful gesture. | Set difficulty to easy, medium or hard. Use a TypeSafe key or a custom server judge. |
| Invisible | A browser check starts automatically without camera access. Turnstile may request interaction. | Choose proof of work or Turnstile. Neither requires a TypeSafe key. |
| Adaptive | The server chooses a browser check, gestures, or a block. | Supply a trusted client ID or session. Configure start limits and optionally a server risk callback. |

Choose Invisible and save for a camera-free browser check. The protected preset requires Turnstile outside preview. Disable the protected preset only for experiments with proof of work. Proof of work asks a worker to solve a fresh SHA-256 puzzle at 13, 15 or 17 bits. It adds cost for every visitor, including bots. A fast machine can do this cheaply. On slow devices it can time out after 30 seconds.

**Camera alternatives are opt-in.** Anyone can select the alternative, even after starting a pose. Choose one that meets your requirements. For [Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` on the server, register the hostname, and allow `https://challenges.cloudflare.com` in your script, frame and connection policies. Only the site key is public. The server checks success, hostname, action and a fresh challenge value. Test keys with placeholder Siteverify metadata cannot satisfy those checks.

### Adaptive routing

With a trusted identifier, the first three starts per minute use the browser check, starts four through ten require gestures, and further starts are blocked until the next minute. These defaults use fixed minute windows. A missing identifier defaults to gestures unless your risk callback explicitly returns low. A medium decision requires gestures and a high decision blocks. A low decision cannot override the rate thresholds.

```js
// Share this server module between the widget handler and protected endpoint.
// readSessionId and assessRisk come from your application.
export const captcha = createPoseCaptcha({
  config: { ...config, mode: 'adaptive', challengeAfter: 3, blockAfter: 10 },
  action: 'signup',
  session: request => readSessionId(request),
  risk: (request, { starts }) => assessRisk(request, starts), // 'low', 'medium' or 'high'
  onEvent: ({ type, mode, method, elapsedMs }) => {
    console.info({ type, mode, method, elapsedMs })
  }
})
```

If you provide `session`, return a stable, server-validated session ID on every request. Missing sessions fail closed. Otherwise use `clientId` from a trusted proxy or Vercel's platform IP. Never take risk or identity from an unverified browser header. Events omit images, answers, tokens and identifiers.

### Hand tracking and additional checks

The installer copies the [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js) runtime and its license into the widget assets. The browser loads it only when someone enables gesture capture. Serve WASM as `application/wasm` and allow `'wasm-unsafe-eval'` in your script policy. By default the browser can fetch the [pinned hand model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) from Google Storage. To serve it yourself, place that file at `public/posecaptcha/tracking/hand.task` and enable local-only loading in Modes. The browser checks its SHA-256 digest. The widget's connection policy blocks the runtime's separate logging endpoint.

Hand tracking checks framing and steadiness on the device. The widget blacks out pixels beyond a padded rectangle around the hand. The rectangle can include other details, including a face behind the hand. If tracking fails, capture stops. Jev checks the requested gesture and side on the server. The server uses its own sequence and never accepts a browser's landmark verdict.

To use a self-hosted classifier, pass `judge: async (jpeg, question) => score` to `createPoseCaptcha`. Return a number from 0 to 1 for the full `question.judge` criteria. With this hook, your server controls image processing. Studio and doctor assume the stock TypeSafe integration.

For a separate liveness provider, implement `verifyLiveness(request, { action, startedAt })` on the server. Look up a fresh, single-use provider result tied to the current session and action. Return exactly `true` only after verifying that result. Supplying the callback enforces it on every path, including alternatives. Enable **Require a verified liveness result** to fail closed if the callback is missing. For the custom callback, your app performs the external check. The built-in Didit option is described below. Studio has no access to your application callbacks.

### Measure before deploying

In Playground choose an input label, device and lighting, then start a trial. In Adaptive you can also simulate a risk decision locally. Mark a failed attempt explicitly. Leaving an unfinished trial counts as abandonment. Results shows the last 100 local trials, including completion, median time to pass, camera denials, provider errors, and frame requests. Enter your rate to estimate frame costs per pass. Export JSON before stopping Studio. It keeps trial data in memory only.

Test consenting people in different lighting and on different devices. Separately label authorized still-image, recorded and synthetic test inputs. Only completed camera trials count toward live rejection and spoof acceptance. A manual failure can reflect user error. Browser alternatives and blocked requests are excluded from those two rates. Small samples and simulated scores cannot establish a security guarantee.

## Studio

```sh
npx posecaptcha studio
```

Run this command to reopen Studio. It runs on your computer at [127.0.0.1:4190](http://127.0.0.1:4190) by default. If that port is busy, Studio opens on a free port and prints the URL. To pick a port, set `POSECAPTCHA_STUDIO_PORT`. Add or disable poses, write hints and rejection messages, and group them by difficulty. Leave the visual check blank to judge the question and hint directly. For precise checks, describe what should be visible in a single frame.

Settings control rounds, consecutive matches, probability threshold, sample interval, request limits, swapping, brand and color. In Absurd mode the server draws a pose from each enabled level in ascending order until it reaches the requested number of rounds. Save to `posecaptcha.config.json`, test the saved settings in Playground, then restart or redeploy your app. Playground calls use your key and a separate local counter.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Studio says the key is missing | Run `npx posecaptcha init --key`, enter the key privately, then restart the dev server. |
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

The defaults allow 75 frame submissions and 30 non-frame requests per minute per IP on Vercel. Elsewhere provide a trusted `clientId(request)` on the issuer or all visitors share one bucket. The default daily budget is 1,500 image attempts per action, reset at midnight UTC. This limits requests. Actual charges depend on provider pricing and input size. Add upstream limits for requests, bodies and spending.

### Hosted verification

An operator can run a shared verifier for multiple sites. The package includes the server and a client. The public game does not grant access to a hosted account. Host the example in `api/hosted.js` over HTTPS or mount `createVerificationGateway(sites)` on a Fetch-compatible POST route. Configure Redis, TypeSafe, Turnstile and request limits on the host. Each site origin must be registered with Turnstile. The deployment endpoint returns 404 unless the operator supplies `POSECAPTCHA_SITES`.

The operator runs this command with the site's exact origin, protected action and gateway endpoint.

```sh
npx posecaptcha site https://shop.example /api/signup https://checks.example/api/hosted
```

It creates a private directory under the operator's home. Merge the object in `site.json` into the gateway's `POSECAPTCHA_SITES` JSON, including each site's policy and privacy URL. Install the four values from `client.env` as server secrets on the customer app. Never publish that file. The app's browser still uses its same-origin endpoint. Its server sends the site key, secret, action, exact origin, challenge data and only the verification cookie to the gateway over HTTPS. Session and client IDs are hashed before forwarding. The host applies its own protected policy. Test policies in the actual app because Studio previews local settings only.

One registration covers one origin and action. For rotation, provision a new pair, migrate the client and remove the old entry. Enforce quotas, redact authorization headers and exclude challenge payloads and provider links from logs. Never configure a client to point at an untrusted operator. The operator processes camera frames on the site's behalf. The package does not operate a public subscription service.

### Optional Didit liveness

In Modes, turn on **Require Didit liveness** only after configuring `DIDIT_API_KEY` and `DIDIT_WORKFLOW_ID` for a dedicated live, liveness-only workflow. The server creates a [Didit session](https://docs.didit.me/sessions-api/create-session) after the base check. Visitors open Didit in a new tab, complete its camera flow, then return and choose **Check result**. The server retrieves the [decision](https://docs.didit.me/sessions-api/retrieve-session) itself. It checks the session, workflow, random reference, live environment, overall approval and each liveness result. A pending decision rotates the ticket. The original ten-minute challenge deadline still applies.

This optional setting applies to every path. It requires camera access even if someone skips the hand gestures. Offer a separately reviewed accessible route before enabling it. Confirm the workflow's consent, billing, retention and deletion policies. Sandbox responses and browser redirect parameters cannot issue a production proof. The custom callback setting is independent and requires your own server implementation.

### Trial data and review

Set your HTTPS privacy notice and Studio retention window in Settings. Results expire from local memory after 60 minutes by default, at 100 trials or on shutdown. Clear results to remove them sooner. Exported files and external provider retention are separate. Run `npx posecaptcha benchmark posecaptcha-trials.json` to summarize labeled live, still, recorded and synthetic inputs. It reports denominator, error rate and p95 pass time. Missing samples yield null. A trial that uses an alternative does not count as a camera attempt. Record device, light, sample sizes and failures. Treat manual labels as exploratory data.

Before relying on this for sensitive actions, commission an independent review of the server guard, origin and session bindings, replay protection, provider failures, gateway tenant separation and accessibility. Validate with consenting participants and authorized test media. Publish the measured results and scope before making any claims about spoof resistance.

## Security

This is an experimental abuse check. The built-in checks have no trusted camera or liveness attestation. Recorded, synthetic or virtual camera input can pass. The image classifier can accept incorrect poses or reject legitimate users. Use independent bot protection, authentication, authorization, CSRF defenses and rate limits for sensitive workflows. Provide an accessible alternative for people who cannot use a camera or perform the poses.

The server selects the pose, tracks progress for up to ten minutes, rejects exact repeats among recent frames and consumes each step atomically. The default rule requires two consecutive matches at 0.76 or higher. That threshold is a starting point, not a measured fraud rate. A successful run returns a random single-use proof valid for 90 seconds, bound to the origin, HTTP-only browser cookie, action, config and optional app session. Never trust a client callback alone.

If TypeSafe times out, loses its connection or returns a server error, the widget backs off and tries up to two fresh frames. Completed rounds stay intact. The current pose needs a fresh streak of matches.

The camera starts after the user enables it. The browser sends square JPEGs to your backend, which sends them to [TypeSafe](https://docs.typesafe.ai/images) for classification. The widget records no audio. The server keeps short-lived frame hashes and state rather than photos. Review downstream data retention and disclose processing to users. Pause, hide the tab or finish to stop capture. An already submitted request may finish.

## Run this repository

Run `npm ci`, set `TYPESAFE_API_KEY` in `.env.local`, and run `npm start` for [the demo](http://127.0.0.1:4187). Use `npm run studio` for the local editor. Run `npm test` for server tests that use simulated scores and require no credentials.

MIT licensed.
