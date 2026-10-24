// Settings «Messenger» of a project (task M.6, ADR-0100 п. 7, 8, ADR-0104): the switch and two terms
// — messages and their photos and files — with the effect of new terms before they are saved. A
// change moves `expires_at` of every message and file not deleted yet from its own time, like the
// photo retention (ADR-0086 п. 5): a shorter term deletes nothing earlier than 14 days from now.
// The worker deletes (apps/worker/src/retention). Only Platform admin and the Project admin see and
// change them; the numbers here count rows, they never show a message.
import { type SQL, sql, type Transaction } from "@sfa/db";
import type { CurrentUser } from "../auth/index.ts";
import type {
  AdminProjectScope,
  AdminRole,
  MessengerSettings,
  MessengerSettingsChange,
  ProjectSettings,
} from "../projects/index.ts";

/** Who sees and changes the settings «Messenger» (ADR-0100 п. 7, as the photo retention). */
export const MESSENGER_SETTINGS_ROLES: readonly AdminRole[] = ["platform_admin", "project_admin"];

/** A shorter term deletes nothing earlier than this many days after the change (ADR-0086 п. 5). */
export const SHORTEN_DELAY_DAYS = 14;

/** Bounds of both terms in months (ADR-0100 п. 7). */
export const CHAT_RETENTION_MONTHS = { min: 1, max: 120 } as const;

export type SettingsFailure = "not_found" | "forbidden" | "media_longer";

export type SettingsResult<T> = { ok: true; value: T } | { ok: false; reason: SettingsFailure };

/** A day of deletion in the project's time zone and the rows deleted on it. */
export interface DeletionDay {
  /** `YYYY-MM-DD` in the project's time zone. */
  date: string;
  count: number;
}

export interface TermsPreview {
  retentionMonths: number;
  mediaRetentionMonths: number;
  /** One of the new terms is shorter than now: the admin app asks to confirm. */
  shorter: boolean;
  /** Messages the new term makes due within 14 days, all deleted on that day; `null` — none. */
  messages: DeletionDay | null;
  /** Photos and files the new term makes due within 14 days, the same way. */
  files: DeletionDay | null;
}

export interface MessengerSettingsDeps {
  appDb: { withContext<T>(ctx: Context, fn: (tx: Transaction) => Promise<T>): Promise<T> };
  settings: Pick<ProjectSettings, "messenger" | "setMessenger" | "timezone">;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  now: () => Date;
}

interface Context {
  tenantId: string;
  projectId: string;
  userId: string;
}

const fail = (reason: SettingsFailure) => ({ ok: false, reason }) as const;

/** The new term of a row: from its own time, never earlier than `earliest` unless already so. */
const movedTerm = (from: SQL, term: SQL, months: number, earliest: Date) =>
  sql`GREATEST(${from} + make_interval(months => ${months}::int),
               LEAST(${term}, ${earliest.toISOString()}::timestamptz))`;

/** A message keeps its text `months` after it was sent. */
const messageTerm = (months: number, earliest: Date) =>
  movedTerm(sql`m.created_at`, sql`m.expires_at`, months, earliest);

/**
 * A photo or file keeps its object `months` after the upload (before it, after the row was made).
 * Only files of messages not deleted: the files of a message deleted by its author already expire
 * now (`clearMessage`), and a file not sent yet keeps the term of its upload.
 */
const fileTerm = (months: number, earliest: Date) =>
  movedTerm(sql`COALESCE(a.uploaded_at, a.created_at)`, sql`a.expires_at`, months, earliest);

const LIVE_FILES = sql`a.deleted_at IS NULL AND m.id = a.message_id AND m.deleted_at IS NULL`;

export class MessengerSettingsService {
  private readonly deps: MessengerSettingsDeps;

  constructor(deps: MessengerSettingsDeps) {
    this.deps = deps;
  }

