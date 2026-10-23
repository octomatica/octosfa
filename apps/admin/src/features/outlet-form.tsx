import type { components } from "@sfa/api-client";
import type * as React from "react";
import { type FormEvent, useMemo, useState } from "react";
import { AddIcon, RemoveIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n";
import {
  formCoordinates,
  formValues,
  OUTLET_TEXT_MAX_LENGTH,
  type OutletFormErrors,
  type OutletFormValues,
  osmUrl,
  validateOutletForm,
} from "@/lib/outlet-form";
import { knownTimeZones } from "@/lib/validation";
import { Field, FormError } from "./field";

type Outlet = components["schemas"]["Outlet"];

type TextKey = Exclude<keyof OutletFormValues, "attributes">;

/**
 * Fields of an outlet (task 3.5): code, name, address, classification, coordinates as numbers with
 * a link to OpenStreetMap (ADR-0034 п. 5, no map picker), geofence radius, time zone, attributes.
 * `onSubmit` returns the errors of a refused request.
 */
export function OutletForm({
  outlet,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  outlet?: Outlet;
  submitLabel: string;
  onSubmit: (values: OutletFormValues) => Promise<OutletFormErrors | undefined>;
  onCancel: () => void;
}) {
  const texts = useT();
  const t = texts.outlets;
  const zones = useMemo(knownTimeZones, []);
  const [values, setValues] = useState(() => formValues(outlet));
  const [nextRow, setNextRow] = useState(values.attributes.length);
  const [errors, setErrors] = useState<OutletFormErrors>({});
  const [pending, setPending] = useState(false);
  const coordinates = formCoordinates(values);

  const set = (key: TextKey) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));
  const field = (
    key: TextKey,
    label: string,
    extra: Omit<React.ComponentProps<typeof Input>, "id"> = {},
  ) => (
    <Field
      id={`outlet-${key}`}
      label={label}
      value={values[key]}
      maxLength={OUTLET_TEXT_MAX_LENGTH}
      onChange={set(key)}
      error={errors[key]}
      {...extra}
    />
  );
  const setAttribute = (id: number, change: { key?: string; value?: string }) =>
    setValues((v) => ({
      ...v,
      attributes: v.attributes.map((a) => (a.id === id ? { ...a, ...change } : a)),
    }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const invalid = validateOutletForm(values);
    if (Object.keys(invalid).length > 0) return setErrors(invalid);
    setPending(true);
    const refused = await onSubmit(values);
    setPending(false);
    setErrors(refused ?? {});
  }

  return (
    <form onSubmit={submit} noValidate aria-label={t.form} className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>{t.outlet}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {field("external_code", t.code, { autoComplete: "off" })}
          {field("name", t.name)}
          {field("address", t.address)}
          {field("city", t.city)}
          {field("region", t.region)}
          {field("chain", t.chain)}
          {field("channel", t.channel)}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.location}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {field("latitude", t.latitude, { inputMode: "decimal", placeholder: "54.3520" })}
          {field("longitude", t.longitude, { inputMode: "decimal", placeholder: "18.6466" })}
          <p className="text-sm sm:col-span-2">
            {coordinates ? (
              <a
                href={osmUrl(coordinates.latitude, coordinates.longitude)}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                {t.openMap}
              </a>
            ) : (
              <span className="text-muted-foreground">{t.noGeofence}</span>
            )}
          </p>
          {field("geofence_radius_m", t.radius, {
            inputMode: "numeric",
            placeholder: t.templateRadius,
          })}
          <div className="grid gap-2">
            {field("timezone", t.timeZone, {
              list: "outlet-time-zones",
              autoComplete: "off",
              placeholder: t.byCoordinates,
            })}
            <p className="text-xs text-muted-foreground">{t.timezoneHelp}</p>
          </div>
          <datalist id="outlet-time-zones">
            {zones.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.attributes}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {values.attributes.length === 0 && (
            <p className="text-sm text-muted-foreground">{t.noAttributes}</p>
          )}
          {values.attributes.map((a, index) => (
            <div key={a.id} className="flex flex-wrap items-center gap-2">
              <Input
                aria-label={t.attributeName(index + 1)}
                placeholder={t.attributeNamePlaceholder}
                className="max-w-56"
                maxLength={OUTLET_TEXT_MAX_LENGTH}
                value={a.key}
                onChange={(e) => setAttribute(a.id, { key: e.target.value })}
              />
              <Input
                aria-label={t.attributeValue(index + 1)}
                placeholder={t.value}
                className="max-w-72"
                maxLength={OUTLET_TEXT_MAX_LENGTH}
                value={a.value}
                onChange={(e) => setAttribute(a.id, { value: e.target.value })}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t.removeAttribute(index + 1)}
                onClick={() =>
                  setValues((v) => ({
                    ...v,
                    attributes: v.attributes.filter((other) => other.id !== a.id),
                  }))
                }
              >
                <RemoveIcon className="size-4" />
                {t.remove}
              </Button>
            </div>
          ))}
          {errors.attributes && <p className="text-sm text-destructive">{errors.attributes}</p>}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="justify-self-start"
            onClick={() => {
              setValues((v) => ({
                ...v,
                attributes: [...v.attributes, { id: nextRow, key: "", value: "" }],
              }));
              setNextRow((n) => n + 1);
            }}
          >
            <AddIcon className="size-4" />
            {t.addAttribute}
          </Button>
          <p className="text-xs text-muted-foreground">{t.emptyRemoves}</p>
        </CardContent>
      </Card>

      <FormError message={errors.form} />
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {submitLabel}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          {texts.common.cancel}
        </Button>
      </div>
    </form>
  );
}
