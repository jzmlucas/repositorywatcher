import { describe, expect, it } from "vitest";
import i18n from "./i18n";

describe("application translations", () => {
  it.each([
    ["en", "octocat/repo is already registered in Repository Watcher."],
    ["es", "octocat/repo ya está registrado en Repository Watcher."],
    ["pt-BR", "octocat/repo já está cadastrado no Repository Watcher."],
  ])("localizes duplicate repository errors in %s", (language, expected) => {
    expect(i18n.getFixedT(language)("errors.repositoryAlreadyRegistered", { name: "octocat/repo" })).toBe(expected);
  });
});
