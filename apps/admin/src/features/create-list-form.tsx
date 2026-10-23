import { type FormEvent, useState } from "react";
import { AddIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n";
import { ApiError, cannotReach, type FormErrors } from "@/lib/errors";
import { LIST_KIND_LABELS, type ListKind } from "@/lib/product-file";
import {
  LIST_KEY_MAX_LENGTH,
  NAME_MAX_LENGTH,
  validateListKey,
  validateName,
} from "@/lib/validation";
import { Field, FormError } from "./field";

export interface NewList {
  key: string;
  name: string;
  kind: ListKind;
}

/** A refused new list next to its field: a taken key (409) and a bad key at the key. */
export function listFormErrors(err: unknown): FormErrors {
  if (!(err instanceof ApiError)) return { form: cannotReach() };
  if (err.status === 409 || (err.status === 400 && /key/i.test(err.message)))
    return { key: err.message };
  if (err.status === 400 && /name/i.test(err.message)) return { name: err.message };
  return { form: err.message };
}

/**
 * New SKU list of a project (ADR-0030 п. 2): key, name and kind. The kind does not change later;
 * the SKU or the matrix rules come by file. `onCreate` returns the errors of a refused request.
 */
export function CreateListForm({
  onCreate,
}: {
  onCreate: (list: NewList) => Promise<FormErrors | undefined>;
}) {
  const texts = useT();
  const t = texts.productLists;
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ListKind>("static");
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const invalid: FormErrors = {};
    const keyError = validateListKey(key);
    const nameError = validateName(name);
    if (keyError) invalid.key = keyError;
    if (nameError) invalid.name = nameError;
    if (keyError || nameError) return setErrors(invalid);
    setPending(true);
    const refused = await onCreate({ key: key.trim(), name: name.trim(), kind });
    setPending(false);
    setErrors(refused ?? {});
    if (!refused) {
      setKey("");
      setName("");
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:max-w-md">
      <Field
        id="list-key"
        label={t.key}
        value={key}
        maxLength={LIST_KEY_MAX_LENGTH}
        placeholder={t.keyPlaceholder}
        onChange={(e) => setKey(e.target.value)}
        error={errors.key}
      />
      <Field
        id="list-name"
        label={t.listName}
        value={name}
        maxLength={NAME_MAX_LENGTH}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
      />
      <div className="grid gap-2">
        <Label htmlFor="list-kind">{t.kind}</Label>
        <select
          id="list-kind"
          className="h-9 rounded-md border bg-transparent px-2 text-sm"
          value={kind}
          onChange={(e) => setKind(e.target.value as ListKind)}
        >
          {(Object.keys(LIST_KIND_LABELS) as ListKind[]).map((k) => (
            <option key={k} value={k}>
              {LIST_KIND_LABELS[k]}
            </option>
          ))}
        </select>
      </div>
      <FormError message={errors.form} />
      <Button type="submit" disabled={pending} className="justify-self-start">
        <AddIcon className="size-4" />
        {t.create}
      </Button>
    </form>
  );
}
