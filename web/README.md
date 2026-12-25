# PRism review workspace

Deploy this directory as a Vercel Node project with the included vercel.json. Only public/ is a static output directory. Keep workspace.html and signin.html outside public/. The server checks a signed-in session before serving the workspace. The open-source example code remains public.

## Search visibility

Only the signed-out homepage belongs in [the sitemap](public/sitemap.xml). The [crawler rules](public/robots.txt) allow the exact homepage and sitemap URLs. Signed-in workspaces, previews, errors and callbacks receive an `X-Robots-Tag: noindex` header. Authentication protects the workspace independently of these crawler instructions.

After deploying, check the public homepage and sitemap on `prism.deepak.live`. A verified site owner can submit `https://prism.deepak.live/sitemap.xml` in [Google Search Console](https://search.google.com/search-console). The GitHub repository has its own URL and indexing schedule.

## Explore a review

Choose a price scenario on the landing page. The price comparison and **Watch the change run** share the same scenario. The example illustrates a cache hit or database read using sample data. Use **Example review** to inspect the recorded PR instead.

In **Overview**, example links fill the URL field. **Start review** submits the link. To explore without spending review quota, open a sample card below the form. Its check count tracks your selections, not executed tests.

## Use your own AI

Open `/#chat` without signing in. Choose a focus and depth, then copy the generated instructions into a chat that can read the change or supply a redacted diff. This control accepts no source code and does not call a provider. It uses the clipboard only when clicked. The hosted review service has separate provider settings.

## Try the team handoff

On the public landing page, select **Jira & Slack** or open `/#handoff`. Switch between **Brief**, **Jira** and **Slack** to compare the same sample risk. These examples do not contact external services.

## On your own computer

`prism-review serve` embeds `workspace.html` and fills in the same placeholders as `api/auth.mjs`. It also sets `LOCAL`, which removes what needs an account. When you add a placeholder, fill it in `cmd/prism-review/serve.go` too. See [Run PRism with Docker](../README.md#run-prism-with-docker).

## Prepare a release update

1. For live delivery, connect Jira or Slack in **Integrations** before you draft. Connecting reloads the page. Open **Decision briefs** and choose **My completed reviews** for your last seven days of reports. With no completed reports, the workspace starts with **Sample reviews**. The two sources have separate counts.
2. Filter by recommendation and select a review. Read the possible customer impact, then open the full review to check the evidence. “No blockers found” is advisory and does not grant approval.
3. Enter a proposed owner and target date, then tick the checks you want to request. These are draft notes for this tab. Reloading clears them. Selecting checks does not run tests. Owner and date are text in the draft, not Jira field assignments.
4. In **Team handoff**, open the Jira or Slack draft. Only the checks you ticked are included. Samples and disconnected tools offer a local preview only. For a completed review, verify the project and issue type or Slack destination, remove sensitive details and confirm with **Create ticket** or **Send message**. After creating a ticket, **Notify team on Slack** opens a separate draft with the ticket link. It requires its own confirmation.
5. Use **Copy update** or **Download brief** before leaving. Check the draft for sensitive information before sharing it with your team.

## Setup

Register an app with each service you want to offer. Every one uses the exact callback `https://prism.deepak.live/api/auth`. A service appears only when both of its variables are set, so you can add them one at a time. At least one sign-in service is required.

| Service | Register | Permissions | Vercel variables |
|---|---|---|---|
| GitHub sign-in | OAuth app | None | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |
| GitLab sign-in | GitLab.com application, confidential | `read_user` only | `GITLAB_CLIENT_ID`, `GITLAB_CLIENT_SECRET` |
| Bitbucket sign-in | Workspace OAuth consumer, private | Account: Read only | `BITBUCKET_CLIENT_ID`, `BITBUCKET_CLIENT_SECRET` |
| Azure DevOps sign-in | Microsoft Entra app, platform Web, any directory and personal accounts | None beyond `openid profile` | `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` |
| Jira tickets | Atlassian OAuth 2.0 (3LO) app | Jira API: `read:jira-work`, `write:jira-work` | `JIRA_CLIENT_ID`, `JIRA_CLIENT_SECRET` |
| Slack messages | Slack app with incoming webhooks | `incoming-webhook` | `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET` |

A new Atlassian or Slack app works only for its owner's account or workspace until its distribution is turned on.

Also set `SESSION_SECRET` to a random value of at least 32 bytes. Set everything in Vercel Production, never commit credentials, and redeploy after a change. For another host, change the canonical origin in `api/auth.mjs` and `providers.mjs`. Alternate hosts redirect to the canonical origin.

Microsoft no longer accepts new Azure DevOps OAuth apps, so that sign-in uses Entra ID. Its secrets expire, so note the date.

Run `npm ci --ignore-scripts` and `node test.mjs` here for simulated checks. They contact no service. Then try approval, cancellation, sign-out and a fresh session on the production domain, and check that a signed-out browser cannot retrieve /workspace.html.

## Access

Any account on an enabled service may sign in. The server keeps only the username, ID and service name in an encrypted eight-hour cookie, and discards the sign-in token. Accounts on different services are separate, even for the same person.

A Jira or Slack connection is stored only in an encrypted cookie in the reviewer's browser, tied to the account that made it. Jira lasts about an hour and Slack eight hours. PRism sends a ticket or message only when the reviewer presses the button. Disconnecting or signing out clears the cookies. It does not remove the app from Jira or Slack, which the reviewer can do there.

Existing copied sessions cannot be individually revoked. Rotate SESSION_SECRET and redeploy to invalidate all sessions and connections.

The workspace uses one explanation without a reader selector. Sample checks reset on reload. The landing page includes a static source trace of Axum #3465 at `/#trace`, a real PRism review with an edited overview at `/#real` and the animated cache example at `/#flow`.

## Hosted reviews

The Review button sends the pull request link, a fixed `level` value that older versions of the service require and newer ones ignore, and the visitor's service and account ID to the [review service](../service/README.md). Set `REVIEWS_URL` to use another address. The link to run PRism on your computer only builds a command in the browser.

## Find reviews in the workspace

Use Ctrl+K or Cmd+K to find a page or a recent review by title, repository or number. Search runs locally against your loaded seven-day list. Overview counts open filtered lists. **Needs follow-up** includes changes suggested and investigations. Incomplete jobs are separate. **Brief** opens the selected completed report for handoff. Filters last only for the current session in this tab.

For optional browser checks, run `node web/workspace.browser.cjs` from the project root with Playwright and Chromium available. Set `CHROMIUM_PATH` to use a local browser executable. The test intercepts requests and uses synthetic reviews without credentials.
