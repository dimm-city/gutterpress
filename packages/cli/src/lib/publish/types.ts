/**
 * Publish provider contract (#35).
 *
 * A publish provider pushes a built artifact (PDF or static-site HTML) to a
 * distribution platform — or, where the platform has no upload API
 * (DriveThruRPG, Amazon KDP), stages a validated upload package and hands the
 * author a checklist + the platform's upload URL ("guided" publishing).
 *
 * Architecture mirrors the remote-auth subsystem:
 *   - The lib NEVER touches OS keychains, the network, or child processes
 *     directly through ambient globals — hosts inject a {@link TokenStore},
 *     and tests inject {@link PublishDeps.fetch} / {@link PublishDeps.runCommand}.
 *   - Credentials are keyed by provider host (e.g. "itch.io") in the same
 *     TokenStore the Git remote features use: one 0600 file store shared by
 *     the CLI and the desktop (ADR 0012).
 *
 * SECURITY INVARIANT: token values never appear in logs, error messages,
 * spawned argv (process lists are world-readable — pass secrets via env), or
 * host responses.
 */
import type { HostCredential, TokenStore } from "../remote-auth/token-store.ts";
import type { PublishSelectionsStore } from "./selections.ts";
import type { TargetFileFormat } from "../targets.ts";

/**
 * One author-editable, NON-SECRET settings field (stored in the manifest's
 * `publish.<id>` section). Declared by each provider so settings UIs are
 * fully data-driven — a new provider brings its own fields, no UI edits.
 */
export interface PublishConfigField {
  /** Manifest key under `publish.<id>` (e.g. "target"). */
  key: string;
  /** Author-facing label ("Project (user/game)"). */
  label: string;
  placeholder?: string;
  /**
   * "folder": a folder on this computer, relative to the book or absolute.
   * The app offers its folder dialog, and writes to one outside the book
   * only after the person confirms it in that dialog.
   */
  kind?: "folder";
}

/** Stable provider identifiers: the `--provider` values AND the manifest
 * `publish.<id>` keys — one spelling everywhere. */
export type PublishProviderId =
  | "local"
  | "itch"
  | "drivethrurpg-print"
  | "drivethrurpg-digital"
  | "kdp"
  | "azure-swa"
  | "shopify"
  | "gdrive";

/**
 * How the provider integrates:
 *   - "api"    — real programmatic upload (itch.io, Azure SWA, Shopify)
 *   - "guided" — no upload API exists; we validate + stage a package and open
 *                the platform's upload page with a checklist (DTRPG, KDP)
 *   - "plugin" — a publishing plugin (experimental, #381): the book's own
 *                extension runs the upload and handles its own sign-in
 */
export type PublishProviderKind = "api" | "guided" | "plugin";

/** Which build output the provider consumes: a PDF, a print-ready PDF/X, or the
 *  website export (a directory). The same formats the target registry names. */
export type PublishArtifactFormat = TargetFileFormat;

/** Static, UI-facing description of a provider. */
export interface PublishProviderInfo {
  /** A built-in {@link PublishProviderId}, or a publishing plugin's package
   *  name (experimental, #381). */
  id: string;
  /** Human name ("itch.io"). */
  label: string;
  kind: PublishProviderKind;
  /** The file this target receives: fixed when {@link formats} is absent
   * (DriveThruRPG print is PDF/X), else the pick when none is saved. Taken
   * from the target registry (`target-info.ts`). */
  format: PublishArtifactFormat;
  /**
   * Present when the target does not define its file: the formats the person
   * picks from. The manifest's `publish.<id>.format` (validated against this
   * list) is the saved pick — see `run-publish.ts`'s `resolvePublishFormat`.
   */
  formats?: PublishArtifactFormat[];
  /** One-line author-facing description of what publishing here does. */
  description: string;
  /** The provider's author-editable manifest settings. */
  configFields: PublishConfigField[];
  /**
   * Credential requirements. `host` keys the TokenStore entry; guided
   * providers need no credential at all. `envVar` is the CI escape hatch —
   * when set in the environment it wins over the stored credential.
   */
  credential: {
    required: boolean;
    host: string;
    /** Environment variable honoured for headless/CI use. */
    envVar?: string;
    /** Where the author creates the key (shown in connect UIs). */
    tokenUrl?: string;
    /** Author-facing hint ("Paste an API key from …"). */
    hint?: string;
    /**
     * How the credential is acquired. "token" (default, and every provider's
     * behavior before this field existed): the author pastes an API key,
     * verified by {@link connectPublishProvider}(pasted-token flow). "oauth":
     * there is no key to paste — the credential comes from an interactive
     * browser consent flow (see `google-auth.ts`'s `GoogleAuthProvider` for
     * the gdrive precedent). UIs branch on this to swap the paste-a-key form
     * for a "Connect …" button; {@link connectPublishProvider} REJECTS oauth
     * providers outright so the paste-a-token path can never store an
     * unverifiable credential for one (#221).
     */
    connect?: "token" | "oauth";
    /**
     * The setting (a {@link PublishProviderInfo.configFields} key) the key
     * check needs, which a book's manifest otherwise supplies: with no book
     * open, a connect UI asks for it beside the key (Shopify: its store).
     */
    checkSetting?: string;
  };
  /**
   * Present when the provider has a notion of "existing places to publish
   * into" that a UI can let the author pick or create (gdrive: Drive
   * folders) — precedent: the existing optional `listProducts`. `label` is
   * the author-facing noun ("Folder"); `canCreate` says whether
   * {@link PublishProvider.createDestination} is implemented. Absent for
   * providers with no such concept.
   */
  destinations?: {
    label: string;
    canCreate: boolean;
  };
  /** A badge, not a kind: the provider may change or go away. Set on every
   *  publishing plugin today (#381). */
  experimental?: true;
}

