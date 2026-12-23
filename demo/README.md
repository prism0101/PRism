# PRism review workspace

Deploy this directory as a Vercel Node project with the included vercel.json. Only public/ is a static output directory. Keep workspace.html and signin.html outside public/. The server checks a signed-in session before serving the workspace. The open-source example code remains public.

## Setup

Register a GitHub OAuth app for https://prism.deepak.live with the exact callback https://prism.deepak.live/api/auth. For another host change the canonical origin and host guard in api/auth.mjs as well as the registration. Alternate hosts redirect to the canonical origin.

Configure GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET and SESSION_SECRET in Vercel Production. Use a random session secret of at least 32 bytes. Never commit credentials. Redeploy after changing environment variables.

Run `npm ci --ignore-scripts` and `node test.mjs` here for simulated auth checks. Verify a signed-out browser sees the sign-in screen and cannot retrieve /workspace.html. Exercise GitHub approval, cancellation, sign-out and a fresh session on the production domain.

## Access

Any GitHub account may sign in. No repository permissions requested. The server retrieves the current user and keeps only the login and numeric ID in an encrypted eight-hour cookie. It does not persist the GitHub token. Sign-out clears browser cookies. Existing copied sessions cannot be individually revoked. Rotate SESSION_SECRET and redeploy to invalidate all sessions.

Review examples are synthetic. Each has hand-written explanations for beginner, intermediate and expert readers, and the cited line stays the same at every level. The chosen level is kept in the browser. Check selections reset on reload. The URL field builds a local CLI command. It does not fetch a PR or transmit its URL.
