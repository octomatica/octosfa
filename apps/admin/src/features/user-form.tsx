import { type FormEvent, useState } from "react";
import { AddIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n";
import { ROLE_LABELS } from "@/lib/access";
import {
  canTakeOrders,
  EMAIL_MAX_LENGTH,
  hasSupervisor,
  type ProjectUser,
  USER_NAME_MAX_LENGTH,
  USER_ROLES,
  type UserFormErrors,
  type UserFormValues,
  type UserRole,
  validateUserForm,
} from "@/lib/users";
import { Field, FormError } from "./field";

const SELECT = "h-9 rounded-md border bg-transparent px-2 text-sm";

/**
 * Fields of a user (task 4.4, ADR-0049 В1): email (only when adding), name, role, — for a field
 * worker or supervisor — the supervisor and — for a field worker — «Can create orders» (task O.9). `onSubmit` returns the errors of a refused request.
 * `lockRole` keeps the role as is (the admin's own: the API refuses to change it).
 */
export function UserForm({
  user,
  supervisors,
  submitLabel,
  lockRole,
  onSubmit,
}: {
  user?: ProjectUser;
  /** Supervisors to choose from (`supervisorOptions`). */
  supervisors: readonly ProjectUser[];
  submitLabel: string;
  lockRole?: boolean;
  onSubmit: (values: UserFormValues) => Promise<UserFormErrors | undefined>;
}) {
  const creating = !user;
  const initial = (): UserFormValues => ({
    email: user?.email ?? "",
    name: user?.name ?? "",
    role: user?.role ?? "field_worker",
    supervisorId: user?.supervisor_id ?? "",
    canOrder: user?.can_order ?? false,
  });
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<UserFormErrors>({});
  const [pending, setPending] = useState(false);
  const prefix = user ? `user-${user.id}` : "new-user";
  const t = useT().users;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const invalid = validateUserForm(values, creating);
    if (Object.keys(invalid).length > 0) return setErrors(invalid);
    setPending(true);
    const refused = await onSubmit(values);
    setPending(false);
    setErrors(refused ?? {});
    if (!refused && creating) setValues(initial());
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={creating ? t.newUser : t.form}
      className="grid gap-4 sm:grid-cols-2"
    >
      {creating && (
        <Field
          id={`${prefix}-email`}
          label={t.email}
          type="email"
          autoComplete="off"
          maxLength={EMAIL_MAX_LENGTH}
          value={values.email}
          onChange={(e) => setValues((v) => ({ ...v, email: e.target.value }))}
          error={errors.email}
        />
      )}
      <Field
        id={`${prefix}-name`}
        label={t.name}
        autoComplete="off"
        maxLength={USER_NAME_MAX_LENGTH}
        value={values.name}
        onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
        error={errors.name}
      />
      <div className="grid gap-2">
        <Label htmlFor={`${prefix}-role`}>{t.role}</Label>
        <select
          id={`${prefix}-role`}
          className={SELECT}
          value={values.role}
          disabled={lockRole}
          onChange={(e) => setValues((v) => ({ ...v, role: e.target.value as UserRole }))}
        >
          {USER_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
        {lockRole && <p className="text-sm text-muted-foreground">{t.ownRole}</p>}
      </div>
      {hasSupervisor(values.role) && (
        <div className="grid gap-2">
          <Label htmlFor={`${prefix}-supervisor`}>{t.supervisor}</Label>
          <select
            id={`${prefix}-supervisor`}
            className={SELECT}
            value={values.supervisorId}
            aria-invalid={errors.supervisorId ? true : undefined}
            aria-describedby={errors.supervisorId ? `${prefix}-supervisor-error` : undefined}
            onChange={(e) => setValues((v) => ({ ...v, supervisorId: e.target.value }))}
          >
            <option value="">{t.noSupervisor}</option>
            {supervisors.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.email})
              </option>
            ))}
          </select>
          {errors.supervisorId && (
            <p id={`${prefix}-supervisor-error`} className="text-sm text-destructive">
              {errors.supervisorId}
            </p>
          )}
        </div>
      )}
      {canTakeOrders(values.role) && (
        <div className="grid gap-1 sm:col-span-2">
          <label className="flex items-start gap-3 text-sm">
            <input
              id={`${prefix}-can-order`}
              type="checkbox"
              className="mt-0.5 size-4"
              checked={values.canOrder}
              aria-invalid={errors.canOrder ? true : undefined}
              aria-describedby={`${prefix}-can-order-help`}
              onChange={(e) => setValues((v) => ({ ...v, canOrder: e.target.checked }))}
            />
            <span>
              <span className="font-medium">{t.canOrder}</span>
              <span id={`${prefix}-can-order-help`} className="block text-muted-foreground">
                {t.canOrderHelp}
              </span>
            </span>
          </label>
          {errors.canOrder && <p className="text-sm text-destructive">{errors.canOrder}</p>}
        </div>
      )}
      <div className="grid gap-2 sm:col-span-2">
        <FormError message={errors.form} />
        <div>
          <Button type="submit" disabled={pending}>
            {creating && <AddIcon className="size-4" />}
            {pending ? t.saving : submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}
