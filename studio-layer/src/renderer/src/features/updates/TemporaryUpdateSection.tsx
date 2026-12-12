import type { TemporaryUpdateErrorCode, TemporaryUpdateStatus } from "@openbot/contracts/ipc";
import type { AppTextKey } from "@openbot/i18n";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertTitle,
  Button,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  SettingsSection,
} from "@openbot/ui";
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { useI18n } from "../../i18n-context";
import { updatesPort } from "./updates-port";

export interface TemporaryManifestRequest {
  manifestUrl: string;
  nonce: number;
}

const ERROR_KEYS: Record<TemporaryUpdateErrorCode, AppTextKey> = {
  invalid_manifest_url: "settings.updates.temporary.error.invalidManifestUrl",
  manifest_unreachable: "settings.updates.temporary.error.manifestUnreachable",
  invalid_manifest: "settings.updates.temporary.error.invalidManifest",
  download_failed: "settings.updates.temporary.error.downloadFailed",
  hash_mismatch: "settings.updates.temporary.error.hashMismatch",
  install_failed: "settings.updates.temporary.error.installFailed",
};

export function TemporaryUpdateSection(props: { request?: TemporaryManifestRequest | null }) {
  const i18n = useI18n();
  const [status, setStatus] = createSignal<TemporaryUpdateStatus | null>(null);
  const [link, setLink] = createSignal("");
  const [fromDeepLink, setFromDeepLink] = createSignal(false);
  let handledNonce = 0;

  onSettled(() => {
    let active = true;
    const port = updatesPort().update;
    const unsubscribe = port.onTemporaryEvent((next) => {
      if (active) setStatus(next);
    });
    void port.getTemporaryStatus().then((next) => {
      if (!active) return;
      setStatus(next);
      if (next.manifestUrl) setLink((current) => current || (next.manifestUrl ?? ""));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  });

  createEffect(
    () => props.request,
    (request) => {
      if (!request || request.nonce === handledNonce) return;
      handledNonce = request.nonce;
      setLink(request.manifestUrl);
      setFromDeepLink(true);
    },
  );

  const busy = () => {
    const phase = status()?.phase;
    return phase === "checking" || phase === "downloading" || phase === "installing";
  };
  const progressText = () => {
    const progress = status()?.progress;
    return progress === null || progress === undefined ? "" : `${Math.round(progress * 100)}%`;
  };
  const statusText = () => {
    const current = status();
    if (!current) return "";
    switch (current.phase) {
      case "checking":
        return i18n.t("settings.updates.temporary.checking");
      case "available":
        return i18n.t("settings.updates.temporary.available", { version: current.availableVersion ?? "" });
      case "up-to-date":
        return i18n.t("settings.updates.temporary.upToDate", { version: current.availableVersion ?? "" });
      case "downloading":
        return i18n.t("settings.updates.temporary.downloading", {
          version: current.availableVersion ?? "",
          progress: progressText(),
        });
      case "ready":
        return i18n.t("settings.updates.temporary.ready", { version: current.availableVersion ?? "" });
      case "installing":
        return i18n.t("settings.updates.temporary.installing");
      case "error":
        return current.errorCode ? i18n.t(ERROR_KEYS[current.errorCode]) : "";
      default:
        return current.errorCode ? i18n.t(ERROR_KEYS[current.errorCode]) : "";
    }
  };

  const run = async (action: () => Promise<TemporaryUpdateStatus>) => {
    setFromDeepLink(false);
    setStatus(await action());
  };

  return (
    <SettingsSection title={i18n.t("settings.updates.temporary.title")}>
      <Show when={fromDeepLink()}>
        <Alert tone="neutral" role="status">
          <AlertContent>
            <AlertTitle>{i18n.t("settings.updates.temporary.confirmTitle")}</AlertTitle>
            <AlertDescription>{i18n.t("settings.updates.temporary.confirmDescription")}</AlertDescription>
          </AlertContent>
        </Alert>
      </Show>
      <ItemGroup>
        <Item>
          <ItemContent>
            <ItemTitle>{i18n.t("settings.updates.temporary.linkLabel")}</ItemTitle>
            <ItemDescription>{i18n.t("settings.updates.temporary.description")}</ItemDescription>
            <Show when={status()}>
              {(current) => (
                <ItemDescription>
                  {i18n.t("settings.updates.temporary.currentVersion", { version: current().currentVersion })}
                </ItemDescription>
              )}
            </Show>
            <Input
              value={link()}
              placeholder={i18n.t("settings.updates.temporary.linkPlaceholder")}
              aria-label={i18n.t("settings.updates.temporary.linkLabel")}
              onInput={(event) => setLink(event.currentTarget.value)}
            />
            <Show when={statusText()}>
              <ItemDescription>{statusText()}</ItemDescription>
            </Show>
            <Show when={status()?.notes}>{(notes) => <ItemDescription>{notes()}</ItemDescription>}</Show>
          </ItemContent>
          <ItemActions>
            <Button
              type="button"
              size="sm"
              loading={status()?.phase === "checking"}
              disabled={busy() || !link().trim()}
              onClick={() => void run(() => updatesPort().update.checkTemporary({ manifestUrl: link().trim() }))}
            >
              {i18n.t("settings.updates.temporary.check")}
            </Button>
            <Show when={status()?.phase === "available" || status()?.phase === "downloading"}>
              <Button
                type="button"
                size="sm"
                loading={status()?.phase === "downloading"}
                disabled={busy()}
                onClick={() => void run(() => updatesPort().update.downloadTemporary())}
              >
                {i18n.t("settings.updates.temporary.download")}
              </Button>
            </Show>
            <Show when={status()?.phase === "ready" || status()?.phase === "installing"}>
              <Button
                type="button"
                size="sm"
                loading={status()?.phase === "installing"}
                disabled={busy()}
                onClick={() => void run(() => updatesPort().update.installTemporary())}
              >
                {i18n.t("settings.updates.temporary.install")}
              </Button>
            </Show>
          </ItemActions>
        </Item>
      </ItemGroup>
    </SettingsSection>
  );
}
