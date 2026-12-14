### Fixed

- Approved WhatsApp prospecting no longer stalls on `CONSENT_REQUIRED`. The
  specialist records the owner authorization to approach a lead (owner
  approval, approved list, or contact-initiated) with
  `whatsapp_record_consent` or the `authorization` field on import, create
  and send, audited in the consent events and kept distinct from the
  contact's own opt-in. Automatic mode then approaches the approved lead
  with no manual opt-in registration; opt-out and block always win, and a
  contact in an external conversation cannot authorize itself.
- The WhatsApp mode is one source of truth: the CRM table, board and contact
  card show the connection mode and the effective mode from the same record
  as Apps, new contacts inherit the connection mode with no ghost override,
  the contact card refreshes while open, and sends that waited for approval
  queue automatically when the mode returns to automatic.
- CRM status is coherent: an owner-authorized lead reads "Autorizado pelo
  dono" (not "não autorizado") next to the mode, with a status filter and
  authorize/revoke buttons on the contact card.
- The Windows installer file name now carries the studio build
  (`+studio.15-`), matching the update manifest build.
