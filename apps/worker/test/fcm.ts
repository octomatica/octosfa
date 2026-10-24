// A fake of Google's token endpoint and of FCM HTTP v1 for push tests (task P.3): a key pair made
// per run, a service account pointing to the fake, the requests it got and scripted answers.
import { generateKeyPairSync, verify } from "node:crypto";
import { createServer, type Server } from "node:http";
import { type FcmServiceAccount, parseServiceAccount } from "../src/push/fcm.ts";

export interface FcmRequest {
  token: string;
  message: Record<string, unknown>;
  authorization: string | undefined;
}

export interface FakeAnswer {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface FakeFcm {
  /** Base URL: the `endpoint` of the FCM client. */
  url: string;
  account: FcmServiceAccount;
  /** The JSON of `FCM_SERVICE_ACCOUNT_JSON`. */
  json: string;
  /** Messages FCM got, in order (answered with an error too). */
  requests: FcmRequest[];
  /** Access tokens issued. */
  tokensIssued: number;
  /** Next answers for a registration token, first first; then 200. */
  answer(token: string, ...answers: FakeAnswer[]): void;
  /** Next answers of the token endpoint; then a token. */
  answerToken(...answers: FakeAnswer[]): void;
  reset(): void;
  stop(): Promise<void>;
}

export const fcmError = (
  status: number,
  statusName: string,
  errorCode?: string,
  field?: string,
) => ({
  status,
  body: {
    error: {
      code: status,
      status: statusName,
      details: [
        ...(errorCode
          ? [{ "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode }]
          : []),
        ...(field
          ? [{ "@type": "type.googleapis.com/google.rpc.BadRequest", fieldViolations: [{ field }] }]
          : []),
      ],
    },
  },
});

export async function startFakeFcm(): Promise<FakeFcm> {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const answers = new Map<string, FakeAnswer[]>();
  let tokenAnswers: FakeAnswer[] = [];
  const fake = {
    requests: [] as FcmRequest[],
    tokensIssued: 0,
  };
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString();
      const send = (a: FakeAnswer) =>
        res
          .writeHead(a.status, { "content-type": "application/json", ...a.headers })
          .end(a.body === undefined ? "{}" : JSON.stringify(a.body));
      if (req.url === "/token") {
        const scripted = tokenAnswers.shift();
        if (scripted) return send(scripted);
        const assertion = new URLSearchParams(body).get("assertion") ?? "";
        const [header, claims, signature] = assertion.split(".");
        const ok =
          signature !== undefined &&
          verify(
            "RSA-SHA256",
            Buffer.from(`${header}.${claims}`),
            publicKey,
            Buffer.from(signature, "base64url"),
          );
        if (!ok) return send({ status: 400, body: { error: "invalid_grant" } });
        fake.tokensIssued += 1;
        return send({
          status: 200,
          body: { access_token: `access-${fake.tokensIssued}`, expires_in: 3599 },
        });
      }
      if (req.url === "/v1/projects/sfa-test/messages:send") {
        const { message } = JSON.parse(body) as { message: Record<string, unknown> };
        const token = String(message.token);
        fake.requests.push({ token, message, authorization: req.headers.authorization });
        return send(
          answers.get(token)?.shift() ?? { status: 200, body: { name: "projects/x/messages/1" } },
        );
      }
      send({ status: 404 });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const json = JSON.stringify({
    type: "service_account",
    project_id: "sfa-test",
    client_email: "push@sfa-test.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    token_uri: `${url}/token`,
  });
  const account = parseServiceAccount(json);
  if (typeof account === "string") throw new Error(account);
  return Object.assign(fake, {
    url,
    account,
    json,
    answer(token: string, ...list: FakeAnswer[]) {
      answers.set(token, [...(answers.get(token) ?? []), ...list]);
    },
    answerToken(...list: FakeAnswer[]) {
      tokenAnswers.push(...list);
    },
    reset() {
      fake.requests.length = 0;
      answers.clear();
      tokenAnswers = [];
    },
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  });
}