  private async context(user: CurrentUser, projectId: string): Promise<SettingsResult<Context>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return fail("not_found");
    if (!MESSENGER_SETTINGS_ROLES.includes(scope.role)) return fail("forbidden");
    return { ok: true, value: { tenantId: scope.tenantId, projectId, userId: user.id } };
  }

  private earliest(): Date {
    return new Date(this.deps.now().getTime() + SHORTEN_DELAY_DAYS * 86_400_000);
  }

  private async current(tx: Transaction, projectId: string): Promise<MessengerSettings> {
    const settings = await this.deps.settings.messenger(tx, projectId);
    if (!settings) throw new Error(`project ${projectId} not visible in its context`);
    return settings;
  }

  async get(user: CurrentUser, projectId: string): Promise<SettingsResult<MessengerSettings>> {
    const ctx = await this.context(user, projectId);
    if (!ctx.ok) return ctx;
    return {
      ok: true,
      value: await this.deps.appDb.withContext(ctx.value, (tx) => this.current(tx, projectId)),
    };
  }

  /** What the terms would delete within 14 days; nothing is changed. */
  async preview(
    user: CurrentUser,
    projectId: string,
    terms: { retentionMonths: number; mediaRetentionMonths: number },
  ): Promise<SettingsResult<TermsPreview>> {
    const ctx = await this.context(user, projectId);
    if (!ctx.ok) return ctx;
    if (terms.mediaRetentionMonths > terms.retentionMonths) return fail("media_longer");
    const earliest = this.earliest();
    const at = sql`${earliest.toISOString()}::timestamptz`;
    return {
      ok: true,
      value: await this.deps.appDb.withContext(ctx.value, async (tx) => {
        const current = await this.current(tx, projectId);
        const timezone = await this.deps.settings.timezone(tx, projectId);
        if (timezone === undefined) throw new Error(`project ${projectId} not visible`);
        // Rows due within 14 days under the new terms that were not due so soon before.
        const { rows } = await tx.execute<{ messages: number; files: number }>(sql`
          SELECT (SELECT count(*)::int FROM chat_message m
                   WHERE m.project_id = ${projectId} AND m.deleted_at IS NULL
                     AND m.expires_at > ${at}
                     AND ${messageTerm(terms.retentionMonths, earliest)} <= ${at}) AS messages,
                 (SELECT count(*)::int FROM chat_attachment a, chat_message m
                   WHERE a.project_id = ${projectId} AND ${LIVE_FILES}
                     AND a.expires_at > ${at}
                     AND ${fileTerm(terms.mediaRetentionMonths, earliest)} <= ${at}) AS files`);
        const day = (count: number) =>
          count > 0 ? { date: localDay(earliest, timezone), count } : null;
        return {
          ...terms,
          shorter:
            terms.retentionMonths < current.retentionMonths ||
            terms.mediaRetentionMonths < current.mediaRetentionMonths,
          messages: day(rows[0]?.messages ?? 0),
          files: day(rows[0]?.files ?? 0),
        };
      }),
    };
  }

  /**
   * Changes the given settings; a changed term moves the terms of the rows of the project in the
   * same transaction, under the project row's lock: a message or file written meanwhile reads the
   * terms under a share lock and gets the new one.
   */
  async set(
    user: CurrentUser,
    projectId: string,
    change: MessengerSettingsChange,
  ): Promise<SettingsResult<MessengerSettings>> {
    const ctx = await this.context(user, projectId);
    if (!ctx.ok) return ctx;
    const earliest = this.earliest();
    return this.deps.appDb.withContext(ctx.value, async (tx) => {
      const result = await this.deps.settings.setMessenger(tx, projectId, change);
      if (result === undefined) throw new Error(`project ${projectId} not visible in its context`);
      if (result === "media_longer") return fail("media_longer");
      const { previous, current } = result;
      if (current.retentionMonths !== previous.retentionMonths) {
        await tx.execute(sql`
          UPDATE chat_message m SET expires_at = ${messageTerm(current.retentionMonths, earliest)}
           WHERE m.project_id = ${projectId} AND m.deleted_at IS NULL`);
      }
      if (current.mediaRetentionMonths !== previous.mediaRetentionMonths) {
        await tx.execute(sql`
          UPDATE chat_attachment a
             SET expires_at = ${fileTerm(current.mediaRetentionMonths, earliest)}
            FROM chat_message m
           WHERE a.project_id = ${projectId} AND ${LIVE_FILES}`);
      }
      return { ok: true, value: current };
    });
  }
}

/** `YYYY-MM-DD` of `at` in `timezone`. */
function localDay(at: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}
