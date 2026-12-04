import { accountTeamsImporter } from "./account-teams";
import { accountsImporter } from "./accounts";
import { plansImporter } from "./plans";
import { qualifsImporter } from "./qualifs";
import { targetsImporter } from "./targets";
import type { Importer } from "./types";
import { usersImporter } from "./users";

export const IMPORT_KINDS = [
  "accounts",
  "qualifs",
  "accountTeams",
  "users",
  "plans",
  "targets",
] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export const IMPORTERS: Record<ImportKind, Importer<unknown>> = {
  accounts: accountsImporter as Importer<unknown>,
  qualifs: qualifsImporter as Importer<unknown>,
  accountTeams: accountTeamsImporter as Importer<unknown>,
  users: usersImporter as Importer<unknown>,
  plans: plansImporter as Importer<unknown>,
  targets: targetsImporter as Importer<unknown>,
};

/** Imports dont les lignes existantes ne sont écrasées qu'après confirmation. */
export const CONFIRM_KINDS = IMPORT_KINDS.filter((k) => IMPORTERS[k].confirmOverwrite);

export function isImportKind(value: unknown): value is ImportKind {
  return typeof value === "string" && (IMPORT_KINDS as readonly string[]).includes(value);
}
