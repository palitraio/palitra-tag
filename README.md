# Palitra Tag

Client-side script that collects browser events for the Palitra platform. Also known as Palitra Pixel — endpoint paths retain the historical `/pixel/` prefix for stability.

## What it does

- Sends browser events (`page_view`, `purchase`, etc.) to `POST /api/v1/pixel/collect`.
- Resolves traffic source on the client side before sending. Priority: `palitra` URL parameter → `plt||` prefix in `utm_content` → plain UTM parameters → `document.referrer` → direct.
- After capturing the `palitra=` parameter, strips it from the address bar via `history.replaceState` — 3 seconds after the page `load` event, so other counters on the page (e.g. Yandex Metrika, call tracking) still read the original landing URL. Event payloads report the page URL without `palitra=`.
- Source fields are fixed at the session entry point and inherited by every subsequent event in the session. A session ends after 30 minutes without events; an arrival from a different campaign (`palitra=`, `plt||` or UTM) starts a new one.
- Keeps a visitor id and the session in first-party cookies (below) and sends `palitra_id` and `session_id` with every event, plus `user_id` once `identify` has been called.
- Fetches project configuration from `GET /api/v1/pixel/config` (cookie/localStorage keys from connected analytics connectors).
- Automatically reads user identifiers from cookies/localStorage and sends them as `linked_ids`.
- Supports manual identity linking via `palitra('link', idType, idValue)`.

## Install

Paste before `</head>` on every page you want to track. Both URLs come from your project's
install screen: the tag is served by your own installation, so there is no shared address.
Replace `ptok_YOUR_PUBLIC_TOKEN` with the token from the same screen.

```html
<script>
  (function(w,d,s){
    w.PalitraObject=s;w[s]=w[s]||function(){(w[s].q=w[s].q||[]).push(arguments)};
    var e=d.createElement('script');e.async=1;e.src='https://tag.example.com/palitra.js';
    d.head.appendChild(e);
  })(window,document,'palitra');
  palitra('init','ptok_YOUR_PUBLIC_TOKEN',{endpoint:'https://app.example.com/api/v1/pixel'});
</script>
```

`endpoint` may be omitted when the tag and the API share a host — it then defaults to the
origin the script itself was loaded from.

Each installation publishes `dist/palitra.js` wherever it wants to serve it from; this
repository builds the file and does not deploy it anywhere.

### API

```js
palitra('identify', 'user-id');               // link anonymous sessions to a real user
palitra('link', 'ga4_client_id', 'value');    // attach external analytics IDs
// init sends page_view automatically.

// GA4-shaped ecommerce event: known fields and items[] are sent as
// structured top-level data; any other keys ride along in properties.
palitra('event', 'purchase', {
  value: 5900,
  currency: 'RUB',
  transaction_id: 'ord-7788',
  coupon: 'SUMMER',
  shipping: 0,
  tax: 983,
  items: [
    { item_id: 'sku-1', item_name: 'Sneakers', price: 5900, quantity: 1, item_brand: 'Acme' }
  ]
});
```

## Cookies

The tag writes two first-party cookies on the site's registrable domain (`example.com` for
`www.example.com`, found by trying the shortest domain the browser accepts), so subdomains of
one site share them. Both are `Path=/`, `SameSite=Lax`, and `Secure` on https. Their names end
in `<scope>`, eight hex characters derived from the public token, so projects whose sites share
a registrable domain keep separate cookies.

| Cookie | Holds | Lifetime |
| --- | --- | --- |
| `_plt_id_<scope>` | random visitor id, sent as `palitra_id` | 1 year, renewed on every event |
| `_plt_ses_<scope>` | session id (sent as `session_id`) and the session's traffic source | 30 minutes, renewed on every event |

Safari keeps cookies written by a script for at most 7 days, and for 24 hours when the visitor
arrived from a link with tracking parameters (an ad click). When cookies are blocked, both
values live in memory for the page's life. `identify` keeps the user id in `localStorage`
(`_plt_uid`); `link` keeps its ids there too (`_plt_links`).

## Authentication

The public pixel token is passed via the `X-Palitra-Pixel-Token` header or the `?token=` query parameter. `project_id` is intentionally absent from the URL — the project is resolved from the token.

## Limits

- Payload ≤ 64 KB.
- Rate limits: 50 RPS per IP, 1,000 RPS per project.

## Local development

Use Node.js 22 or newer and the pnpm version in [package.json](package.json).

```sh
pnpm install --frozen-lockfile
pnpm check
python3 -m http.server 8080 --bind 127.0.0.1
```

`pnpm check` runs type checks, lint, tests and the build. Open the
[example](http://127.0.0.1:8080/examples/) and click **Track purchase**.
The [example page](examples/index.html) loads `/dist/palitra.js` and targets a local
API on port 8000. Replace the placeholder token with a test project's public token
to verify ingestion. Use `pnpm dev` to rebuild the script as you edit it.

## License

[MIT](./LICENSE) © Palitra
