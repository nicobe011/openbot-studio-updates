### Changed

- The desktop app is now OpenBot Studio. It installs beside OpenBot with its own app id,
  data folder, agent workspace folder, `openbot-studio://` links, shortcuts and uninstaller,
  so the two apps do not share data or steal each other's links. Updates stay off unless
  `OPENBOT_UPDATE_FEED_URL` names a Studio feed; the app never updates from the OpenBot
  releases.

### Fixed

- OpenBot Studio now pins its own data folder (`OpenBot Studio WhatsApp` under the
  per-user app data folder) at process start, before any other main-process
  code loads. It no longer trusts the Electron default folder derivation, so
  it cannot open the OpenBot (original) database beside it and refuse to
  start with "a newer version saved your data". Startup and recovery text in
  every language names OpenBot Studio, and the recovery guide button no
  longer opens the OpenBot (original) documentation.

- If a database from a newer schema is found inside the Studio data folder
  itself, OpenBot Studio now moves it aside into a timestamped quarantine
  backup inside that folder and starts with a clean database, instead of
  refusing to start. It never does this in the OpenBot (original) folder or
  in a folder named with `--user-data-dir`.

### Added

- Settings > Updates now has "Update by temporary link": paste a temporary
  https manifest link, check it, download the installer with progress, and
  install only after its SHA-256 matches the manifest. The link is kept in
  the Studio data folder. An `openbot-studio://update?manifest=...` link
  only fills the field; nothing downloads without confirmation.

- WhatsApp now shows its three separate modes side by side, each with its
  own description: the original agent in your own chat, the original linked
  number, and the new agent-controlled number. The new mode reuses the
  linked-number connection (QR code or pairing code, no API) and keeps its
  responsible agent, per-contact memory, CRM, pace and campaigns inside
  that mode only. The new WhatsApp and CRM surfaces are fully translated
  to Portuguese.
