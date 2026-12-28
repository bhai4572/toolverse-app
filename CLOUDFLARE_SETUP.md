# Cloudflare Pages Setup — ToolVerse URL Shortener (`SHORT_LINKS_KV`)

ToolVerse's production URL Shortener (`functions/api/shorten.js` and `functions/s/[code].js`) stores short-code mappings in Cloudflare Workers KV.

## Required Dashboard Steps

1. **Create a KV Namespace**
   - Open **Cloudflare Dashboard → Storage & Databases → Workers KV**.
   - Click **Create a namespace**.
   - Name: `TOOLVERSE_SHORT_LINKS` (or `SHORT_LINKS_KV`).
2. **Bind the KV Namespace to Cloudflare Pages (`toolverse-app`)**
   - Open **Workers & Pages → `toolverse-app` → Settings → Bindings**.
   - Click **Add → KV namespace**.
   - **Variable name:** `SHORT_LINKS_KV` (exact name required by `functions/api/shorten.js` and `functions/s/[code].js`).
   - **KV namespace:** Select the namespace created in Step 1.
   - Repeat for **both Production and Preview** environments.
3. **Optional: Click Analytics (Disabled by Default)**
   - Click analytics are disabled by default to stay well within the KV Free Tier (`1,000` writes/day).
   - To enable later, add Environment Variable `ENABLE_KV_CLICK_ANALYTICS=true` under **Settings → Variables and Secrets**.
4. **Recommended: Global Edge Rate Limiting (Zero KV Writes)**
   - Open **Zone (`toolverse.baby`) → Security → WAF → Rate limiting rules**.
   - Match: `URI Path equals /api/shorten` AND `Method equals POST`.
   - Limit: `20` requests per `1 minute` per IP → Action: `Block` (`429`).
5. **Redeploy**
   - Trigger a new deployment (push to `main` or **Deployments → Retry deployment**) so Cloudflare Pages activates the new binding.

## Post-Setup Verification
- `GET https://toolverse.baby/api/shorten?health=1` → `200 {"ok":true}`
- `POST https://toolverse.baby/api/shorten` with `{"url":"https://example.com"}` → `201` with `shortUrl`
- `GET https://toolverse.baby/s/<code>` → `302` redirect to `https://example.com`
- `GET https://toolverse.baby/s/doesnotexist999` → `404`

