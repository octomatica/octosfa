import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import type { FormErrors } from "@/lib/errors";
import { CreateTenantForm } from "./create-tenant-form";

type OnCreate = (name: string) => Promise<FormErrors | undefined>;

function setup(onCreate = vi.fn<OnCreate>(async () => undefined)) {
  render(<CreateTenantForm onCreate={onCreate} />);
  return {
    onCreate,
    name: screen.getByLabelText("Client name") as HTMLInputElement,
    submit: screen.getByRole("button", { name: "Create client" }),
  };
}

describe("CreateTenantForm", () => {
  test("an empty name is refused before any request", async () => {
    const { onCreate, name, submit } = setup();
    await userEvent.type(name, "   ");
    await userEvent.click(submit);
    expect(screen.getByText("Name is required")).toBeTruthy();
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(onCreate).not.toHaveBeenCalled();
  });

  test("the field takes at most 200 characters, like the API", () => {
    const { name } = setup();
    expect(name.maxLength).toBe(200);
  });

  test("sends the trimmed name and clears the field after success", async () => {
    const { onCreate, name, submit } = setup();
    await userEvent.type(name, "  Demo  ");
    await userEvent.click(submit);
    expect(onCreate).toHaveBeenCalledWith("Demo");
    expect(name.value).toBe("");
  });

  test("a refusal of the API stays next to the field, the input is kept", async () => {
    const { name, submit } = setup(
      vi.fn<OnCreate>(async () => ({ name: "A client with this name already exists" })),
    );
    await userEvent.type(name, "Demo");
    await userEvent.click(submit);
    expect(screen.getByText("A client with this name already exists")).toBeTruthy();
    expect(name.value).toBe("Demo");
  });

  test("an error not about the field is shown under the form", async () => {
    const { name, submit } = setup(vi.fn<OnCreate>(async () => ({ form: "Platform admin only" })));
    await userEvent.type(name, "Demo");
    await userEvent.click(submit);
    expect(screen.getByRole("alert").textContent).toBe("Platform admin only");
  });
});
