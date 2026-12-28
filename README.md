# AdTsek-ShellKit

**Know which ads really pay off.**

AdTsek-ShellKit is a small open-source starter for ad tracking. It connects the ad someone clicked to the payment they made, and sends the result to Slack and email. It uses TypeScript, Supabase and n8n.

**See it working first:** [adtsek.sftkit.com](https://adtsek.sftkit.com) is a live demo with made-up data. This repository is a starter with the code behind the idea.

## Status

**Version 0.1.0 is a starting point for your own project, not a finished product.** One copy serves one business.

| Tested                                            | Written, but not yet tried with a real account | Not included          |
| ------------------------------------------------- | ---------------------------------------------- | --------------------- |
| Matching, reports and all calculations            | Payments from Whop                             | A dashboard or login  |
| Saving to a Supabase database                     | Ad spend from Meta                             | An AI chatbot         |
| Handing messages to n8n, and all three workflows  | Delivery by Slack and Resend                   | Other payment systems |

## The problem

An ad platform knows what an ad cost. A payment system knows who paid. Neither knows that _this_ payment came from _that_ ad, so businesses guess where to spend their money.

## The idea: one ID

Everyone who clicks an ad gets a lead ID, such as `LEAD-7K2MPX`. The ID goes with them into the checkout and comes back with the payment.

```mermaid
flowchart LR
  A[Ad click] -->|gets a lead ID| B[Website]
  B -->|lead ID in the checkout| C[Payment]
  C -->|lead ID comes back| D[AdTsek-ShellKit]
  D --> E[(Supabase)]
  D --> F[n8n]
  F --> G[Slack]
  F --> H[Email]
```

In words: your website asks for a lead ID when someone arrives. The payment brings the ID back. The app finds the ad that belongs to it, saves the sale in Supabase and gives n8n a message to deliver.

**Return on ad spend (ROAS)** is the main number: $300 of sales from $100 of ads is 3.0x.

## Quick start

You need Node 22.18 or newer. No account, API key or internet connection is needed after the installation.

```sh
git clone https://github.com/andrewsalvadr/AdTsek-ShellKit.git
cd AdTsek-ShellKit
npm install
npm run example
```

[The example](examples/quick-start.ts) follows one customer from the click to the report. It runs the real code with made-up data, and ends like this:

```text
Ad report: Corner Cup Coffee, 2027-01-08 to 2027-01-14
Ad spend: $20
Sales from ads: $60
Return on ad spend (ROAS): 3.0x
Other sales: $0
Money kept after refunds: $60
• Barista class, 20% off: spent $20, sold $60, ROAS 3.0x
```

## Use it with your own accounts

Follow the [setup guide](docs/setup.md). It goes one service at a time, and the app works after each step.

| Service  | What it does                      | Needed?                                 |
| -------- | --------------------------------- | --------------------------------------- |
| Supabase | Saves the leads, sales and spend  | Yes                                     |
| Whop     | Tells the app about payments      | Yes                                     |
| n8n      | Keeps the time, delivers messages | No. Messages are printed in the terminal |
| Slack    | Shows messages to the team        | Only with n8n                           |
| Resend   | Sends the emails                  | No                                      |
| Meta     | Tells the app what the ads cost   | No. Without it, there is no ROAS        |

## What happens when someone pays

```mermaid
sequenceDiagram
  participant Whop
  participant App as AdTsek-ShellKit
  participant DB as Supabase
  participant n8n
  participant Team as Slack and email
  Whop->>App: Signed payment message
  App->>App: Is it genuine? Is it readable?
  App->>DB: Which ad belongs to this lead ID?
  App->>DB: Save the payment, once
  App->>n8n: Message for the team
  App-->>Whop: Saved
  n8n->>Team: New sale
```

In words: the app first checks the signature, so nobody can invent a payment. Whop sometimes sends the same message twice, and the database refuses the second one. If n8n is off, the payment is still saved.

## The three n8n workflows

| Workflow                                                 | Starts                | Does                                         |
| -------------------------------------------------------- | --------------------- | -------------------------------------------- |
| [01 Daily report](n8n/workflows/01-daily-report.json)     | Every day at 8:00     | Copies the ad spend, then sends the report   |
| [02 New sale](n8n/workflows/02-new-sale.json)             | When a payment is saved | Tells the team which ad brought the sale   |
| [03 Error alert](n8n/workflows/03-error-alert.json)       | When 01 or 02 fails   | Posts the step and the error in Slack        |

The app does the math and writes the texts. n8n only keeps the time and delivers.

## Folders

```text
src/
  engine/      the rules: matching, money, dates, texts. No internet, no database
  pipeline/    the steps, in order. Each file is one job
  adapters/    the connections: Supabase, n8n, Meta
  app.ts       the web addresses
  config.ts    the settings, checked when the server starts
  server.ts    starts everything
n8n/           three workflows, and n8n for your own computer
supabase/      the tables, and who may use them
examples/      one customer, from the click to the report
tests/
docs/setup.md  step by step with your own accounts
```

New here? Read [`examples/quick-start.ts`](examples/quick-start.ts), then [`src/app.ts`](src/app.ts), then the files in [`src/pipeline`](src/pipeline). Every function has a comment that says what it does.

## Web addresses

| Address               | Who calls it          | What it does                           |
| --------------------- | --------------------- | -------------------------------------- |
| `GET /health`         | Anyone                | Says that the server is running        |
| `POST /webhooks/whop` | Whop                  | Receives payments and refunds          |
| `POST /leads`         | Your website's server | Creates a lead ID                      |
| `POST /spend/sync`    | n8n                   | Copies the ad spend of the last 7 days |
| `GET /report?days=7`  | n8n                   | Gives the report and its numbers       |

The last three need your secret in the header `x-adtsek-secret`.

## Change or replace a part

Each outside service sits behind a short description in [`src/adapters/types.ts`](src/adapters/types.ts). To replace one, write a new file that fits the description and use it in [`src/server.ts`](src/server.ts). The rules don't change.

| I want to                      | I change                                                       |
| ------------------------------ | -------------------------------------------------------------- |
| Use another database           | A new `Store`                                                  |
| Send messages another way      | A new `Messenger`                                              |
| Add Google or TikTok ads       | A new `SpendSource`                                            |
| Change the wording             | `src/engine/messages.ts`                                       |
| Change when an ad gets credit  | `src/engine/attribution.ts`                                    |
| Use another payment system     | The two `whop` files in `src/engine` and `receive-payment.ts` |

## Growing

- The server keeps nothing in memory, so you can run several copies next to each other.
- The database makes sure a payment is saved once, even when two copies receive it at the same moment.
- Long lists are read in pages, so a report stays complete after 1,000 sales.
- The app uses the standard `Request` and `Response`, so `createApp` also fits inside Next.js or a serverless function.

## Security

- **Keys** belong in `.env`, which Git ignores. [`.env.example`](.env.example) holds only the names.
- **The database** is closed to browsers. Only your server can use it, with the secret key.
- **Customer details** such as names and emails are not saved. The app keeps the IDs, amounts, dates and ad names.
- **Workflows** contain the names of the keys they need, never the keys.

Before you use it for a real business, put it behind https, make backups and test it with Whop's sandbox. Found a security problem? Please use GitHub's private vulnerability reporting, and leave out real keys and customer data.

## Limits

- One currency. Payments in another currency are saved, but the report leaves them out and says so.
- ROAS uses sales before refunds. The report shows the money kept after refunds separately.
- A customer who clicks on their phone and pays on their laptop can't be matched, because the lead ID stays on the phone.

## Testing

`npm run verify` checks the types, runs the tests and runs the example. It contacts no outside service. The Supabase check is skipped unless you [give it a test database](tests/store.test.ts).

## License

[MIT](LICENSE)
