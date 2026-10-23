import { type FormEvent, useMemo, useState } from "react";
import { AddIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { FormErrors } from "@/lib/errors";
import {
  browserTimeZone,
  knownTimeZones,
  NAME_MAX_LENGTH,
  validateName,
  validateTimeZone,
} from "@/lib/validation";
import { Field, FormError } from "./field";

export interface NewProject {
  name: string;
  timezone: string;
}

/**
 * New project of a client (Platform admin): name and IANA time zone, both required (ADR-0003).
 * The zone defaults to the browser's own. `onCreate` returns the errors of a refused request.
 */
export function CreateProjectForm({
  onCreate,
}: {
  onCreate: (project: NewProject) => Promise<FormErrors | undefined>;
}) {
  const t = useT().tenants;
  const zones = useMemo(knownTimeZones, []);
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState(browserTimeZone);
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const invalid: FormErrors = {};
    const nameError = validateName(name);
    const zoneError = validateTimeZone(timezone);
    if (nameError) invalid.name = nameError;
    if (zoneError) invalid.timezone = zoneError;
    if (nameError || zoneError) return setErrors(invalid);
    setPending(true);
    const refused = await onCreate({ name: name.trim(), timezone: timezone.trim() });
    setPending(false);
    setErrors(refused ?? {});
    if (!refused) setName("");
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:max-w-md">
      <Field
        id="project-name"
        label={t.projectName}
        value={name}
        maxLength={NAME_MAX_LENGTH}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
      />
      <Field
        id="project-timezone"
        label={t.timeZone}
        list="time-zones"
        autoComplete="off"
        value={timezone}
        onChange={(e) => setTimezone(e.target.value)}
        error={errors.timezone}
      />
      <datalist id="time-zones">
        {zones.map((zone) => (
          <option key={zone} value={zone} />
        ))}
      </datalist>
      <FormError message={errors.form} />
      <Button type="submit" disabled={pending} className="justify-self-start">
        <AddIcon className="size-4" />
        {t.createProject}
      </Button>
    </form>
  );
}
