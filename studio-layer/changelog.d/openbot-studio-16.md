### Fixed

- Automatic mode is now itself the connection authorization to approach new
  contacts: the specialist sends to unknown leads with no per-contact
  authorization record and no questions to the owner. The
  "Abordar contatos novos automaticamente" switch is on by default in
  Automatic (existing Automatic/Assisted connections are migrated on);
  Assisted still waits for per-message approval and Manual never sends.
  Opt-out, block, pause, daily limit, pacing and the send window still win,
  and the CRM no longer shows "não autorizado" beside Automatic.
