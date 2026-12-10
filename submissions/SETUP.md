# Switching on "Add an event"

Everything is built. These steps connect it to accounts only you can create. About 30 minutes.

1. **Cloudflare account** (free): sign up at cloudflare.com.
2. **Turnstile** (the bot check): Cloudflare dashboard → Turnstile → Add widget. Domain: `project-weft.com`. Copy the **site key** and the **secret key**.
3. **KV store**: Workers & Pages → KV → Create a namespace called `weft-kv`.
4. **GitHub token**: GitHub → Settings → Developer settings → Fine-grained tokens → Generate. Repository access: only `weft`. Permissions: Contents (read and write), Pull requests (read and write). Copy the token.
5. **The Worker**: Workers & Pages → Create → Worker. Name it `weft-submit`. Replace its code with `submissions/worker.js` and deploy.
   - Settings → Bindings → add KV namespace: variable name `WEFT_KV`, namespace `weft-kv`.
   - Settings → Variables: `TURNSTILE_SECRET` (secret), `GITHUB_TOKEN` (secret), `GITHUB_REPO` = `hemamaskowitz-png/weft`, `SITE` = `https://project-weft.com`.
   - Optional, to confirm emails: `RESEND_KEY` and `MAIL_FROM` (needs a resend.com account and two DNS records on project-weft.com in cPanel).
6. **The page**: in `submit.html`, fill in `WORKER_URL` (the Worker's address) and `TURNSTILE_SITEKEY`, then upload it.

Reviewing: a new member's first three additions arrive as pull requests in the GitHub repo. Merge to publish, close to turn down. After three are accepted, theirs publish straight away. The GitHub Action rebuilds `data/additions/index.json` each time.

Check the current Cloudflare, GitHub and Resend screens as you go: menus move, and these steps were written in December 2026.