// ── Publishing plugins (EXPERIMENTAL, #381; may change or be removed) ───────
//
// The contract a publishing plugin's entry implements: a named `publish`
// export. `context` is plain Gutterpress-owned data plus a `log` callback —
// never a token store, a fetch seam or credentials; the plugin owns its own.

export interface PublishPluginContext {
  project: { dir: string; title: string; authors: string[] };
  /** The one build output validated for this run: a PDF file, or the
   *  website export directory. */
  artifact: PublishArtifact;
  /** The manifest's `publish.<package-name>` section, minus the keys core
   *  reads from it: `format` (which build to publish), `credential` and
   *  `enabled` (whether the desktop's Publish view ticks it). */
  settings: Record<string, unknown>;
  /** Progress line sink. Use this, never `console.log`: stdout carries
   *  `--json` output. */
  log: (message: string) => void;
}

export interface PublishPluginResult {
  /** Where the published work lives — kept only when it is an http(s) URL. */
  url?: string;
  /** One-line summary shown to the author. */
  detail?: string;
}

/** `outputDir` is the folder holding `context.artifact.path`: the website
 *  export directory for html, the PDF's folder for pdf. */
export type PublishPluginFunction = (
  outputDir: string,
  context: PublishPluginContext,
) => Promise<PublishPluginResult | void>;

/** The project being published (resolved from the manifest by the orchestrator). */
export interface PublishProject {
  projectDir: string;
  title: string;
  authors: string[];
}

/** The built artifact to publish. For "html" this is the export directory. */
export interface PublishArtifact {
  path: string;
  format: PublishArtifactFormat;
}

/** Result of a spawned command (see {@link CommandRunner}). */
export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * Injectable child-process seam. The default implementation wraps
 * `node:child_process.spawn`; tests substitute a fake. Secrets must only ever
 * travel through `env`, never `args`.
 */
export type CommandRunner = (
  cmd: string,
  args: string[],
  options?: {
    cwd?: string;
    env?: Record<string, string | undefined>;
    /** Called once per output line — drives live progress logs. */
    onOutput?: (line: string) => void;
    /**
     * Idle-kill budget in ms. If the child produces no output and
     * has not exited within this window, it is SIGKILL'd and the run rejects
     * with a timeout error, so a stalled upload can't hang publish forever.
     * Omitted / undefined = the runner's default (defaultCommandRunner applies
     * PUBLISH_IDLE_TIMEOUT_MS); 0 = explicitly no timeout.
     */
    timeoutMs?: number;
    /** Aborting kills the child; the run rejects with an error whose `code` is "CANCELED". */
    signal?: AbortSignal;
  },
) => Promise<CommandResult>;

/**
 * Host-injected dependencies for every provider call. Everything with a side
 * effect enters through here, which is what makes providers unit-testable.
 */
