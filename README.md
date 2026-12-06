# Shoreline Private Car — fare quotes

A small fare-quote desk for a private car service in Sarasota and North Venice, Florida. Enter the trip, see an itemized total from a rate card saved in the browser, then write the customer a text or an email. **Grok** writes that message when the server has an xAI API key. With no key, a built-in template does, and the screen says which one ran.

![Shoreline fare quote showing a $115.60 ride from North Venice to SRQ and a customer message](docs/screenshot.png)

The screenshot is the sample trip with the default rate card. The message is the built-in template, which is what you get before an API key is set.

## Features

- Trip inputs: customer name (optional), pickup, drop-off, miles, minutes, pickup date and time, passengers, sedan or SUV, round trip, airport pickup, extra stops, and wait time.
- A rate card (base, per mile, per minute, minimum, airport, per stop, wait, late-night percent and hours, SUV multiplier, round-trip discount) saved in `localStorage`.
- An itemized breakdown that adds up to the total, including a note when the party is larger than the car usually seats.
- **Write quote with Grok** sends the trip and the priced breakdown to the xAI chat completions API and returns a text message or an email, in a professional, warm, or brief tone.
- The API key stays on the server. If `XAI_API_KEY` is missing, the same button uses the built-in template and labels it.
- Copy the message to the clipboard.
- Works on a phone. No application dependencies. One command locally, and a Vercel config with no build step.

## How pricing works

Miles and minutes are **one way**. Money is calculated in integer cents, and the lines on the screen sum to the total.

```
metered     = base + miles × per-mile + minutes × per-minute
SUV         = round(metered × (SUV multiplier − 1))   // sedan skips this
extras      = airport + stops × per-stop + wait minutes × wait rate
late-night  = round((metered + SUV + extras) × percent / 100)
              when the pickup hour is inside the late-night window
one-way     = metered + SUV + extras + late-night
if one-way is under the minimum, raise it to the minimum

round trip  = one-way × 2 − round(one-way × 2 × discount / 100)
```

The late-night window **includes the start hour and stops before the end hour**. The default, 22 and 6, is 10:00 PM until 6:00 AM, so 10:00 PM is late and 6:00 AM is not. If the start hour is after the end hour, the window crosses midnight. If the two hours are the same, the surcharge is off.

The minimum is applied **after** the late-night surcharge. The round-trip discount is applied **after** doubling, so a discounted round trip can land under twice the minimum.

Passengers do not change the price. A sedan usually seats 3 and an SUV usually seats 6; a larger party is called out in the estimate and in the message.

Default rate card:

| Rate | Default |
| --- | ---: |
| Base fare | $15.00 |
| Per mile | $2.75 |
| Per minute | $0.45 |
| Minimum fare | $45.00 |
| Airport pickup | $15.00 |
| Per extra stop | $10.00 |
| Wait, per minute | $0.75 |
| Late-night surcharge | 20% from 10:00 PM until 6:00 AM |
| SUV multiplier | 1.25 on base, miles, and time |
| Round-trip discount | 10% |

The sample on the screenshot, a Tuesday afternoon sedan from North Venice to SRQ with one stop and 10 minutes of wait:

| Line | Amount |
| --- | ---: |
| Base fare | $15.00 |
| Distance, 24 mi × $2.75 | $66.00 |
| Time, 38 min × $0.45 | $17.10 |
| Extra stops, 1 × $10.00 | $10.00 |
| Wait time, 10 min × $0.75 | $7.50 |
| **Total** | **$115.60** |

The same trip is $140.13 in an SUV, $138.72 with the late-night rate, and $208.08 as a round trip after the 10% discount. A 1-mile, 5-minute sedan is $20.00 before the minimum and **$45.00** after it. The pricing rules live in [`lib/fare.js`](lib/fare.js) and are covered by unit tests.

## How Grok is used

**Write quote with Grok** posts the trip, the tone, the format, and the server's own itemized total to `POST /api/quote`. The handler prices the trip again with the same module the page uses, so the message cannot quote a total the rate card did not produce.

When `XAI_API_KEY` is set, the server calls the OpenAI-compatible chat completions API:

```
POST https://api.x.ai/v1/chat/completions
Authorization: Bearer $XAI_API_KEY
model: $XAI_MODEL or grok-4.7
```

The prompt tells Grok to use only the facts and dollar amounts in the trip sheet, to leave the total unchanged, and to write either a plain text message or an email whose first line is `Subject:`. The badge then reads **Written by Grok · grok-4.7** (or whichever model you set).

When the key is unset or blank, the server skips the network and returns the built-in template from [`lib/quoteTemplate.js`](lib/quoteTemplate.js). The badge reads **Built-in template**. A failed Grok call is shown as an error rather than silently swapped for the template, so you can tell the key path was attempted.

The browser never sees the key. Copy [`.env.example`](.env.example) to `.env` for local runs. On Vercel, set the variables in the project settings. A deployed quote endpoint with a live key is public, so put a spending limit on the key. Each server process also slows a burst to 20 Grok requests a minute per IP. That limit does not apply to the template.

## Run it locally

Node.js 20 or newer. There is nothing to install.

```bash
cp .env.example .env   # optional: add XAI_API_KEY
npm start
```

Open http://localhost:3000. `npm start` runs `node server.js`, which reads `.env` without overriding variables already set in the environment. The server listens on `127.0.0.1` and `PORT` (default `3000`). Set `HOST` if you need another interface.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `XAI_API_KEY` | No | Server-side key for `https://api.x.ai`. Omit it to use the template. |
| `XAI_MODEL` | No | Chat completions model. Defaults to `grok-4.7`. |
| `PORT` | No | Local port. Defaults to `3000`. |
| `HOST` | No | Local bind address. Defaults to `127.0.0.1`. |

Create a key at [console.x.ai](https://console.x.ai). Do not commit `.env`.

## Tests

```bash
npm test
```

`node --test` covers the fare math (rounding, minimum, SUV, late night, round trip, and lines that sum to the total), the template wording, the Grok request shape against `https://api.x.ai/v1/chat/completions`, the template fallback, and the local HTTP server.

## Deploy on Vercel

[`vercel.json`](vercel.json) selects the Other framework, an empty build command, and an empty output directory. Vercel serves the pages and `lib/fare.js` as static files and runs [`api/quote.js`](api/quote.js) as a Node function. There is no build.

1. Import this repository.
2. Add `XAI_API_KEY` and, if you want, `XAI_MODEL`.
3. Deploy.

The function allows 30 seconds for Grok to answer.

## Layout

| Path | Role |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The quote desk |
| `lib/fare.js` | Pure pricing |
| `lib/quoteTemplate.js` | Built-in text and email |
| `lib/grok.js` | xAI chat completions call |
| `api/quote.js` | Vercel route |
| `server.js` | Local static server and the same route |

Fraunces and Outfit are Latin subsets under the SIL Open Font License. See [`fonts/NOTICE.txt`](fonts/NOTICE.txt).

## License

[MIT](LICENSE).
