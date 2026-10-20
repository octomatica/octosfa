// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { ApiError } from "./errors";
import {
  CYCLE_WEEKS_MAX,
  createRuleRequest,
  daysText,
  localDate,
  type PlanRuleFormValues,
  POSITION_MAX,
  periodText,
  ruleFormErrors,
  ruleFormValues,
  updateRuleRequest,
  validateRuleForm,
  withoutTemplateText,
} from "./plan";

const RULE = {
  id: "0f000000-0000-4000-8000-000000000001",
  user: { id: "0c000000-0000-4000-8000-000000000005", name: "Anna Field" },
  outlet: { id: "0e000000-0000-4000-8000-000000000001", external_code: "SHOP-1", name: "Shop 1" },
  weekdays: [4, 1],
  cycle_weeks: 1,
  valid_from: "2026-10-20",
  valid_to: null,
  template_key: "audit",
  template_missing: false,
  position: 2,
  active: true,
  created_at: "2026-10-20T08:00:00.000Z",
};

describe("rules as text", () => {
  test.each([
    [{ weekdays: [4, 1], cycle_weeks: 1, valid_from: "2026-10-20" }, "Mon, Thu"],
    [{ weekdays: [1], cycle_weeks: 2, valid_from: "2026-10-20" }, "Every 2 weeks: Mon"],
    [{ weekdays: null, cycle_weeks: 1, valid_from: "2026-10-21" }, "Once: 21 Oct 2026"],
    [{ weekdays: [7, 9], cycle_weeks: 1, valid_from: "2026-10-20" }, "Sun, 9"],
  ])("daysText %#", (rule, text) => {
    expect(daysText(rule)).toBe(text);
  });

  test.each([
    [{ weekdays: [1], valid_from: "2026-10-20", valid_to: null }, "From 20 Oct 2026"],
    [
      { weekdays: [1], valid_from: "2026-10-20", valid_to: "2026-12-31" },
      "20 Oct 2026 – 31 Dec 2026",
    ],
    [{ weekdays: null, valid_from: "2026-10-21", valid_to: "2026-10-21" }, "—"],
  ])("periodText %#", (rule, text) => {
    expect(periodText(rule)).toBe(text);
  });

  test("localDate: the calendar day of the project, else of the browser", () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(localDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // 22:30 UTC is already the next day in Warsaw and still the same day in New York.
    const late = new Date("2026-10-19T22:30:00Z");
    expect(localDate(late, "Europe/Warsaw")).toBe("2026-10-20");
    expect(localDate(late, "America/New_York")).toBe("2026-10-19");
  });
});

