# Changes

What worked before a date and does not after it. Newest first.

## 2026-11-04 — D1 rejects query results larger than 50 MB

- id: `d1-query-result-50mb` · area: cloudflare · date from the vendor (to the day) · announced 2026-10-30
- before: A very large result could be returned.
- after: A query whose result is larger than 50 MB fails with: D1 query result exceeded the maximum response size limit of 50 MB.
- affected: Exports and unbounded SELECTs on large tables.
- do: Page the query (LIMIT with a key cursor) or select fewer columns.
- evidence: vendor changelog, checked 2026-12-22 — Read the changelog entry. Sources: https://developers.cloudflare.com/changelog/post/2026-10-30-query-result-size-limit/

## 2026-03 — Hacker News restricts Show HN posts from accounts new to the site

- id: `hn-show-hn-new-accounts` · area: hacker-news · date from secondary reports (to the month)
- before: A new account could submit a Show HN.
- after: Accounts new to the site are sent to a notice (Update re Show HNs) saying Show HNs are temporarily restricted because of a large influx from users not yet familiar with the site. The notice gives no date, karma number or account age.
- affected: Anyone planning a Show HN from an account with little history.
- do: Post from an account that has taken part on the site; the notice asks newcomers to get to know the community first.
- evidence: vendor notice, checked 2026-12-22 — Read the notice page (a stored copy dated 2026-12-19) and the search summary of the discussion thread on the same site. Sources: https://news.ycombinator.com/showlim https://news.ycombinator.com/item?id=47300329
- not checked: The start month comes from the discussion thread and third-party write-ups, not from the notice itself. Which accounts count as new is not published.

## 2026-02-11 — Workers Paid lost the 1000-subrequest cap; Free did not change

- id: `workers-subrequest-limit` · area: cloudflare · date from the vendor (to the day)
- before: Every Worker invocation was limited to 1000 subrequests.
- after: Paid Workers no longer have that limit (a lower one can be set in the configuration). Free Workers stay at 50 external subrequests and 1000 to Cloudflare services per invocation.
- affected: Code written around the old cap, and anyone reading older posts that give 1000 as the limit for every plan.
- do: On the free plan keep fan-out under 50 external requests per invocation; batch the rest.
- evidence: vendor changelog, checked 2026-12-22 — Read the changelog entry. Sources: https://developers.cloudflare.com/changelog/2026-02-11-subrequests-limit

## 2025-12-09 — npm classic tokens stopped working

- id: `npm-classic-tokens-revoked` · area: npm · date from the vendor (to the day)
- before: A classic npm token in a CI secret could publish.
- after: All classic tokens are permanently revoked; they cannot be recreated or recovered. Creating new ones was disabled on 2025-11-05.
- affected: Any pipeline that still publishes with a classic token.
- do: Switch to trusted publishing (recipe npm-oidc-publish) or a granular access token.
- evidence: vendor changelog, checked 2026-12-22 — Read both changelog entries. Sources: https://github.blog/changelog/2025-12-09-npm-classic-tokens-revoked-session-based-auth-and-cli-token-management-now-available/ https://github.blog/changelog/2025-11-05-npm-security-update-classic-token-creation-disabled-and-granular-token-changes/

## 2025-11-05 — npm write tokens live at most 90 days

- id: `npm-granular-token-90-days` · area: npm · date from the vendor (to the day)
- before: A granular token with write access could be created with no expiry.
- after: Existing granular tokens with write permission are capped at 90 days, and new ones enforce two-factor authentication by default (a Bypass 2FA option exists for CI).
- affected: Pipelines that publish with a stored granular token: it now expires and has to be rotated.
- do: Use trusted publishing where the CI provider supports it; otherwise schedule the rotation.
- evidence: vendor changelog, checked 2026-12-22 — Read the changelog entry. Sources: https://github.blog/changelog/2025-11-05-npm-security-update-classic-token-creation-disabled-and-granular-token-changes/
