# poseCAPTCHA

[Play the demo](https://posecaptcha.vercel.app) · [Get a TypeSafe key](https://console.typesafe.ai/) · [Security notes](#security)

The traffic light is exempt. You're the one being tested.

poseCAPTCHA asks you to do things like raise a hand, look mildly suspicious or eat an invisible sandwich. The webcam checks your pose automatically. The free demo has five rounds. The package starts with one.

## Installation

From your app directory with Node 22.15+ and npm, run

```sh
npx posecaptcha init
```

The installer adds [posecaptcha](https://www.npmjs.com/package/posecaptcha), asks for your [TypeSafe API key](https://console.typesafe.ai/) and opens Studio in your browser. Save your settings, then press Ctrl+C in the terminal to stop Studio. The key stays in the ignored `.env.local` file. You can skip the prompt and set `TYPESAFE_API_KEY` on your server later.

In a pnpm project, run the same command or `pnpm dlx posecaptcha init`. The installer checks the package manager declaration, lockfiles and workspace configuration to choose pnpm or npm. Run it inside the app you want to update.

Use `--no-studio` to skip the dashboard. Use `--no-prompt` to skip both the key prompt and Studio. Studio also skips automatic startup in CI.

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

The camera starts after the user enables it. The browser sends square JPEGs to your backend, which sends them to [TypeSafe](https://docs.typesafe.ai/images) for classification. The widget records no audio. The server keeps short-lived frame hashes and state rather than photos. Review downstream data retention and disclose processing to users. Pause, hide the tab or finish to stop capture. An already submitted request may finish.

## Run this repository

Run `npm ci`, set `TYPESAFE_API_KEY` in `.env.local`, and run `npm start` for [the demo](http://127.0.0.1:4187). Use `npm run studio` for the local editor. Run `npm test` for server tests that use simulated scores and require no credentials.

MIT licensed.
