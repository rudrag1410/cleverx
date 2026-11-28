# Take-home: panel-service

Thanks for taking the time. This is a small slice of the kind of work we do at CleverX:
a live product, an older codebase you did not write, real money and real participants.

**Time: 4 hours at most.** The five parts below are in priority order. If you run out
of time, stop and tell us what is left: the first parts done properly and checked are
worth more than all five rushed.

## How we assess this, so you can spend your time well

We work with AI coding agents every day and we expect you to use one here. A good agent
can write most of this code. So working code is the starting point, not the result.
What we are hiring is the person directing the agent:

- **You own every line you send us.** In the next round we pick parts of your diff, ask
  you to explain them, and ask you to change them live. We do not say which parts in advance.
- **We read your change the way we read a pull request:** every line. Send the smallest
  change that is right. Code you cannot explain, or do not need, counts against you.
- **If you find other problems while you work,** fix the ones that put customers' data
  or money at risk, and tell us about the rest in `DECISIONS.md`. Fixing those is part
  of the job, not unneeded code.
- **We look at how you checked the work,** not only at whether it passes.

## Getting started

1. Get the code into a fresh folder with nothing personal in it: unzip the file we
   sent, or use **Code → Download ZIP** on GitHub. Please do not fork the repo. A fork
   is visible to everyone, including other candidates.
2. Run `git init`, then commit the untouched code as your first commit.
3. Follow `README.md` to run the API, the tests and the dashboard.

Treat it like a codebase you joined this week. The people who wrote it have left.

## The work

### 1. A customer reported a bug

> **From:** Dana Whitfield, Northwind Labs
>
> Our study "Checkout redesign — round 2" had a quota of 50, but the dashboard shows 53
> completes. Two of our participants also told us they were paid twice, and the charges
> on our account do not add up. Can you fix this and tell us what happened?

Find out what happened and fix it so it cannot happen again. Dana's account is in the
seed data (`dev-token-dana`).

You do not have to repair the data that is already wrong. Tell us what you found in it
and what you would do about it, for Dana and for anyone else affected. If you write
anything to find or repair it, include it.

### 2. Let researchers reject a completed response

Researchers sometimes get a response they cannot use, for example someone who gave the
same answer to every question. They need to reject it and get another participant in its place.

```
POST /api/studies/:id/responses/:responseId/reject
Authorization: Bearer <researcher token>

{ "reason": "Gave the same answer to every question" }
```

On success, answer like the other routes do:

```
{ "ok": true, "data": { "response": { "_id": "...", "status": "rejected", "rejectionReason": "...", "rejectedAt": "..." } } }
```

Rules:

- Only a completed response can be rejected. `reason` is required, 1 to 500 characters.
- The participant's payout is taken back in full and the researcher's charge is refunded in full.
- Every money movement gets a ledger entry, and the money rules in `docs/DATA.md` hold
  afterwards.
- The slot is freed, so another invited participant can complete the study. If the study
  had closed itself because it reached its quota, it accepts completions again.
- A rejected response no longer counts as a complete anywhere.
- Calling it twice, or twice at the same moment (a double click), rejects once and moves
  the money once.

Some things we have left open on purpose. Decide, and tell us your decision:

- The participant has already cashed out and their wallet is lower than the payout.
- The researcher closed the study by hand before rejecting.
- A rejected participant submits the survey again.

### 3. The studies page is slow

`GET /api/studies` takes seconds for Dana's account. Our larger customers have thousands
of studies, and for them the dashboard never finishes loading. Make the API and the
list in the dashboard work for an account that size.

`npm run dev:large` adds a customer with 3,000 studies (`dev-token-large`), so you can
measure before and after. To open the dashboard as that customer, start it with
`VITE_API_TOKEN=dev-token-large npm run dev` in `web/`.

- Keep the API's default response exactly as it is (same fields, all of the
  researcher's studies). You may add opt-in parameters.
- In the dashboard a researcher can search their studies by title and page through them.

### 4. A second report from Dana

> Two more things about the dashboard. Sometimes the table shows participants from a
> study I looked at earlier, under the title of the study I have open now. I nearly
> messaged the wrong people. And it gets worse the longer I leave the dashboard open: by
> the afternoon the table flickers between studies and my laptop fan is running.

Find out what is happening in `web/` and fix it so it cannot happen again. Tell us the
causes and how you confirmed each one.

### 5. The study page

Build the study page shown in `docs/mockups/study-page.html` (open the file in a
browser). On it a researcher can:

- see how full the study is: completes out of quota, and clearly when it is over quota;
- see the counts by status, and filter the table by status;
- reject a completed response, with a reason, in a dialog;
- see which responses were rejected, why and when.

It has to behave well, not only look right:

- **It stays current.** While a researcher has the page open, its numbers are never more
  than about 15 seconds old. A refresh never undoes something they just did, and never
  closes or clears a dialog they are typing in. A tab nobody is looking at does not keep
  asking the server.
- **Everything on the screen agrees.** After a rejection the row, the counts, the quota
  bar and the study's line in the list all show what the server says.
- **Reject is safe to use.** The reason is required, 1 to 500 characters. A double click,
  or Enter pressed twice, sends one request. A failure is shown inside the dialog and
  the reason is kept. Escape and Cancel close the dialog. All of it works with the
  keyboard alone.
- **Reloading the page, or the browser's back button, keeps the researcher where they
  were:** the same study and the same filter.
- Loading, empty and failure states, as in the mockup.

Left open on purpose. Decide, and tell us your decision:

- A teammate rejects the same response while your dialog is open.
- A study has more responses than the API returns in one call (`MAX_RESPONSES_PER_PAGE`).
- The study a researcher has open is no longer in the list they are looking at (they
  searched, or went to another page).

We care about it working correctly more than how it looks.

## Ground rules

- **Stack:** plain JavaScript, as the repo is. Please do not convert it to TypeScript or
  swap the framework, database or test runner.
- **Keep these stable.** We run our own tests against your submission, on more than one
  copy of the service at once (see "Production" in the README):
  - `src/app.js` exports `createApp()`, and `src/db.js` exports `connect(uri)`.
  - The collections and fields in `docs/DATA.md`.
  - The request and response shapes of the existing routes.
  - **Indexes are declared on the Mongoose schemas.** Our tests start from an empty
    database, call `connect(uri)`, and then build every index your schemas declare
    before they send a request. How indexes get built in production is for you to
    decide and tell us.
  - `npm install` followed by `npm test` works on a clean checkout with Node 20+.
  - **The labels on the dashboard.** We also drive your dashboard with a browser, and
    find things by what a screen reader would read:
    - each study in the list is a button whose name starts with the study's title; the
      search field is labelled "Search studies";
    - the study page shows the text "N of M completes" (for example "51 of 50 completes");
    - the filters are tabs (`role="tab"`) named All, Completed, Started, Invited,
      Rejected and Screened out (a count after the name is fine);
    - each response is a table row that contains the participant's name; a rejected row
      contains the word "rejected" and the reason;
    - the button in a row is "Reject"; the dialog has `role="dialog"` and the name
      "Reject response"; its field is labelled "Reason"; its buttons are "Cancel" and
      "Reject response";
    - a failure is shown in an element with `role="alert"`, and the button to retry is
      "Try again".
- **No new packages in `web/`.** React and the browser are enough for this. `web/` has
  no test runner and we do not expect you to add one: show us how you checked the
  dashboard instead.
- **Use the AI coding agent you use every day** (Claude Code, Cursor, Codex or another).
- **Commit as you go.** We read the history.
- Where something is unclear, decide and write it down. You can also email us questions.

## What to send back

Within 5 days, send everything in one email to the address in the message that brought
you here. Mail servers reject zip files with code in them, so send links (Google Drive,
Dropbox or similar), not attachments:

1. **The repo**, with its full git history: a zip of the folder with `.git` in it and
   without `node_modules`.
2. **`DECISIONS.md`** at the root, **800 words at most, written by you** and not by your
   agent. Short and exact beats long:
   - what caused Dana's first bug, and how you confirmed it;
   - what you found in the existing data, and what you would do about it;
   - what caused the two things in her second report, and how you confirmed each;
   - your decisions on the open questions in parts 2 and 5;
   - one thing your agent got wrong or that you made it change, and how you noticed;
   - what you would do next.
3. **A screen recording, 7 minutes at most,** with your voice (a Loom or an unlisted
   video link is fine). No slides and no script. Show us:
   - Dana's first bug happening on the original code, and not happening on yours;
   - the same for the wrong participants in the dashboard;
   - the part of your change you are least sure about, in the code;
   - how you would know in production if this broke again.
4. **Your AI session transcripts** for this task, all of them. For Claude Code these are
   the `.jsonl` files under `~/.claude/projects/<this-project>/`. For other tools, export
   the chat or tell us how you worked.
5. **Your agent set-up**, if you have one: `CLAUDE.md`, rules, custom commands, hooks.

We use recordings and transcripts only to assess this application, and delete them
within 30 days of a decision.