export interface PublishDeps {
  tokenStore: TokenStore;
  /** HTTP seam (itch.io check, Shopify, butler download). Defaults to global fetch. */
  fetch?: typeof globalThis.fetch;
  /** Child-process seam (butler, swa). Defaults to node spawn. */
  runCommand?: CommandRunner;
  /** Stops the send: the upload and any program it runs end at once. */
  signal?: AbortSignal;
  /** Environment (CI credential overrides). Defaults to process.env. */
  env?: Record<string, string | undefined>;
  /** User config dir override (butler tool cache). Defaults to defaultConfigDir(). */
  configDir?: string;
  /** Live progress line sink (CLI logger / desktop progress log). */
  onProgress?: (message: string) => void;
  /**
   * The selected NAMED credential (account label) for this operation, when the
   * user has more than one saved credential for the provider. The store is
   * keyed by a compound `<host>#<account>` for named accounts (see
   * {@link publishCredentialKey}); empty/undefined resolves the legacy
   * bare-host entry, so existing single-credential setups keep working. The
   * orchestrator sets this from the effective selection (the person's private
   * choice for the book → the book manifest → this front-end default);
   * providers read it transparently via {@link resolvePublishCredential}.
   */
  credentialAccount?: string;
  /**
   * The person's PRIVATE publishing values for a book (see
   * {@link PublishSelectionsStore}): which saved account to use, an output
   * folder outside the book, and their own Drive folder when the book's is out
   * of their reach (#452). When given, they win over the manifest's
   * `publish.<id>` values in every request, and a provider may drop one that
   * no longer applies. Absent (the CLI today): the manifest alone.
   */
  selections?: Pick<PublishSelectionsStore, "settings" | "setSettings">;
}

/**
 * The TokenStore key for a publishing provider credential. Named accounts use a
 * compound `<host>#<account>` key so MULTIPLE credentials can coexist under one
 * provider host (two itch.io accounts, two Shopify stores) in the same flat
 * store — WITHOUT changing the TokenStore contract or disturbing git-sync,
 * which keeps using bare host keys. An empty/absent account is the bare host
 * (the legacy single-credential entry). The account segment is trimmed; host
 * normalisation (lower-casing) is left to the store's `normalizeHost`.
 */
export function publishCredentialKey(host: string, account?: string | null): string {
  const a = (account ?? "").trim();
  return a ? `${host}#${a}` : host;
}

/** Everything a provider method needs for one operation. */
export interface PublishRequest {
  project: PublishProject;
  /** The provider's manifest `publish.<id>` section (non-secret config). */
  config: Record<string, unknown>;
  artifact: PublishArtifact;
  deps: PublishDeps;
}

/** A single preflight finding. `error` blocks publishing; others inform. */
export interface PreflightIssue {
  severity: "error" | "warning" | "info";
  /** Stable machine id, e.g. "itch/target-missing". */
  id: string;
  message: string;
}

/** Redacted authentication status — NEVER carries the token value. */
export interface PublishAuthStatus {
  ok: boolean;
  /** Where the accepted credential came from. */
  source?: "env" | "store";
  /** Friendly failure guidance when `ok` is false. */
  message?: string;
}

/** A product/listing already on the platform (for update flows). */
export interface PublishProduct {
  id: string;
  title: string;
  url?: string;
}

/**
 * Where one person publishes among a provider's destinations, and whether they
 * must choose one (#452, gdrive's folders). The book's destination is the
 * team's, in the manifest; a person whose account can't reach it chooses their
 * own, kept in their private settings for the book.
 */
export type PublishDestinationStatus =
  /** The book has no destination yet: the first choice is the book's. */
  | { state: "unset" }
  /** The book's destination, reachable with this person's account. */
  | { state: "book"; destination: PublishProduct }
  /** The book names its destination by name only: each person's own of that
   *  name. `destination` is this account's most recently changed one (absent:
   *  it is created on the first publish); `several` when more share the name. */
  | { state: "by-name"; name: string; destination?: PublishProduct; several: boolean }
  /** This person's own destination stands in for the book's. */
  | { state: "mine"; destination: PublishProduct; book: { title: string; reachable: boolean } }
  /** Out of reach with this person's account: the book's destination, or their
   *  own (`mine`, its title) when they have one. They must choose another. */
  | { state: "unreachable"; book: { title: string; reachable: boolean }; mine?: string };

/** Listing metadata for {@link PublishProvider.updateListing}. */
export interface PublishListingMetadata {
  title?: string;
  description?: string;
}

/** What a publish produced. */
export type PublishOutcome =
  | {
      kind: "published";
      /** Where the published work lives (page URL / deploy URL). */
      url?: string;
      /** The file or folder it was saved as, for a target on this computer. */
      path?: string;
      /** Human summary ("Pushed build 42 to dimm-city/ops-manual:pdf"). */
      detail?: string;
      /** Remaining manual steps, when the API covers only part of the flow. */
      followUp?: string[];
    }
  | {
      kind: "guided";
      /** Directory containing the staged upload package. */
      packageDir: string;
      /** The platform upload page to open. */
      openUrl: string;
      /** Manual steps the author completes on the platform. */
      checklist: string[];
      detail?: string;
    };

