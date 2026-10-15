import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import type { FormErrors } from "@/lib/errors";
import { browserTimeZone } from "@/lib/validation";
import { CreateProjectForm, type NewProject } from "./create-project-form";

type OnCreate = (project: NewProject) => Promise<FormErrors | undefined>;

function setup(onCreate = vi.fn<OnCreate>(async () => undefined)) {
  render(<CreateProjectForm onCreate={onCreate} />);
  return {
    onCreate,
    name: screen.getByLabelText("Project name") as HTMLInputElement,
    zone: screen.getByLabelText("Time zone") as HTMLInputElement,
    submit: screen.getByRole("button", { name: "Create project" }),
  };
}

describe("CreateProjectForm", () => {
  test("the time zone starts as the browser's own and offers the IANA list", () => {
    const { zone } = setup();
    expect(zone.value).toBe(browserTimeZone());
    const options = [...document.querySelectorAll("#time-zones option")].map(
      (o) => (o as HTMLOptionElement).value,
    );
    expect(options).toContain("Europe/Warsaw");
  });

  test("name and time zone are both required", async () => {
    const { onCreate, zone, submit } = setup();
    await userEvent.clear(zone);
    await userEvent.click(submit);
    expect(screen.getByText("Name is required")).toBeTruthy();
    expect(screen.getByText("Time zone is required")).toBeTruthy();
    expect(onCreate).not.toHaveBeenCalled();
  });

  test("a UTC offset is refused before any request", async () => {
    const { onCreate, name, zone, submit } = setup();
    await userEvent.type(name, "Demo Merch");
    await userEvent.clear(zone);
    await userEvent.type(zone, "+01:00");
    await userEvent.click(submit);
    expect(screen.getByText("Not an IANA time zone, e.g. Europe/Warsaw")).toBeTruthy();
    expect(onCreate).not.toHaveBeenCalled();
  });

  test("a current IANA name missing from the browser's list is sent to the API", async () => {
    const { onCreate, name, zone, submit } = setup();
    await userEvent.type(name, "Kyiv");
    await userEvent.clear(zone);
    await userEvent.type(zone, "Europe/Kyiv");
    await userEvent.click(submit);
    expect(onCreate).toHaveBeenCalledWith({ name: "Kyiv", timezone: "Europe/Kyiv" });
  });

  test("the name field takes at most 200 characters, like the API", () => {
    expect(setup().name.maxLength).toBe(200);
  });

  test("sends name and zone, clears the name after success", async () => {
    const { onCreate, name, zone, submit } = setup();
    await userEvent.type(name, " Demo Merch ");
    await userEvent.clear(zone);
    await userEvent.type(zone, "Europe/Warsaw");
    await userEvent.click(submit);
    expect(onCreate).toHaveBeenCalledWith({ name: "Demo Merch", timezone: "Europe/Warsaw" });
    expect(name.value).toBe("");
  });

  test("a zone the API refuses is shown next to the zone field", async () => {
    const { name, submit } = setup(
      vi.fn<OnCreate>(async () => ({ timezone: "Not an IANA time zone, e.g. Europe/Warsaw" })),
    );
    await userEvent.type(name, "Demo Merch");
    await userEvent.click(submit);
    expect(screen.getByText("Not an IANA time zone, e.g. Europe/Warsaw")).toBeTruthy();
    expect(name.value).toBe("Demo Merch");
  });
});