describe("the rule form", () => {
  const today = "2026-10-20";
  const filled = (overrides: Partial<PlanRuleFormValues> = {}): PlanRuleFormValues => ({
    ...ruleFormValues(today),
    user_id: RULE.user.id,
    outlet: RULE.outlet,
    weekdays: [4, 1],
    ...overrides,
  });

  test("a new rule: repeating from today, any template", () => {
    expect(ruleFormValues(today)).toEqual({
      user_id: "",
      outlet: null,
      kind: "repeating",
      weekdays: [],
      cycle_weeks: "1",
      valid_from: today,
      valid_to: "",
      date: today,
      template_key: "",
      position: "",
    });
  });

  test("a stored repeating rule and a stored one-off rule", () => {
    expect(ruleFormValues(today, { ...RULE, valid_to: "2026-12-31" })).toMatchObject({
      kind: "repeating",
      weekdays: [4, 1],
      valid_from: "2026-10-20",
      valid_to: "2026-12-31",
      template_key: "audit",
      position: "2",
    });
    expect(
      ruleFormValues(today, {
        ...RULE,
        weekdays: null,
        valid_from: "2026-11-05",
        valid_to: "2026-11-05",
        template_key: null,
        position: null,
      }),
    ).toMatchObject({
      kind: "once",
      weekdays: [],
      date: "2026-11-05",
      valid_from: today,
      valid_to: "",
      template_key: "",
      position: "",
    });
  });

  test("checks of a new rule", () => {
    expect(validateRuleForm(ruleFormValues(today), true)).toEqual({
      user_id: "Choose an employee",
      outlet_id: "Choose an outlet",
      weekdays: "Choose at least one day",
    });
    expect(validateRuleForm(filled(), true)).toEqual({});
    // A change keeps the employee and outlet of the rule: not checked.
    expect(validateRuleForm({ ...filled(), user_id: "", outlet: null }, false)).toEqual({});
  });

  test.each([
    [{ cycle_weeks: "0" }, { cycle_weeks: `A whole number from 1 to ${CYCLE_WEEKS_MAX}` }],
    [{ cycle_weeks: "53" }, { cycle_weeks: `A whole number from 1 to ${CYCLE_WEEKS_MAX}` }],
    [{ cycle_weeks: "1.5" }, { cycle_weeks: `A whole number from 1 to ${CYCLE_WEEKS_MAX}` }],
    [{ valid_from: "" }, { valid_from: "Choose the first day" }],
    [{ valid_to: "2026-02-30" }, { valid_to: "Not a date" }],
    [{ valid_to: "2026-10-19" }, { valid_to: "Not before the first day" }],
    [{ valid_from: "", valid_to: "2026-10-19" }, { valid_from: "Choose the first day" }],
    [{ position: "-1" }, { position: `A whole number from 0 to ${POSITION_MAX}` }],
    [{ position: "1000001" }, { position: `A whole number from 0 to ${POSITION_MAX}` }],
    [{ kind: "once" as const, date: "" }, { date: "Choose the day of the visit" }],
    [{ kind: "once" as const, weekdays: [], valid_from: "" }, {}],
  ])("field checks %#", (overrides, errors) => {
    expect(validateRuleForm(filled(overrides), true)).toEqual(errors);
  });

  test("requests: repeating, one-off, a change without employee and outlet", () => {
    expect(
      createRuleRequest(
        filled({
          cycle_weeks: " 2 ",
          valid_to: "2026-12-31",
          template_key: "audit",
          position: "3",
        }),
      ),
    ).toEqual({
      user_id: RULE.user.id,
      outlet_id: RULE.outlet.id,
      weekdays: [1, 4],
      cycle_weeks: 2,
      valid_from: today,
      valid_to: "2026-12-31",
      template_key: "audit",
      position: 3,
    });
    expect(createRuleRequest(filled({ kind: "once", date: "2026-11-05" }))).toEqual({
      user_id: RULE.user.id,
      outlet_id: RULE.outlet.id,
      weekdays: null,
      cycle_weeks: 1,
      valid_from: "2026-11-05",
      valid_to: null,
      template_key: null,
      position: null,
    });
    expect(createRuleRequest({ ...filled(), outlet: null }).outlet_id).toBe("");
    expect(updateRuleRequest(filled())).toEqual({
      weekdays: [1, 4],
      cycle_weeks: 1,
      valid_from: today,
      valid_to: null,
      template_key: null,
      position: null,
    });
  });

  test("the limits are those of CreatePlanRuleRequest in admin.yaml", () => {
    const doc = parse(
      readFileSync(new URL("../../../../contracts/openapi/admin.yaml", import.meta.url), "utf8"),
    );
    const props = doc.components.schemas.CreatePlanRuleRequestInput.properties;
    expect(props.cycle_weeks.maximum).toBe(CYCLE_WEEKS_MAX);
    expect(props.position.maximum).toBe(POSITION_MAX);
    expect(props.position.minimum).toBe(0);
  });
});

describe("a refused save at its field", () => {
  test.each([
    [
      "body/user_id Not a field worker of this project",
      "repeating",
      { user_id: "Not a field worker of this project" },
    ],
    [
      "body/outlet_id The outlet is deactivated",
      "repeating",
      { outlet_id: "The outlet is deactivated" },
    ],
    ["body/weekdays/0 must be <= 7", "repeating", { weekdays: "must be <= 7" }],
    ["body/valid_to Before valid_from", "repeating", { valid_to: "Before valid_from" }],
    [
      "body/valid_from A one-off visit needs its date",
      "once",
      { date: "A one-off visit needs its date" },
    ],
    ["body/template_key", "repeating", { template_key: "body/template_key" }],
    ["body/other Something", "repeating", { form: "body/other Something" }],
    ["Only admins keep the plan", "repeating", { form: "Only admins keep the plan" }],
  ] as const)("%s", (message, kind, errors) => {
    expect(ruleFormErrors(new ApiError(400, message), kind)).toEqual(errors);
  });

  test("not a 400, or no server", () => {
    expect(ruleFormErrors(new ApiError(404, "body/user_id gone"), "repeating")).toEqual({
      form: "body/user_id gone",
    });
    expect(ruleFormErrors(new TypeError("Failed to fetch"), "repeating")).toEqual({
      form: "Cannot reach the server. Check your connection and try again.",
    });
  });
});

describe("withoutTemplateText", () => {
  test.each([
    [[], undefined],
    [[{ template_key: "audit", rules: 0 }], undefined],
    [
      [{ template_key: "audit", rules: 1 }],
      "1 plan rule uses a template that is not in this version: audit (1). Their planned visits show “No visit form”.",
    ],
    [
      [
        { template_key: "audit", rules: 2 },
        { template_key: "promo", rules: 1 },
      ],
      "3 plan rules use templates that are not in this version: audit (2), promo (1). Their planned visits show “No visit form”.",
    ],
  ])("%#", (list, text) => {
    expect(withoutTemplateText(list)).toBe(text);
  });
});