/**
 * The publish provider contract (#35). `authenticate`/`listProducts`/
 * `upload`/`updateListing` per the issue; guided providers implement
 * `upload` as package staging and omit the listing operations.
 */
export interface PublishProvider {
  readonly info: PublishProviderInfo;
  /**
   * Verify that a usable credential exists (env var or token store) and is
   * accepted by the platform. Guided providers resolve `{ ok: true }`.
   */
  authenticate(req: PublishRequest): Promise<PublishAuthStatus>;
  /** Provider-specific checks run before upload (config, artifact, specs). */
  preflight(req: PublishRequest): Promise<PreflightIssue[]>;
  /** Publish the artifact (or stage the guided package). */
  upload(req: PublishRequest): Promise<PublishOutcome>;
  /** Existing products/listings, for update flows. API providers only. */
  listProducts?(req: PublishRequest): Promise<PublishProduct[]>;
  /** Update an existing listing's metadata. API providers only. */
  updateListing?(
    req: PublishRequest,
    productId: string,
    metadata: PublishListingMetadata,
  ): Promise<PublishProduct>;
  /**
   * Existing places this provider can publish into (gdrive: app-visible
   * Drive folders). UIs render a picker when this is implemented — see
   * {@link PublishProviderInfo.destinations}.
   */
  listDestinations?(req: PublishRequest): Promise<PublishProduct[]>;
  /** Create a new destination (gdrive: a Drive folder at My Drive root). */
  createDestination?(req: PublishRequest, name: string): Promise<PublishProduct>;
  /** Where this person publishes now, and whether they must choose (#452). */
  destinationStatus?(req: PublishRequest): Promise<PublishDestinationStatus>;
}

/**
 * Resolve the credential for a provider: the CI env var wins, then the token
 * store. Returns null when neither is present. The returned credential is a
 * secret — callers must never log or echo it.
 */
export async function resolvePublishCredential(
  info: PublishProviderInfo,
  deps: PublishDeps,
  account: string | undefined = deps.credentialAccount,
): Promise<{ credential: HostCredential; source: "env" | "store" } | null> {
  const env = deps.env ?? process.env;
  const fromEnv = info.credential.envVar
    ? env[info.credential.envVar]?.trim()
    : undefined;
  if (fromEnv) {
    return {
      credential: {
        host: info.credential.host,
        kind: "token",
        token: fromEnv,
        createdAt: 0,
      },
      source: "env",
    };
  }
  // Named account → compound key; no account → the legacy bare-host entry.
  const stored = await deps.tokenStore.get(
    publishCredentialKey(info.credential.host, account),
  );
  return stored ? { credential: stored, source: "store" } : null;
}

/**
 * Redacted connection status for a provider — the ONE definition of
 * "connected" (env var or stored key) shared by the CLI's `--list` and the
 * desktop's provider cards, so the two surfaces can never disagree.
 */
export async function publishConnectionStatus(
  info: PublishProviderInfo,
  deps: PublishDeps,
  account: string | undefined = deps.credentialAccount,
): Promise<{ connected: boolean; source?: "env" | "store" }> {
  if (!info.credential.required) return { connected: true };
  const resolved = await resolvePublishCredential(info, deps, account);
  return resolved
    ? { connected: true, source: resolved.source }
    : { connected: false };
}

/** A saved credential for a provider, REDACTED (no token) — for a picker. */
export interface PublishSavedAccount {
  /**
   * The account label (the compound-key `#<account>` segment). Empty string is
   * the default (unnamed / bare-host) credential.
   */
  account: string;
  /** Display name for the picker (the credential's label). */
  label: string;
  createdAt: number;
}

/**
 * The saved credentials for a provider, redacted — one per named account plus
 * the default (unnamed) entry, when present. Recovered from the store's flat
 * {@link TokenStore.list} by matching the provider host; the account label is
 * carried in each credential's `username` (see `connect.ts`), empty for the
 * default entry. Never returns token values.
 */
export async function listPublishAccounts(
  info: PublishProviderInfo,
  deps: PublishDeps,
): Promise<PublishSavedAccount[]> {
  const wantHost = info.credential.host.trim().toLowerCase();
  const all = await deps.tokenStore.list();
  return all
    .filter((c) => c.host.trim().toLowerCase() === wantHost)
    .map((c) => ({
      account: (c.username ?? "").trim(),
      label: c.label ?? (c.username || info.label),
      createdAt: c.createdAt,
    }));
}
