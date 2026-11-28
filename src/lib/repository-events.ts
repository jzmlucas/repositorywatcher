import i18n from "./i18n";
import type { RepositoryEvent } from "../types";

const LEGACY_RELEASE_BODY = "Uma nova versão foi publicada no GitHub.";

export function getRepositoryEventTitle(event: RepositoryEvent, language: string): string {
  const t = i18n.getFixedT(language);
  if (event.event_type === "commit") return t("events.commitDetected");
  if (event.event_type === "release") {
    return t("events.releaseDetected", { tag: event.current_value ?? "" });
  }
  return event.title;
}

export function getRepositoryEventBody(event: RepositoryEvent, language: string): string | null {
  if (event.event_type === "release" && (!event.body || event.body === LEGACY_RELEASE_BODY)) {
    return i18n.getFixedT(language)("events.releasePublished");
  }
  return event.body;
}
