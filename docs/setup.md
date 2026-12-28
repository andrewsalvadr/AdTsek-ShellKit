# Setup guide

Do the steps in order. The app works after step 2, and each later step adds something.

| Step                                     | You get                              |
| ---------------------------------------- | ------------------------------------ |
| [1. Supabase](#1-supabase)               | A place to save everything           |
| [2. The app](#2-the-app)                 | A running server                     |
| [3. Your website](#3-your-website)       | Lead IDs for visitors                |
| [4. Whop](#4-whop)                       | Payments matched to ads              |
| [5. n8n and Slack](#5-n8n-and-slack)     | Messages for the team                |
| [6. Email](#6-email-optional)            | The same messages by email           |
| [7. Meta](#7-meta-optional)              | The return on ad spend (ROAS)        |

## 1. Supabase

1. Create a project at [supabase.com](https://supabase.com). The free plan is enough to start.
2. Open **SQL Editor**, paste everything from [`supabase/schema.sql`](../supabase/schema.sql) and click **Run**.

You now have four tables: `leads`, `payments`, `refunds` and `ad_spend`.

## 2. The app

```sh
npm install
cp .env.example .env
```

Fill in `.env`:

| Setting                                  | Where to find it                                                        |
| ---------------------------------------- | ----------------------------------------------------------------------- |
| `BUSINESS_NAME`, `CURRENCY`, `TIME_ZONE` | Your own business. For Meta, use the time zone of the ad account        |
| `ADTSEK_SECRET`                          | Make one with `openssl rand -hex 32`                                    |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY`    | Supabase → **Project Settings** → **API Keys**                          |
| `WHOP_WEBHOOK_SECRET`                    | Step 4. Until then, type any 16 characters                              |

```sh
npm start
```

Open <http://localhost:3300/health>. It should say `ok`. If a setting is wrong, the server names it and stops.

## 3. Your website

**First, tag your ads.** In Meta Ads Manager, open the ad and put this in **URL parameters**. Meta fills in the numbers:

```text
utm_source=facebook&utm_campaign={{campaign.id}}&utm_content={{ad.id}}
```

**Then ask for a lead ID** when someone arrives. Do this on your website's server, never in the browser, because the secret must stay private:

```js
const response = await fetch("http://localhost:3300/leads", {
  method: "POST",
  headers: { "x-adtsek-secret": process.env.ADTSEK_SECRET },
  body: JSON.stringify({ url: fullAddressTheyLandedOn }),
});
const { leadId } = await response.json();
```

Remember the ID for that visitor, for example in a cookie. Ask once per visitor, not on every page.

## 4. Whop

1. Create the checkout through Whop's API, and put the lead ID in its metadata: `{ "lead_id": "LEAD-7K2MPX" }`.
2. In Whop, open **Developer** → **Create webhook**:
   - Address: `https://your-server/webhooks/whop`
   - Events: `payment.succeeded`, `refund.created` and `refund.updated`
3. Copy the webhook's secret into `WHOP_WEBHOOK_SECRET` and start the app again.

Whop can't reach `localhost`. To try it on your own computer, use a tunnel such as Cloudflare Tunnel or ngrok.

**Try it in Whop's sandbox before you use real money.** Check that the payment arrives with the lead ID. When it does, the app answers `"detail": "matched"`.

## 5. n8n and Slack

You need [Docker](https://www.docker.com/products/docker-desktop/).

**Create a Slack bot**

1. In Slack, make a public channel named `#ad-reports`.
2. Open [api.slack.com/apps](https://api.slack.com/apps) → **Create New App** → **From a manifest**, and paste this:

   ```json
   {
     "display_information": { "name": "AdTsek" },
     "features": { "bot_user": { "display_name": "AdTsek" } },
     "oauth_config": { "scopes": { "bot": ["chat:write", "chat:write.public"] } }
   }
   ```

3. Install it, open **OAuth & Permissions** and copy the **Bot User OAuth Token**. It starts with `xoxb-`.

**Start n8n**

```sh
npm run n8n:start
```

Open <http://localhost:5678> and create the owner account. It stays on your computer.

**Add the keys.** Create three credentials with exactly these names, because the workflows look for them:

| Name            | Type        | Fill in                                                              |
| --------------- | ----------- | -------------------------------------------------------------------- |
| `AdTsek secret` | Header Auth | Name: `x-adtsek-secret`. Value: your `ADTSEK_SECRET`                 |
| `AdTsek Slack`  | Slack API   | Access token: the `xoxb-` token                                      |
| `AdTsek Resend` | Header Auth | Name: `Authorization`. Value: `none` for now. Step 6 changes it      |

**Load the workflows** after the keys, so n8n connects them for you:

```sh
npm run n8n:import
```

1. In `.env`, set `N8N_URL=http://localhost:5678` and start the app again.
2. In n8n, open **AdTsek 01 Daily report** and run it with **Run now**. The report appears in Slack.
3. Click **Publish** on all three workflows. They work only while n8n and the app are running.

Importing again replaces changes that you made to these workflows in n8n.

## 6. Email (optional)

1. Create a key with **Sending access** at [resend.com/api-keys](https://resend.com/api-keys).
2. In n8n, change the value of `AdTsek Resend` to the word `Bearer`, a space, and then the key.
3. In `.env`, set `EMAIL_TO` and start the app again.

The test sender only delivers to the address of your own Resend account. To send to others, add your domain in Resend and change `EMAIL_FROM`.

## 7. Meta (optional)

1. Create an access token with the `ads_read` permission in [Meta for Developers](https://developers.facebook.com). For daily use, choose a system user token, because normal ones run out.
2. In `.env`, set `META_ACCESS_TOKEN` and `META_AD_ACCOUNT_ID`, only the numbers without `act_`. Start the app again.
3. Run **AdTsek 01 Daily report** in n8n. The report now shows what each ad cost.

The ad account must use the same currency as `CURRENCY`.

## Something doesn't work?

| You see                              | Try this                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------- |
| `Check your .env file`               | Fix the settings in the list                                                                |
| `wrong_secret`                       | `ADTSEK_SECRET` must be the same in `.env`, n8n and your website                            |
| `wrong_signature`                    | Copy `WHOP_WEBHOOK_SECRET` again. Check the clock of your computer                          |
| `"detail": "no_lead_id"`             | The checkout was created without `lead_id` in its metadata                                  |
| `"detail": "lead_has_no_ad"`         | The address had no ad tags. Check step 3                                                    |
| `the message was not sent`           | n8n is off, `N8N_URL` is wrong, or workflow 02 isn't published. The payment itself is saved |
| `permission denied` or `not find the table` | Run `supabase/schema.sql` again in a new project, and use the **secret** key         |
| `Meta answered 400` or `401`         | The token has run out, misses `ads_read`, or the account number is wrong                    |
