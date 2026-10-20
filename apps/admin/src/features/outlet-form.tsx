import type { components } from "@sfa/api-client";
import type * as React from "react";
import { type FormEvent, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
    <form onSubmit={submit} noValidate aria-label="Outlet form" className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Outlet</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {field("external_code", "Code", { autoComplete: "off" })}
          {field("name", "Name")}
          {field("address", "Address")}
          {field("city", "City")}
          {field("region", "Region")}
          {field("chain", "Chain")}
          {field("channel", "Channel")}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Location</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {field("latitude", "Latitude", { inputMode: "decimal", placeholder: "54.3520" })}
          {field("longitude", "Longitude", { inputMode: "decimal", placeholder: "18.6466" })}
          <p className="text-sm sm:col-span-2">
            {coordinates ? (
              <a
                href={osmUrl(coordinates.latitude, coordinates.longitude)}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                Open on OpenStreetMap
              </a>
            ) : (
              <span className="text-muted-foreground">
                Without coordinates the app does not check the geofence at this outlet.
              </span>
            )}
          </p>
          {field("geofence_radius_m", "Geofence radius, m", {
            inputMode: "numeric",
            placeholder: "Template's radius",
          })}
          <div className="grid gap-2">
            {field("timezone", "Time zone", {
              list: "outlet-time-zones",
              autoComplete: "off",
              placeholder: "By the coordinates",
            })}
            <p className="text-xs text-muted-foreground">
              Leave empty to set it by the coordinates, or the project's without them.
            </p>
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
          <CardTitle>Attributes</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {values.attributes.length === 0 && (
            <p className="text-sm text-muted-foreground">No attributes.</p>
          )}
          {values.attributes.map((a, index) => (
            <div key={a.id} className="flex flex-wrap items-center gap-2">
              <Input
                aria-label={`Attribute ${index + 1} name`}
                placeholder="Name, e.g. Format"
                className="max-w-56"
                maxLength={OUTLET_TEXT_MAX_LENGTH}
                value={a.key}
                onChange={(e) => setAttribute(a.id, { key: e.target.value })}
              />
              <Input
                aria-label={`Attribute ${index + 1} value`}
                placeholder="Value"
                className="max-w-72"
                maxLength={OUTLET_TEXT_MAX_LENGTH}
                value={a.value}
                onChange={(e) => setAttribute(a.id, { value: e.target.value })}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Remove attribute ${index + 1}`}
                onClick={() =>
                  setValues((v) => ({
                    ...v,
                    attributes: v.attributes.filter((other) => other.id !== a.id),
                  }))
                }
              >
                Remove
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
            + attribute
          </Button>
          <p className="text-xs text-muted-foreground">
            An attribute with an empty value is removed from the outlet.
          </p>
        </CardContent>
      </Card>

      <FormError message={errors.form} />
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {submitLabel}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
