import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { Rich } from "./rich";

test("puts the nodes in place of their names; an unknown name stays as written", () => {
  const { container } = render(
    <p>
      <Rich text="Match by {code}, then {missing}." values={{ code: <code>external_code</code> }} />
    </p>,
  );
  expect(container.innerHTML).toBe("<p>Match by <code>external_code</code>, then {missing}.</p>");
});
