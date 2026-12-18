# PC-009: Multiplayer, accounts and cosmetics

**Status:** phases 1 and 2 under way, December 18, 2026. The owner answered the open questions (see "Decisions" at the
end). Built so far: the database, production mode, daily backups and a container for hosting (phase 1, items 2, 4 and
5, and the server side of item 1); see `docs/DEPLOY.md`. Phase 2 so far: shared sittings for captains logged in
to an account, beginners matched apart, guests alone, the counts on the voyage chart (items 1, 2 and 4), and two of the
measures against throwaway accounts (throwaway email services refused, three new accounts a day from one address).
Then parties (item 3): a code to give friends, up to four, following each other into one voyage, no harm between
them, and each other's ships on the chart. Still to come in phase 2: set hails, and reporting and banning a captain. The owner's direction: build the multiplayer side
of the game (a real server, logins) and make money mainly from visual customization (cosmetics). Numbers are starting
guesses.

## Where things stand

More is already built than it looks:

| Piece | What exists | What's missing |
| --- | --- | --- |
| Server | `server/server.js`: Node, one process, runs every world at 30 steps a second, server-authoritative, prediction and smoothing on the client, binary snapshots (README, "Multiplayer"). | It has never been hosted. No HTTPS/WSS setup, no deployment, no backups, no monitoring. |
| Login | `server/accounts.js`: email + 6-digit code, no passwords, guest captains in the browser, sessions hashed, log out everywhere, delete account (README, "Accounts"). | Codes need `RESEND_API_KEY` and a verified sending domain. Saves are JSON files rewritten whole. |
| Voyages | `src/sim/voyage.js` and the `Host`: a voyage can hold many captains, with the "engaged" rule, disconnect handling and other captains' hauls floating as crates. | Every voyage is now a **private** sitting (`voyageFor` in `server/server.js` starts one per departure). Nobody meets anybody. |
| Cosmetics | The ship builder can already dress any hull: paint jobs (`PAINT_JOBS` in `tools/build_assets.py`), gilding, an ensign, a sail emblem (`dress` in `build_ship`). | No way to own a cosmetic, choose one, draw a dressed ship in the game, or send it to other players. No shop, no payments. |
| Cheating | Debug orders are refused with `NO_DEBUG=1`. Offline play runs everything in the browser. | Offline and debug play must never touch an account's captain or its purchases. |

## The plan, in order

Each phase is playable and testable on its own. Cosmetics are worth little until other people can see your ship, so
shared voyages come before the shop.

### Phase 1: a real server people can reach

1. **Host it.** One Node process on a small cloud server, behind HTTPS (WebSockets over `wss://`), on the game's own
   domain. A single process holds many hundreds of ships (README, "Multiplayer"), so one machine is enough to launch.
2. **A database in place of the JSON files.** SQLite first: one file, no separate service, safe writes, easy backups.
   Move to Postgres only if one machine stops being enough. Every profile write at departure and extraction becomes a
   transaction, so a crash can never duplicate or lose items (GAME_PLAN, "State and save integrity").
3. **Email that arrives.** Resend with a verified domain, so sign-in codes reach inboxes.
4. **Production settings.** `NO_DEBUG=1`, debug panel off, offline mode kept as a free taste that never writes to an
   account.
5. **Backups and alerts.** A nightly database copy kept off the machine; a log of errors and a simple health check.

### Phase 2: shared voyages (multiplayer)

1. **Sittings that fill.** Departures to a map join its open sitting until it holds 4 to 8 captains or 40% of its time
   has gone, then a new one opens. This was the old rule (README, "Voyages"); the code for it is still there.
2. **PvPvE by default.** Other captains are fair game, as in any extraction game: their haul floats when they sink. The
   "engaged" rule already stops a captain from slipping out mid-fight.
3. **Sail with friends (a party).** Invite up to three friends by name or a short code; a party departs together into
   the same sitting, can't fire on each other, and sees each other on the chart. This is what keeps players coming
   back, and it is the best showcase for cosmetics.
4. **A safer choice for new captains.** Captains on the beginner boat are matched with each other first, so a first
   voyage isn't ended by a veteran in a frigate.
5. **No free text chat at first.** Chat needs moderation. Start with set hails ("Heave to!", "Truce?", "Follow me")
   and party-only chat later.

### Phase 3: cosmetics (owning, choosing and seeing them)

1. **What a captain owns.** A list of cosmetics on the account, kept by the server. Guests can't own any; buying needs
   an account.
2. **Dressing a ship.** A **Dress her** tab in the ledger at home: choose a paint job, sail color or emblem, ensign and
   pennant, gilding and (later) a figurehead for each ship in the fleet, with a preview on the turning model.
