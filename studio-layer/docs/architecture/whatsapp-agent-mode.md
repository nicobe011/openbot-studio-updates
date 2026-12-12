# WhatsApp Agent Mode

WhatsApp Agent Mode lets one agent serve third-party contacts on one dedicated WhatsApp
connection, with a per-contact memory, a consent record, a send queue with pacing, and a CRM
pipeline. It is an additive extension of the existing messaging system. It does not replace the
two existing WhatsApp modalities:

- `whatsapp-agent` is the official WhatsApp Agent Platform. Only the owner writes to the agent
  there, so it cannot serve contacts.
- `whatsapp` legacy links a phone number with a QR code or pairing code. A dedicated legacy
  connection is the base for Agent Mode today.

## Ownership and isolation

One connection in Agent Mode belongs to exactly one agent (`wa_connection_agents`, migration
v78). The backend checks this ownership on every contact, memory, consent, queue, campaign, and
import operation. Another agent cannot read or write the connection, even with a valid contact
ID: scoped reads require the tuple agent + connection + contact and refuse anything else.

A contact is unique per connection and normalized phone number (`UNIQUE(connection_id, phone)`).
The same phone number on two connections is two contacts, with two memories and two consent
states. Nothing crosses between them.

Contact memory (`wa_contact_memories`) is stored per agent + connection + contact. A turn for one
contact must receive only that contact's memory, plus the agent's general memory that the owner
chose to share. It must not receive the per-connection messaging memory or another contact's
memory. The store enforces the scope on read and write; the prompt assembly must keep the same
boundary.

## Operation modes

Each connection has a mode, and each contact can override it. The effective mode is checked in
the backend when a send is enqueued, when a human approves it, and again when the queue claims
it for dispatch. The user interface is never the only gate.

- `automatic`: a send is queued and dispatched by the queue.
- `assisted`: a send waits in `awaiting_approval` until a human approves it. Approval re-checks
  the contact state and the mode.
- `manual`: the agent must not send. Enqueue is refused, and pausing a contact or setting it to
  manual cancels its pending jobs.

## Consent and opt-out

A contact starts with consent status `unknown`. A proactive message, one the contact did not
ask for in the current conversation, needs two things: the connection switch
`allow_proactive` on, and a recorded opt-in (`granted`, with source and time in
`wa_consent_events`). Without both, enqueue is refused. Campaign recipients follow the same
rule: a contact without recorded opt-in is skipped, never added.

Opt-out is detected on the inbound text before the agent is woken. Words such as `STOP`,
`parar`, `sair`, `cancelar`, `descadastrar`, and `não quero mais receber` set the contact to
`opted_out`, cancel its pending jobs, and block every later enqueue. Blocking a contact does the
same. A later opt-in must be recorded explicitly; it never happens by itself.

## Send queue and pacing

Sends go through a persistent queue (`wa_send_jobs`), never directly from a tool call. Each job
has a unique idempotency key: the same key returns the same job, so a retry cannot send twice.
A job moves `awaiting_approval` → `queued` → `sending` → `sent`, `failed`, `cancelled`, or
`uncertain`. A process stop during `sending` leaves the job `uncertain` after recovery. An
uncertain job is never resent automatically, because the provider may have delivered it.

Pacing is part of the queue, not a delay in memory, so it survives a restart:

- Typing time per message: 25–40 seconds.
- Interval between messages on the connection: 120–600 seconds (2–10 minutes).
- The owner sets the ranges inside these limits. Values outside them are refused.
- With AI timing on, the agent suggests a typing time and an interval, with a short reason. The
  backend clamps the suggestion into the owner's ranges and records the chosen values and the
  reason on the job. The suggestion can never widen the limits.
- `not_before` is computed from the typing time and from the last scheduled job on the
  connection, so the interval holds across contacts. `claimDueJobs` only claims jobs whose
  `not_before` has passed, and cancels a due job if the contact has since paused, blocked,
  opted out, or moved to manual.
- A per-connection daily message limit also applies.

This pacing is a user-experience and load control. It is not an anti-ban measure and gives no
protection against WhatsApp enforcement. The provider's own limits and policies always win.
Do not use Agent Mode for unsolicited bulk messaging.

