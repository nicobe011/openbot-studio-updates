### Fixed

- A WhatsApp Agent Mode send is now marked sent only after WhatsApp confirms
  it. Before, a send whose confirmation never came could count as sent in
  the CRM even when the message did not arrive.

### Added

- The WhatsApp CRM now shows a live "waiting, sends in N min" badge on
  contacts with a queued automatic message, in the table, the board and
  the contact record.
- Asking the WhatsApp agent to send immediately now skips the
  typing/interval pacing for that message. Only the owner asking in chat
  can do this; opt-out, block, pause, assisted approval and the daily
  limit still apply.
