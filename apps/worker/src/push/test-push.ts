// `send-test-push --user <email> [--project <id>]` (task P.7, ADR-0121): one visible push to every
// live device of a user, straight to FCM, to check a phone on staging before the scenarios — the
// key, APNs, the channel, the lock screen. As sfa_app: the devices come from `push_devices` in the
// context of each project the user is a member of, like a real push. Prints the platform, language
// and outcome per device: never a token. bin/send-test-push.ts runs it.
import type { SyncPush } from "@sfa/config";
import { type AppDatabase, createAppDatabase, sql } from "@sfa/db";
import { scrubText } from "../errors.ts";
import type { ProjectContext } from "../marts/outbox.ts";
import { projectContexts } from "../marts/rebuild.ts";
import { uuids } from "../marts/refresh.ts";
import { createFcmClient, type FcmClient, type FcmMessage, parseServiceAccount } from "./fcm.ts";
import { type PushDevice, ttlOf } from "./message.ts";

export const USAGE = "usage: send-test-push --user <email> [--project <id>]";

export interface TestPushArgs {
  email: string;
  project: string | undefined;
}

export function parseArgs(argv: readonly string[]): TestPushArgs | string {
  let email: string | undefined;
  let project: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--user") email = argv[++i];
    else if (arg === "--project") project = argv[++i];
    else return `unknown argument ${arg}\n${USAGE}`;
  }
  if (!email?.includes("@")) return USAGE;
  if (
    project !== undefined &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(project)
  ) {
    return `--project must be a uuid\n${USAGE}`;
  }
  return { email, project };
}

const TEXTS = {
  en: { title: "Test push", body: "Notifications work on this phone." },
  ru: { title: "Проверка push", body: "Уведомления на этом телефоне работают." },
} as const;

/**
 * The test push: a visible notification in the channel «Задачи» with the data of a silent `sync`
 * (a kind of the contract: an app on screen syncs and shows nothing, in the background the system
 * shows the notification).
 */
export function testMessage(
  projectId: string,
  locale: PushDevice["locale"],
  now: number,
): FcmMessage {
  const { ttl, expiresAt } = ttlOf({
    tenantId: "",
    projectId,
    outboxId: "0",
    kind: "sync",
    entityId: null,
    userId: "",
    createdAt: new Date(now).toISOString(),
  });
  const data: SyncPush = { type: "sync", project_id: projectId };
  return {
    data: { ...data },
    notification: TEXTS[locale],
    android: { priority: "HIGH", ttl, notification: { channel_id: "tasks" } },
    apns: {
      headers: { "apns-push-type": "alert", "apns-priority": "10", "apns-expiration": expiresAt },
      payload: { aps: { sound: "default" } },
    },
  };
}

interface Found {
  project: ProjectContext;
  device: PushDevice;
}

/** Live devices of the user, each once, with the first project it was found in. */
async function devicesOf(db: AppDatabase, args: TestPushArgs): Promise<Found[] | undefined> {
  let member = false;
  const found = new Map<string, Found>();
  for (const project of await projectContexts(db, args.project)) {
    await db.withContext(project, async (tx) => {
      const users = await tx.execute<{ id: string }>(sql`
        SELECT u.id FROM "user" u
          JOIN project_membership pm ON pm.user_id = u.id AND pm.project_id = sfa_current_project_id()
         WHERE lower(u.email) = lower(${args.email})`);
      const ids = users.rows.map((r) => r.id);
      if (ids.length === 0) return;
      member = true;
      const devices = await tx.execute<{
        device_id: string;
        user_id: string;
        token: string;
        platform: "android" | "ios";
        locale: "en" | "ru";
        prefs: Record<string, unknown>;
      }>(sql`SELECT * FROM push_devices(${uuids(ids)})`);
      for (const d of devices.rows) {
        if (found.has(d.device_id)) continue;
        found.set(d.device_id, {
          project,
          device: {
            deviceId: d.device_id,
            userId: d.user_id,
            token: d.token,
            platform: d.platform,
            locale: d.locale,
            prefs: d.prefs,
          },
        });
      }
    });
  }
  return member ? [...found.values()] : undefined;
}

/** Exit code: 0 — sent to a device, 1 — nothing sent, 2 — bad arguments or environment. */
export async function runSendTestPush(
  argv: readonly string[],
  env: Record<string, string | undefined>,
  out: (line: string) => void,
  /** Tests: a client of a fake FCM instead of the one of the key. */
  fcmClient?: FcmClient,
): Promise<number> {
  const args = parseArgs(argv);
  if (typeof args === "string") {
    out(args);
    return 2;
  }
  if (!env.DATABASE_URL_APP) {
    out("DATABASE_URL_APP is not set");
    return 2;
  }
  let fcm = fcmClient;
  if (!fcm) {
    if (!env.FCM_SERVICE_ACCOUNT_JSON) {
      out("FCM_SERVICE_ACCOUNT_JSON is not set: push is off");
      return 2;
    }
    const account = parseServiceAccount(env.FCM_SERVICE_ACCOUNT_JSON);
    if (typeof account === "string") {
      out(`FCM_SERVICE_ACCOUNT_JSON ${account}`);
      return 2;
    }
    fcm = createFcmClient(account);
  }
  const db = createAppDatabase(env.DATABASE_URL_APP);
  try {
    const devices = await devicesOf(db, args);
    if (!devices) {
      out(args.project ? "no such member in the project" : "no such member in any project");
      return 1;
    }
    if (devices.length === 0) {
      out("no device with a push token: sign in on the phone and allow notifications");
      return 1;
    }
    let sent = 0;
    const now = Date.now();
    for (const { project, device } of devices) {
      const result = await fcm.send(
        device.token,
        testMessage(project.projectId, device.locale, now),
      );
      const where = `device ${device.deviceId} (${device.platform}, ${device.locale})`;
      if (result.outcome === "sent") {
        sent += 1;
        out(`${where}: sent`);
        continue;
      }
      if (result.outcome === "unregistered") {
        // As a real push: the token is gone, the phone sends a new one at its next start.
        await db.withContext(project, (tx) =>
          tx.execute(sql`SELECT push_token_unregistered(${device.deviceId}, ${device.token})`),
        );
      }
      out(`${where}: ${result.outcome} ${result.code}`);
    }
    return sent > 0 ? 0 : 1;
  } catch (err) {
    // A failed query of Drizzle carries its parameters (the email): scrubbed, as in the log.
    out(`send-test-push failed: ${scrubText(err instanceof Error ? err.message : String(err))}`);
    return 1;
  } finally {
    await db.close();
  }
}