3. **Drawing her dressed.** Ships at sea are drawn from tagged sprite stacks, so a paint job can be a recoloring by
   tag in the shader (hull, wale, trim, sails, flag) rather than a second baked set of art for every class. The snapshot
   carries a small dress code per ship, so everyone in sight sees it.
4. **Losing her doesn't lose the cosmetic.** If she sinks, the look stays on the account and dresses the next ship.
   Cosmetics are never at risk, so buying one never feels like a loss.
5. **Earned as well as bought.** Some cosmetics come only from playing: the Tally's season honors, a first galleon
   taken, a sea's ways out all used. That keeps the dressed ships at sea a mix of skill and money, not money alone.

The first catalog, all built with the existing tools and in the art style (`docs/ART_STYLE.md`):

| Kind | Examples |
| --- | --- |
| Paint jobs | The builder's existing schemes (red and gold, black and ochre, green upperworks...), then new ones per class. |
| Sails | Tanned, striped, patched, black; an emblem on the mainsail (a rose, an anchor, crossed keys). |
| Flags | Ensigns and pennants: national colors, plain colors, house devices. |
| Gilding | Gilt carving at the stern and the rails. |
| Later | Figureheads, cannon finishes (bronze, blacked iron), smoke color for the guns, decoration for the home shipyard. |

### Phase 4: payments

1. **Fixed prices, no premium currency.** Each cosmetic or bundle shows its real price (for example $1.99 to $4.99,
   bundles a bit less than their parts). No coins to buy coins with, no loot boxes, no countdowns.
2. **A payment company that handles tax.** A merchant of record (such as Paddle or Lemon Squeezy) sells on the game's
   behalf and deals with sales tax and VAT worldwide, which matters for a small team. Stripe is the alternative if
   the owner would rather handle tax themselves.
3. **How a purchase works.** The shop opens the payment page; the payment company tells the server (a signed webhook)
   and the server adds the cosmetic to the account. The game never trusts the browser to say something was paid for.
4. **Refunds, receipts and a restore button.** A refund takes the cosmetic away; the shop lists what you own.
5. **Legal pages.** Terms of sale, a privacy policy (accounts hold email addresses), and an age rule for purchases.

### Never sold

Gold, gear, shot, repair kits, stash space beyond what can be earned, faster extraction, "insurance", or anything else
that changes what happens at sea. Cosmetics are the product.

## Interaction brief (UI review, before building)

- **Shared voyage.** *Intent:* go to sea knowing others may be there. *Primary action:* Choose a voyage, now showing
  how many captains are out on each sea. *Layers:* the count on the voyage chart; other captains' names over their
  ships; their ship cards on click (already built). *Feedback:* a hail when a captain comes into sight; the "engaged"
  tag in a fight.
- **Party.** *Intent:* sail with friends. *Primary action:* Invite, then Depart together. *Layers:* party list at home;
  their names in a party color at sea. *Feedback:* invite sent, joined, left, and a clear message if a friend's ship
  isn't ready.
- **Dressing.** *Intent:* make a ship your own, safely at home. *Primary action:* pick a look and see it on the turning
  model. *Layers:* owned looks first; looks for sale shown with a price and a lock; details on select.
  *Feedback:* the ship in the preview changes at once; nothing is lost if she sinks, and the panel says so.
- **Buying.** *Intent:* buy one look. *Primary action:* Buy, with the price on the button. *Feedback:* waiting while
  the payment page is open, then the look is owned and already selected; a failed or canceled payment says so and
  charges nothing.

## Decisions

1. **Shared voyages: PvPvE.** Other captains are fair game at sea; a party can't fire on its own.
2. **Where to host:** still open. The owner chooses a cloud provider and a domain; `docs/DEPLOY.md` covers what any
   host needs.
3. **Payments: Stripe, if it can act as the merchant of record.** Standard Stripe makes the owner the seller (Stripe
   Tax works out the tax, but the owner registers and files). Stripe has been moving into merchant-of-record
   services (it owns Lemon Squeezy); check what it offers when phase 4 starts. The server side (a signed webhook that
   grants the cosmetic) is the same either way.
4. **Shared voyages need an account.** The owner's reason: otherwise nothing stops someone making throwaway captains
   to grief others. Guests can still play the home shipyard and sail alone offline. An email account is cheap too, so
   phase 2 adds more against griefing: rate limits on new accounts per address, refusing throwaway email domains,
   beginner matchmaking, and a way to report and ban a captain (an account banned keeps nothing, and later purchases
   make an account worth keeping).
