import { type FormEvent, useState } from "react";
import { ApiKeyIcon, CopyIcon, ReplaceIcon, RevokeIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmAction } from "@/features/confirm-action";
import {
  type OrderSettings,
  useApiKey,
  useIssueApiKey,
  useOrderSettings,
  useRevokeApiKey,
  useUpdateOrderSettings,
} from "@/features/orders/queries";
import { useLeaveWarning } from "@/features/password-dialog";
import { useT } from "@/i18n";
import { ApiError, errorText } from "@/lib/errors";
import {
  momentText,
  ORDER_SWITCHES,
  type OrderSettingsForm,
  orderFormOf,
  orderSettingsBody,
  vatRateError,
  vatRateRefusal,
} from "@/lib/orders";

/**
 * «Orders» of the project settings (task O.9, RFC-7 «Настройки проекта», ADR-0134): the switch, the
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
        <ConnectorSection />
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
 * The connector of the project (RFC-7 «Коннекторы»). Only «None» exists until task O.8 adds the
 * choice of «Webhook» with its signing secret here.
 */
function ConnectorSection() {
  const o = useT().orderSettings;
  return (
    <section aria-labelledby="order-connector" className="grid gap-1 border-t pt-4 text-sm">
      <h3 id="order-connector" className="font-medium">
        {o.connector}
      </h3>
      <p>{o.connectorNone}</p>
      <p className="text-muted-foreground">{o.connectorNoneHelp}</p>
    </section>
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
  const [copied, setCopied] = useState<"yes" | "failed" | undefined>();
  useLeaveWarning(shown !== undefined);
  const texts = useT();
  const o = texts.orderSettings;
  const key = state.data?.api_key;

  const issueKey = async () => {
    setCopied(undefined);
    const issued = await issue.mutateAsync().catch(() => undefined);
    if (issued) setShown(issued.key);
  };
  const copy = async () => {
    if (!shown) return;
    try {
      await navigator.clipboard.writeText(shown);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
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
        <div
          role="status"
          aria-label={o.newKey}
          className="grid gap-2 rounded-lg border border-warning bg-warning-surface p-4"
        >
          <p className="font-medium">{o.newKey}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              readOnly
              aria-label={o.apiKey}
              value={shown}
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
              {copied === "yes" ? o.keyCopied : texts.password.copyFailed}
            </p>
          )}
          <p>{o.keyShownOnce}</p>
          <div>
            <Button type="button" size="sm" onClick={() => setShown(undefined)}>
              {texts.password.done}
            </Button>
          </div>
        </div>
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
