### Fixed

- WhatsApp Agent Mode: a per-contact automatic override no longer loosens
  an assisted or manual connection, an old uncertain send no longer blocks
  the daily limit forever, and re-entering agent mode with a new specialist
  migrates orphan contacts, memories, jobs and consent.
- The Studio updater no longer aborts a slow installer download at 30
  seconds, and the fixed GitHub manifest URL wins over a stale saved link.
- A channel bridge note from the WhatsApp specialist now authorizes the
  contact import and draft campaign in its own chat, and WhatsApp tools in
  a contact conversation are restricted to that contact.
- Typing presence rechecks gates, stops on cancel or reschedule, and a
  transient disconnect retries far longer before failing. The WhatsApp CRM
  refreshes itself and shows opt-in and mode badges.
