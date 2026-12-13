### Fixed

- A WhatsApp message to a new contact can no longer be silently dropped
  while counting as sent: if no recipient device can be encrypted for,
  the send now fails instead of relaying a stanza that reaches nobody,
  and a Brazilian number typed in the form WhatsApp does not have is
  sent to the canonical form WhatsApp reports for that account.
