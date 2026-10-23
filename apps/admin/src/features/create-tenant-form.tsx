import { type FormEvent, useState } from "react";
import { AddIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { FormErrors } from "@/lib/errors";
import { NAME_MAX_LENGTH, validateName } from "@/lib/validation";
import { Field, FormError } from "./field";

/** New client (Platform admin): a name. `onCreate` returns the errors of a refused request. */
export function CreateTenantForm({
  onCreate,
}: {
  onCreate: (name: string) => Promise<FormErrors | undefined>;
}) {
  const t = useT().tenants;
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const nameError = validateName(name);
    if (nameError) return setErrors({ name: nameError });
    setPending(true);
    const refused = await onCreate(name.trim());
    setPending(false);
    setErrors(refused ?? {});
    if (!refused) setName("");
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:max-w-md">
      <Field
        id="tenant-name"
        label={t.clientName}
        value={name}
        maxLength={NAME_MAX_LENGTH}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
      />
      <FormError message={errors.form} />
      <Button type="submit" disabled={pending} className="justify-self-start">
        <AddIcon className="size-4" />
        {t.create}
      </Button>
    </form>
  );
}
