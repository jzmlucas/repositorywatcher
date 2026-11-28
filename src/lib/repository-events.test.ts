import { describe, expect, it } from "vitest";
import { getRepositoryEventBody, getRepositoryEventTitle } from "./repository-events";
import type { RepositoryEvent } from "../types";

const event: RepositoryEvent = {
  id: "event-1",
  repo_id: "repo-1",
  full_name: "octocat/repo",
  event_type: "commit",
  title: "Novos commits detectados",
  body: null,
  previous_value: "old-sha",
  current_value: "new-sha",
  event_key: "commit:repo-1:new-sha",
  published_at: null,
  detected_at: "2026-11-28T00:00:00.000Z",
  url: null,
  notification_sent: 0,
};

describe("repository event localization", () => {
  it.each([
    ["en", "New commits detected"],
    ["es", "Nuevos commits detectados"],
    ["pt-BR", "Novos commits detectados"],
  ])("localizes commit titles in %s", (language, expected) => {
    expect(getRepositoryEventTitle(event, language)).toBe(expected);
  });

  it("localizes release titles and legacy fallback bodies", () => {
    const release: RepositoryEvent = {
      ...event,
      event_type: "release",
      title: "Nova release: v2.0.0",
      body: "Uma nova versão foi publicada no GitHub.",
      current_value: "v2.0.0",
    };

    expect(getRepositoryEventTitle(release, "en")).toBe("New release: v2.0.0");
    expect(getRepositoryEventTitle(release, "es")).toBe("Nueva versión: v2.0.0");
    expect(getRepositoryEventBody(release, "en")).toBe("A new version was published on GitHub.");
    expect(getRepositoryEventBody(release, "es")).toBe("Se publicó una nueva versión en GitHub.");
  });
});
