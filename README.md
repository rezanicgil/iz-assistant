# İz

İz is the assistant on [rezan.dev](https://www.rezan.dev/?lang=en&chat=1). Visitors ask it about my work in Turkish or English, by text or voice. I can take over a chat from my desk and answer in the same window. It has run on the site since 18 December 2026.

This is the code that runs there: the visitor's window, my desk, the API and the tests. The rest of the site stays in a private repository, and I copy İz from it.

![The visitor sees that Rezan joined the chat and reads his reply](docs/takeover.png)

*A fictional visitor on a local copy.*

## What happens to a question

1. **The browser prepares it.** Voice messages and PDFs become text on the visitor’s device. The recording and the file never leave it. Images are made smaller first. ([prepare.ts](iz/src/prepare.ts), [voice-worker.ts](iz/src/voice-worker.ts))
2. **The API checks the visitor.** It verifies a signed cookie, the origin and the visitor's choice about AI. Limits count by browser and by network address, because a cookie is easy to drop. ([iz.js](api/iz.js))
3. **It sets money aside.** Before each model call, a Redis script reserves an upper estimate of its cost. The real cost replaces the reservation afterwards. If the day's $1.50 or the month's $40 would be exceeded, no call is made. ([ai.mjs](api/_utils/iz/ai.mjs))
4. **The model drafts an answer** and names the records it used. It has no tools and cannot open a form, a calendar or a link by itself.
5. **The server checks the draft** against those records. A draft with an unknown source, a number that the records do not have, a link or personal data is not sent. ([check.mjs](api/_utils/iz/reply-check/check.mjs))

Buttons such as "Meet Rezan" skip steps 3 to 5. Their text is fixed, so they are free and need no permission for AI.

## Taking over a chat

- The window and the desk each open a WebSocket with a ticket that works once and expires after 20 seconds. ([realtime.mjs](api/_utils/iz/realtime.mjs))
- The socket only says that something changed. Messages are read over HTTPS, where every request is authorised again. A lost connection falls back to polling. ([channel.ts](iz/src/channel.ts))
- İz stops answering when I join. The visitor sees who is writing.
- Saved chats are encrypted with AES-256-GCM. Each record is bound to its own key, so it cannot be moved into another chat. They expire within 30 days. ([core.mjs](api/_utils/iz/core.mjs), [records.mjs](api/_utils/iz/records.mjs))

![My desk with the same chat](docs/desk.png)

## How often it is wrong

I asked the live assistant 30 new questions: 26 answers were right, 3 were wrong and 1 was held back although the records had the answer. The questions, the answers and the verdicts are in [iz-reply-check](https://github.com/rezanicgil/iz-reply-check), with a separate test of step 5. Two AI graders gave the verdicts, no person has.

## Limits

- The check in step 5 compares numbers, sources and links. It cannot see that a sentence without a number is false.
- The first voice message downloads up to 107 MB.
- The daily limit is shared by all visitors. When it is reached, İz shows its menu and the contact form only.
- The desk is made for one person and is in Turkish.

## Run it

You need Node.js 22.12 or later, Docker, and Chrome or Firefox.

```bash
docker compose up -d       # Redis
npm ci
npm run build
npm start                  # visitor on localhost:3000, desk on localhost:3000/desk
```

The menu, the forms and live chat work without an account. For free questions, put your own `IZ_ANTHROPIC_API_KEY` in `.env`. For voice messages, run `npm run speech-model` once.

```bash
npm test                                    # without Redis, one test is skipped
IZ_LOCAL_REDIS_PORT=6379 npm test           # with live chat, tickets and reload
npm run smoke                               # a takeover in a real browser, server running
```

The [Tests](.github/workflows/tests.yml) workflow runs all of them.

## Where to look

| Path | Contents |
| --- | --- |
| [api](api) | The endpoint, the socket and the server code |
| [api/_utils/iz/reference.json](api/_utils/iz/reference.json) | The instructions and the records about my work |
| [iz/src](iz/src) | The visitor's window, in Preact |
| [iz/operator](iz/operator) | The desk |
| [tests](tests) | Tests copied from the site |
| [dev](dev) | The local server and the browser test, which exist only here |

One personal record and the instruction about it are left out of `reference.json`. Everything else is what the site runs. The site's change history is not included.

I used AI tools to write the code. I decided what İz should do, tried it on the live site and chose what to fix.
