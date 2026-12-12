import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/window";

export const messages = {
  "window.localHostTitle": "OpenBot Studio Host locale",
  "window.localClientTitle": "OpenBot Studio Client locale",
  "window.computerUsePermissionTitle": "Attiva Controllo del computer",
  "window.rendererStoppedTitle": "OpenBot Studio ha smesso di funzionare",
  "window.rendererStoppedBody":
    "La finestra si è fermata più volte. Le tue chat sono salvate e i tuoi agenti continuano a lavorare.",
  "window.rendererStoppedReload": "Ricarica",
} as const satisfies PartialTranslation<typeof source>;
