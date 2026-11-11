import { type FormEvent, useState } from "react";
import { ApiKeyIcon, CopyIcon, ReplaceIcon, RevokeIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmAction } from "@/features/confirm-action";
import {
  type OrderConnector,
  type OrderSettings,
  useApiKey,
  useIssueApiKey,
  useIssueWebhookSecret,
  useOrderConnector,
  useOrderSettings,
  useRevokeApiKey,
  useSetOrderConnector,
  useUpdateOrderSettings,
} from "@/features/orders/queries";
import { useLeaveWarning } from "@/features/password-dialog";
import { t, useT } from "@/i18n";
import { ApiError, errorText } from "@/lib/errors";
import {
  momentText,
  ORDER_SWITCHES,
  type OrderSettingsForm,
  orderFormOf,
  orderSettingsBody,
  vatRateError,
  vatRateRefusal,
  webhookUrlError,
  webhookUrlRefusal,
} from "@/lib/orders";

/**
 * «Orders» of the project settings (task O.9, RFC-7 «Настройки проекта», ADR-0135): the switch, the
 * VAT rate and the five switches of the order form on the phone — one form, one «Save»; the
 * connector and the API key of the project below. Phones learn the settings from the next sync.
 */
export function OrderSettingsCard({ projectId }: { projectId: string }) {
  const settings = useOrderSettings(projectId);
  const texts = useT();
  const o = texts.orderSettings;
  return (
    <Card id="orders">
      <CardHeader>
        <CardTitle>
          <h2>{o.title}</h2>
        </CardTitle>
        <CardDescription>{o.help}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        {settings.error && (
          <p role="alert" className="text-sm text-destructive">
            {texts.common.couldNotLoad(settings.error.message)}
          </p>
        )}
        {settings.data && <OrdersForm projectId={projectId} saved={settings.data} />}
        <ConnectorSection projectId={projectId} />
        <ApiKeySection projectId={projectId} />
      </CardContent>
    </Card>
  );
}

