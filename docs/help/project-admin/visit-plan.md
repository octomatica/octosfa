---
title: Visit plan
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/plan]
order: 50
---

The visit plan says which outlet a field worker visits on which day. It is kept as **rules**: "Anna
visits outlet 1024 every Monday and Thursday" or "Anna visits outlet 1024 once on 12 Nov". The
phone shows the planned visits of the day as the field worker's route, in the order you set.

## Add a rule

1. Open the project and go to **Visit plan**.
2. Select **New rule**.
3. Choose the **Employee** and the **Outlet**. The rule also assigns the outlet to the employee.
4. In **Visits**, choose:
   - **Repeating** — tick the **Days** of the week, set **Every N weeks** (1 — every week, 2 — every
     other week) and the period in **Valid from** and **Valid to** (empty — no end);
   - **One visit** — the **Date** of the visit.
5. Choose the **Template**, or leave **Any applicable**: then the app offers the templates that apply
   to the outlet.
6. Optionally set the **Order in the day**: the position of the visit in the employee's route.
7. Select **Create rule**.

**Edit** changes a rule; its employee and outlet stay. **Deactivate** removes the rule's future
visits from the plan; the outlet stays assigned. **Activate** plans them again.

## Import rules from a file

In **Import rules**, select **Download template** for the columns: `user_email`, `outlet_code`, then
`weekdays` (Mon…Sun or 1–7) with `cycle_weeks`, `valid_from` and `valid_to`, or `date` of one visit;
`template_key`, `position` and `active` are optional. Choose the CSV or XLSX file in **Rules file**
and select **Import**.

Rows of one employee and outlet replace that pair's active rules: rules not in the file for that pair
are deactivated. The result shows how many rules were created, deactivated and left unchanged.

## Check a day

**Plan for a day** shows the planned visits of a **Date**, for all employees or one: employee, order,
outlet, address and template. Days more than 7 days after today are a **preview from the rules**:
they are not sent to phones yet.

Phones get the plan from yesterday to 7 days ahead with their next sync, so a change reaches the
field worker after their next sync.

## Rules

**Rules** lists the rules, filtered by **Employee** and **Outlet**; **Show deactivated** adds the
inactive ones. A rule whose template the current version no longer has shows **No visit form**:
edit it and choose another template.

A visit that was not planned (when the template allows unplanned visits) counts in the reports as
**Unplanned** and does not change plan completion.