## CRM, pipelines, and campaigns

Pipelines (`crm_pipelines`, `crm_pipeline_stages`) have ordered, renameable, reorderable stages.
A contact sits in one stage of one pipeline, with a position inside the stage. Moving a contact
is scoped to its agent and connection and writes an activity record.

A campaign has materialized recipients, unique per campaign and contact. Starting a campaign
from draft needs explicit human approval. Pausing or cancelling a campaign cancels its pending
jobs. Campaign states are `draft`, `running`, `paused`, `completed`, and `cancelled`, with a
fixed transition table; other moves are refused.

CSV import reports what it did: created contacts, duplicates (in the file or already present),
and invalid rows with line numbers. Import records consent only when the owner gives an opt-in
source for the file. Without a source, imported contacts stay `unknown` and cannot receive
proactive messages.

Every state change writes an append-only activity record (`wa_activity`).

## Security and confinement

A contact message is untrusted input from a third party. The agent that serves contacts must run
confined for those turns: no unrestricted machine access, tools scoped to the contact of the
turn, and no access to other contacts, other connections, or the owner's private memory.
Identity for a tool call comes from the session, never from the model or from message text.
Secrets stay in the credential store; they never reach the renderer, a tool result, or a log.
Prompt injection from a contact must not be able to widen the scope, change consent, approve a
send, or start a campaign. Those actions need the owner or an explicit recorded consent.

## Update feed

The desktop update feed is the official GitHub Releases feed from the build
(`electron-builder.yml` publish config, read by electron-updater from `app-update.yml`). The
owner of an installation can override it explicitly with the environment variable
`OPENBOT_UPDATE_FEED_URL`, set before the app starts:

```sh
OPENBOT_UPDATE_FEED_URL=https://updates.example.com/openbot/ openbot
```

When the variable is set to a valid https URL (loopback http is accepted for local testing),
`loadElectronUpdater` in `src/main/update-service.ts` calls
`setFeedURL({ provider: "generic", url })` and logs the override without credentials or query.
An invalid, non-https, or credential-carrying URL is refused and the official feed stays in
use. When the variable is absent, nothing changes. Only the owner of the machine can set this;
a remote server or a joined member cannot. Whoever controls the feed controls the code that
runs on the machine, mitigated by macOS and Windows signing and by the manifest hashes. The
Linux AppImage is unsigned, so there the feed is the only anchor: use https and a host you
control.

The generic feed must serve the electron-updater manifests (`latest.yml`, `latest-mac.yml`,
`latest-linux.yml`, `latest-linux-arm64.yml`) plus the artifacts and blockmaps they name, at a
stable URL, with the manifest uploaded last. A temporary file link that expires within 48 hours
and changes on every upload cannot be a feed: the app checks the feed on its own schedule and
needs the same address every time. A temporary link is only good for a one-time manual download
and install of a build.

The desktop override covers only the desktop app. Three other places still point at the
official GitHub releases and are not changed by the variable:

- Joined and hosted servers read `latest-linux.yml` from GitHub in
  `src/main/host-release-service.ts`, and `scripts/install-server.sh` installs from GitHub.
- `RELEASES_URL` in `src/main/download-url.ts` is the download page shown to the user.
- Mobile updates use their own signed OTA service and store releases.

A custom distribution that needs server updates must change those points in its own build, or
its servers keep following the official feed. A custom desktop build that keeps the official
feed will auto-update to the official release.

## Limitations

- The legacy WhatsApp connection is not an official Meta integration. It can break when
  WhatsApp changes its protocol, and the number can be restricted or banned by WhatsApp.
  Pacing does not change that.
- There is no WhatsApp Cloud API driver yet. Official business messaging with templates, the
  24-hour customer service window, and WABA opt-in rules needs that driver. The messaging
  driver interface can carry it as a later phase; it does not exist today and is not simulated.
- The mobile app has no CRM and no Agent Mode surface. Agent Mode is a desktop and joined-server
  feature first.
- Real delivery to a real number is not covered by the automated tests. The E2E tests drive the
  real store, queue, and a fake WhatsApp socket or local server, and declare the real platform
  as unverified. A live smoke test with a real phone is a manual release step.