function OrdersForm({ projectId, saved }: { projectId: string; saved: OrderSettings }) {
  const update = useUpdateOrderSettings(projectId);
  const [edited, setEdited] = useState<OrderSettingsForm | undefined>();
  const form = edited ?? orderFormOf(saved);
  const vatError = vatRateError(form);
  const body = vatError === undefined ? orderSettingsBody(saved, form) : undefined;
  const texts = useT();
  const o = texts.orderSettings;
  const set = (patch: Partial<OrderSettingsForm>) => {
    // A refusal of the API is about the values it got: an edit starts over.
    if (update.error) update.reset();
    setEdited({ ...form, ...patch });
  };
  const refusal =
    update.error instanceof ApiError ? vatRateRefusal(update.error.message) : undefined;
  const shownVatError = (edited ? vatError : undefined) ?? refusal;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (vatError !== undefined) return setEdited(form);
    if (!body) return;
    update.mutate(body, { onSuccess: () => setEdited(undefined) });
  };

  return (
    <form aria-label={o.title} className="grid gap-4" onSubmit={submit} noValidate>
      <div className="grid gap-1">
        <label className="flex items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            role="switch"
            aria-checked={form.enabled}
            className="size-4"
            checked={form.enabled}
            disabled={update.isPending}
            onChange={(e) => set({ enabled: e.target.checked })}
          />
          {o.enabled}
        </label>
        <p className="text-sm text-muted-foreground">{form.enabled ? o.onHelp : o.offHelp}</p>
      </div>
      <div className="grid content-start gap-1">
        <Label htmlFor="order-vat-rate">{o.vatRate}</Label>
        <div className="flex items-center gap-2">
          <Input
            id="order-vat-rate"
            inputMode="decimal"
            className="w-32"
            value={form.vatRate}
            disabled={update.isPending}
            aria-invalid={shownVatError !== undefined}
            aria-describedby="order-vat-rate-help"
            onChange={(e) => set({ vatRate: e.target.value })}
          />
          <span className="text-sm text-muted-foreground">%</span>
        </div>
        {shownVatError && <p className="text-xs text-destructive">{shownVatError}</p>}
        <p id="order-vat-rate-help" className="text-xs text-muted-foreground">
          {o.vatRateHelp}
        </p>
      </div>
      <fieldset className="grid gap-2 text-sm">
        <legend className="mb-2 font-medium">{o.phone}</legend>
        {ORDER_SWITCHES.map((key) => (
          <label key={key} className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-0.5 size-4"
              checked={form[key]}
              disabled={update.isPending}
              onChange={(e) => set({ [key]: e.target.checked })}
            />
            <span>
              <span>{o.switches[key]}</span>
              <span className="block text-muted-foreground">{o.switchHelp[key]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={(!body && vatError === undefined) || update.isPending}>
          {update.isPending ? texts.common.saving : texts.common.save}
        </Button>
        {update.isSuccess && edited === undefined && (
          <span className="text-sm text-muted-foreground">{texts.common.saved}</span>
        )}
      </div>
      {update.error && refusal === undefined && (
        <p role="alert" className="text-sm text-destructive">
          {texts.common.couldNotSave(update.error.message)}
        </p>
      )}
    </form>
  );
}

/**
 * The connector of the project (RFC-7 «Коннекторы», task O.8, ADR-0134): «None» or «Webhook» with
 * its https:// address, one «Save»; the first switch to the webhook issues its secret, shown once
 * right here. A server without `CONNECTOR_SECRET_KEY` cannot issue secrets (503): «None» still works.
 */
function ConnectorSection({ projectId }: { projectId: string }) {
  const state = useOrderConnector(projectId);
  const texts = useT();
  const o = texts.orderSettings;
  return (
    <section aria-labelledby="order-connector" className="grid gap-3 border-t pt-4 text-sm">
      <h3 id="order-connector" className="font-medium">
        {o.connector}
      </h3>
      {state.error && (
        <p role="alert" className="text-destructive">
          {texts.common.couldNotLoad(state.error.message)}
        </p>
      )}
      {state.data && <ConnectorForm projectId={projectId} saved={state.data} />}
    </section>
  );
}

/** A refusal of the API as the admin should read it: 503 — the server has no secret key. */
const isUnavailable = (err: unknown) => err instanceof ApiError && err.status === 503;

const connectorErrorText = (err: unknown) =>
  isUnavailable(err) ? t().orderSettings.secretsUnavailable : errorText(err);

function ConnectorForm({ projectId, saved }: { projectId: string; saved: OrderConnector }) {
  const update = useSetOrderConnector(projectId);
  const issue = useIssueWebhookSecret(projectId);
  const [kind, setKind] = useState(saved.connector);
  const [url, setUrl] = useState(saved.webhook_url ?? "");
  const [touched, setTouched] = useState(false);
  const [shown, setShown] = useState<string | undefined>();
  const texts = useT();
  const o = texts.orderSettings;
  const webhook = kind === "webhook";
  const urlError = webhook ? webhookUrlError(url) : undefined;
  const changed = kind !== saved.connector || (webhook && url.trim() !== (saved.webhook_url ?? ""));
  const refusal =
    update.error instanceof ApiError ? webhookUrlRefusal(update.error.message) : undefined;
  const shownUrlError = (touched ? urlError : undefined) ?? refusal;
  const secret = saved.webhook_secret;
  const secretsWarning = webhook && !saved.secrets_available;
  /** Done with a secret shown once: it and the outcome of the call that brought it are gone. */
  const done = () => {
    setShown(undefined);
    update.reset();
    issue.reset();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (urlError !== undefined || !changed) return;
    const body = webhook ? { connector: kind, webhook_url: url.trim() } : { connector: kind };
    const result = await update.mutateAsync(body).catch(() => undefined);
    if (result?.secret) setShown(result.secret);
  };
  const replaceSecret = async () => {
    const issued = await issue.mutateAsync().catch(() => undefined);
    if (issued) setShown(issued.secret);
  };
  const edit = (apply: () => void) => {
    if (update.error) update.reset();
    apply();
  };

  return (
    <>
      <form aria-label={o.connector} className="grid gap-3" onSubmit={submit} noValidate>
        <fieldset className="grid gap-2">
          <legend className="sr-only">{o.connector}</legend>
          {(["none", "webhook"] as const).map((value) => (
            <label key={value} className="flex items-start gap-3">
              <input
                type="radio"
                name="order-connector"
                className="mt-0.5 size-4"
                value={value}
                checked={kind === value}
                disabled={update.isPending}
                onChange={() => edit(() => setKind(value))}
              />
              <span>
                <span>{value === "none" ? o.connectorNone : o.connectorWebhook}</span>
                <span className="block text-muted-foreground">
                  {value === "none" ? o.connectorNoneHelp : o.connectorWebhookHelp}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        {webhook && (
          <div className="grid gap-1">
            <Label htmlFor="order-webhook-url">{o.webhookUrl}</Label>
            <Input
              id="order-webhook-url"
              type="url"
              inputMode="url"
              className="max-w-xl"
              value={url}
              disabled={update.isPending}
              aria-invalid={shownUrlError !== undefined}
              aria-describedby="order-webhook-url-help"
              onChange={(e) => edit(() => setUrl(e.target.value))}
            />
            {shownUrlError && <p className="text-xs text-destructive">{shownUrlError}</p>}
            <p id="order-webhook-url-help" className="text-xs text-muted-foreground">
              {o.webhookUrlHelp}
            </p>
          </div>
        )}
        {secretsWarning && <p className="text-warning">{o.secretsUnavailable}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" disabled={!changed || update.isPending}>
            {update.isPending ? texts.common.saving : texts.common.save}
          </Button>
          {update.isSuccess && !changed && (
            <span className="text-muted-foreground">{o.connectorSaved}</span>
          )}
        </div>
        {update.error &&
          refusal === undefined &&
          !(secretsWarning && isUnavailable(update.error)) && (
            <p role="alert" className="text-destructive">
              {connectorErrorText(update.error)}
            </p>
          )}
      </form>
      {saved.connector === "webhook" && (
        <div className="grid gap-2">
          <div className="grid gap-1">
            <h4 className="font-medium">{o.webhookSecret}</h4>
            <p className="text-muted-foreground">{o.webhookSecretHelp}</p>
          </div>
          {secret ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-muted-foreground">{o.secretStarts}</dt>
              <dd className="font-mono">{`${secret.prefix}…`}</dd>
              <dt className="text-muted-foreground">{o.keyCreated}</dt>
              <dd>{momentText(secret.created_at)}</dd>
            </dl>
          ) : (
            !shown && <p>{o.noSecret}</p>
          )}
          {shown && (
            <ShownOnce
              title={o.newSecret}
              label={o.webhookSecret}
              value={shown}
              note={o.secretShownOnce}
              onDone={done}
            />
          )}
          {!shown && (
            <div>
              <ConfirmAction
                label={o.replaceSecret}
                icon={ReplaceIcon}
                disabled={issue.isPending || !saved.secrets_available}
                onConfirm={replaceSecret}
              >
                {o.replaceSecretConfirm}
              </ConfirmAction>
            </div>
          )}
          {issue.error && (
            <p role="alert" className="text-destructive">
              {connectorErrorText(issue.error)}
            </p>
          )}
        </div>
      )}
    </>
  );
}

/**
 * A secret shown once with «Copy» (the API key, the webhook secret): closing the tab asks while it is
 * on the screen; «Done» hides it for good.
 */
function ShownOnce({
  title,
  label,
  value,
  note,
  onDone,
}: {
  title: string;
  label: string;
  value: string;
  note: string;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState<"yes" | "failed" | undefined>();
  useLeaveWarning(true);
  const texts = useT();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  };
  return (
    <div
      role="status"
      aria-label={title}
      className="grid gap-2 rounded-lg border border-warning bg-warning-surface p-4"
    >
      <p className="font-medium">{title}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          readOnly
          aria-label={label}
          value={value}
          onFocus={(e) => e.target.select()}
          className="min-w-0 flex-1 bg-muted font-mono"
        />
        <Button type="button" variant="outline" onClick={() => void copy()}>
          <CopyIcon className="size-4" />
          {texts.password.copy}
        </Button>
      </div>
      {copied && (
        <p className="text-muted-foreground">
          {copied === "yes" ? texts.orderSettings.keyCopied : texts.password.copyFailed}
        </p>
      )}
      <p>{note}</p>
      <div>
        <Button type="button" size="sm" onClick={onDone}>
          {texts.password.done}
        </Button>
      </div>
    </div>
  );
}

/**
 * The API key of the connector (ADR-0133 п. 3): its first characters and when it was used; a new
 * key is shown once, right here, with «Copy» — the server keeps only its hash.
 */
function ApiKeySection({ projectId }: { projectId: string }) {
  const state = useApiKey(projectId);
  const issue = useIssueApiKey(projectId);
  const revoke = useRevokeApiKey(projectId);
  const [shown, setShown] = useState<string | undefined>();
  const texts = useT();
  const o = texts.orderSettings;
  const key = state.data?.api_key;

  const issueKey = async () => {
    const issued = await issue.mutateAsync().catch(() => undefined);
    if (issued) setShown(issued.key);
  };
  return (
    <section aria-labelledby="order-api-key" className="grid gap-3 border-t pt-4 text-sm">
      <div className="grid gap-1">
        <h3 id="order-api-key" className="font-medium">
          {o.apiKey}
        </h3>
        <p className="text-muted-foreground">{o.apiKeyHelp}</p>
      </div>
      {state.error && (
        <p role="alert" className="text-destructive">
          {texts.common.couldNotLoad(state.error.message)}
        </p>
      )}
      {state.data && !key && !shown && <p>{o.noApiKey}</p>}
      {key && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-muted-foreground">{o.keyStarts}</dt>
          <dd className="font-mono">{`${key.prefix}…`}</dd>
          <dt className="text-muted-foreground">{o.keyCreated}</dt>
          <dd>{momentText(key.created_at)}</dd>
          <dt className="text-muted-foreground">{o.keyUsed}</dt>
          <dd>{key.last_used_at ? momentText(key.last_used_at) : o.keyNeverUsed}</dd>
        </dl>
      )}
      {shown && (
        <ShownOnce
          title={o.newKey}
          label={o.apiKey}
          value={shown}
          note={o.keyShownOnce}
          onDone={() => {
            setShown(undefined);
            issue.reset();
          }}
        />
      )}
      {state.data && !shown && (
        <div className="flex flex-wrap items-start gap-2">
          {key ? (
            <>
              <ConfirmAction
                label={o.replaceKey}
                icon={ReplaceIcon}
                disabled={issue.isPending || revoke.isPending}
                onConfirm={issueKey}
              >
                {o.replaceKeyConfirm}
              </ConfirmAction>
              <ConfirmAction
                label={o.revokeKey}
                icon={RevokeIcon}
                disabled={issue.isPending || revoke.isPending}
                onConfirm={() => revoke.mutateAsync().catch(() => undefined)}
              >
                {o.revokeKeyConfirm}
              </ConfirmAction>
            </>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={issue.isPending}
              onClick={() => void issueKey()}
            >
              <ApiKeyIcon className="size-4" />
              {o.issueKey}
            </Button>
          )}
        </div>
      )}
      {(issue.error || revoke.error) && (
        <p role="alert" className="text-destructive">
          {errorText(issue.error ?? revoke.error)}
        </p>
      )}
    </section>
  );
}
