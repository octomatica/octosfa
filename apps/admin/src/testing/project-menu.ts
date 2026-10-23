import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/** The side menu of the open project (issue 322). */
export async function projectMenu() {
  return within(await screen.findByRole("navigation", { name: "Project" }));
}

/** From a list of projects: opens `project`, then its section `section` from the side menu. */
export async function openSection(project: string, section: string) {
  await userEvent.click(await screen.findByRole("link", { name: project }));
  await userEvent.click(await (await projectMenu()).findByRole("link", { name: section }));
}
