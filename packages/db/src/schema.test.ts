// Foreign keys. Auth tables (ADR-0002): a device and a session belong to an account, a refresh
// token to a session and to the token it was issued for (ADR-0014), a key copy to an account and
// a device (ADR-0042). Tables of slices 1–4: a row refers to its parent through tenant_id and
// project_id. Reads drizzle's table config, which resolves the references.
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { expect, test } from "vitest";
import {
  answer,
  assignment,
  authSession,
  cancelReason,
  chat,
  chatAttachment,
  chatMember,
  chatMessage,
  configDraft,
  configVersion,
  contract,
  contractPriceRule,
  counterparty,
  dbKeyCopy,
  device,
  locationPoint,
  outlet,
  outletAssortment,
  outletAttribute,
  outletClosedDay,
  photo,
  platformAccessLog,
  priceList,
  product,
  productAttribute,
  productGroup,
  productGroupMember,
  productList,
  productListItem,
  productListRule,
  productPrice,
  projectApiKey,
  projectMembership,
  promo,
  promoOutlet,
  refreshToken,
  reportExport,
  salesOrder,
  salesOrderFinalLine,
  salesOrderLine,
  stock,
  userSyncState,
  visit,
  visitPlan,
  visitPlanRule,
  visitRejection,
  visitTask,
  warehouse,
} from "./schema.ts";

function references(table: PgTable) {
  return getTableConfig(table)
    .foreignKeys.map((fk) => {
      const ref = fk.reference();
      const target = getTableConfig(ref.foreignTable).name;
      return `${ref.columns.map((c) => c.name).join(",")} -> ${target}.${ref.foreignColumns.map((c) => c.name).join(",")}`;
    })
    .sort();
}

test("auth tables reference accounts, devices and sessions", () => {
  expect(references(device)).toEqual(["user_id -> user.id"]);
  expect(references(authSession)).toEqual(["device_id -> device.id", "user_id -> user.id"]);
  expect(references(refreshToken)).toEqual([
    "parent_id -> refresh_token.id",
    "session_id -> auth_session.id",
  ]);
  // A copy of a phone database key belongs to a user and to the device it was saved from (ADR-0042).
  expect(references(dbKeyCopy)).toEqual(["device_id -> device.id", "user_id -> user.id"]);
});

test("slice 1 tables reference rows of their own project", () => {
  expect(references(outlet)).toEqual(["tenant_id,project_id -> project.tenant_id,id"]);
  expect(references(outletAttribute)).toEqual(["tenant_id,project_id -> project.tenant_id,id"]);
  expect(references(assignment)).toEqual([
    "tenant_id,project_id,outlet_id -> outlet.tenant_id,project_id,id",
    "user_id -> user.id",
  ]);
  expect(references(configVersion)).toEqual([
    "published_by -> user.id",
    "tenant_id,project_id -> project.tenant_id,id",
  ]);
  // Plan link and cancellation reason: slice 3 (ADR-0036).
  expect(references(visit)).toEqual([
    "tenant_id,project_id,cancel_reason_key -> cancel_reason.tenant_id,project_id,key",
    "tenant_id,project_id,config_version -> config_version.tenant_id,project_id,version",
    "tenant_id,project_id,outlet_id -> outlet.tenant_id,project_id,id",
    "tenant_id,project_id,visit_plan_id,user_id,outlet_id,local_date -> visit_plan.tenant_id,project_id,id,user_id,outlet_id,plan_date",
    "user_id -> user.id",
  ]);
  // product_id of answers and photos: the SKU of a per_product block (slice 2, ADR-0027);
  // task_id: the task whose result it is (slice 4, ADR-0050 п. 4).
  for (const table of [answer, photo]) {
    expect(references(table)).toEqual([
      "tenant_id,project_id,product_id -> product.tenant_id,project_id,id",
      "tenant_id,project_id,task_id -> visit_task.tenant_id,project_id,id",
      "tenant_id,project_id,visit_id,local_date -> visit.tenant_id,project_id,id,local_date",
    ]);
  }
});

test("slice 2 tables reference rows of their own project", () => {
  const toProject = "tenant_id,project_id -> project.tenant_id,id";
  const toList = "tenant_id,project_id,list_id -> product_list.tenant_id,project_id,id";
  const toProduct = "tenant_id,project_id,product_id -> product.tenant_id,project_id,id";
  const toOutlet = "tenant_id,project_id,outlet_id -> outlet.tenant_id,project_id,id";
  for (const table of [product, productAttribute, productList]) {
    expect(references(table)).toEqual([toProject]);
  }
  expect(references(productListItem)).toEqual([toList, toProduct]);
  expect(references(productListRule)).toEqual([toList, toOutlet, toProduct]);
  expect(references(outletAssortment)).toEqual([toList, toOutlet, toProduct]);
  expect(references(configDraft)).toEqual(["saved_by -> user.id", toProject]);
});

test("slice 3 tables reference rows of their own project", () => {
  const toOutlet = "tenant_id,project_id,outlet_id -> outlet.tenant_id,project_id,id";
  expect(references(cancelReason)).toEqual(["tenant_id,project_id -> project.tenant_id,id"]);
  expect(references(visitPlanRule)).toEqual([toOutlet, "user_id -> user.id"]);
  expect(references(visitPlan)).toEqual([
    toOutlet,
    "tenant_id,project_id,rule_id -> visit_plan_rule.tenant_id,project_id,id",
    "user_id -> user.id",
  ]);
  // The outlet as sent, without a key: an unknown outlet is a reason of refusal too (ADR-0040 п. 9).
  expect(references(visitRejection)).toEqual([
    "tenant_id,project_id -> project.tenant_id,id",
    "user_id -> user.id",
  ]);
});

test("slice 4 tables reference rows of their own project", () => {
  // Supervisor: a member of the same project with the supervisor role (ADR-0050 п. 2).
  expect(references(projectMembership)).toEqual([
    "project_id,supervisor_id,supervisor_role -> project_membership.project_id,user_id,role",
    "tenant_id,project_id -> project.tenant_id,id",
    "user_id -> user.id",
  ]);
  // Assignee: a member of the project; author: an account (a Platform admin is not a member).
  expect(references(visitTask)).toEqual([
    "author_id -> user.id",
    "project_id,assignee_id -> project_membership.project_id,user_id",
    "tenant_id,project_id -> project.tenant_id,id",
    "tenant_id,project_id,done_visit_id,done_visit_local_date -> visit.tenant_id,project_id,id,local_date",
    "tenant_id,project_id,outlet_id -> outlet.tenant_id,project_id,id",
  ]);
  expect(references(userSyncState)).toEqual([
    "tenant_id,project_id -> project.tenant_id,id",
    "user_id -> user.id",
  ]);
});

test("an export belongs to its project, its author and its report (ADR-0076)", () => {
  expect(references(reportExport)).toEqual([
    "created_by -> user.id",
    "report_id -> report.id",
    "tenant_id,project_id -> project.tenant_id,id",
  ]);
});

test("an access log row names its Platform admin, not the client's rows it describes (ADR-0085)", () => {
  expect(references(platformAccessLog)).toEqual(["user_id -> user.id"]);
});

// Messenger (ADR-0101 п. 2, 5, 6): people are accounts; members, messages and attachments refer to a
// chat of their own project, an attachment to a message of its own chat. The reply key is in the
// hand-written migration (ON DELETE SET NULL of one column).
test("messenger tables reference accounts and a chat of their own project", () => {
  expect(references(chat)).toEqual([
    "created_by -> user.id",
    "direct_user_a -> user.id",
    "direct_user_b -> user.id",
    "team_supervisor_id -> user.id",
    "tenant_id,project_id -> project.tenant_id,id",
  ]);
  expect(references(chatMember)).toEqual([
    "tenant_id,project_id,chat_id -> chat.tenant_id,project_id,id",
    "user_id -> user.id",
  ]);
  expect(references(chatMessage)).toEqual([
    "author_id -> user.id",
    "tenant_id,project_id,chat_id -> chat.tenant_id,project_id,id",
  ]);
  expect(references(chatAttachment)).toEqual([
    "created_by -> user.id",
    "tenant_id,project_id,chat_id -> chat.tenant_id,project_id,id",
    "tenant_id,project_id,chat_id,message_id -> chat_message.tenant_id,project_id,chat_id,id",
  ]);
});

// ADR-0124 п. 8: a point belongs to an account (not the membership) and to its project; the visit
// has no key — the start point may come before the visit.
test("location log points reference the account and the project", () => {
  expect(references(locationPoint)).toEqual([
    "tenant_id,project_id -> project.tenant_id,id",
    "user_id -> user.id",
  ]);
});

// Orders (ADR-0128): every directory row and every order row refers to rows of its own project; the
// staff member of an order is an account; the visit has no key (it may come later, O-7); the
// parent of a group is in the hand-written migration (ON DELETE SET NULL of one column).
test("order tables reference rows of their own project", () => {
  const toProject = "tenant_id,project_id -> project.tenant_id,id";
  const to = (column: string, table: string) =>
    `tenant_id,project_id,${column} -> ${table}.tenant_id,project_id,id`;
  for (const table of [productGroup, priceList, warehouse, counterparty, promo]) {
    expect(references(table)).toEqual([toProject]);
  }
  expect(references(productGroupMember)).toEqual([
    to("group_id", "product_group"),
    to("product_id", "product"),
  ]);
  expect(references(productPrice)).toEqual([
    to("price_list_id", "price_list"),
    to("product_id", "product"),
  ]);
  expect(references(stock)).toEqual([to("product_id", "product"), to("warehouse_id", "warehouse")]);
  expect(references(contract)).toEqual([
    to("counterparty_id", "counterparty"),
    to("outlet_id", "outlet"),
    to("price_list_id", "price_list"),
    to("warehouse_id", "warehouse"),
  ]);
  expect(references(contractPriceRule)).toEqual([
    to("contract_id", "contract"),
    to("group_id", "product_group"),
    to("price_list_id", "price_list"),
    to("product_id", "product"),
  ]);
  expect(references(promoOutlet)).toEqual([to("outlet_id", "outlet"), to("promo_id", "promo")]);
  expect(references(outletClosedDay)).toEqual([to("outlet_id", "outlet")]);
  expect(references(salesOrder)).toEqual([
    to("outlet_id", "outlet"),
    "tenant_id,project_id,outlet_id,contract_id -> contract.tenant_id,project_id,outlet_id,id",
    to("price_list_id", "price_list"),
    to("promo_id", "promo"),
    to("warehouse_id", "warehouse"),
    "user_id -> user.id",
  ]);
  expect(references(salesOrderLine)).toEqual([
    to("order_id", "sales_order"),
    to("price_list_id", "price_list"),
    to("product_id", "product"),
  ]);
  expect(references(salesOrderFinalLine)).toEqual([
    to("order_id", "sales_order"),
    to("product_id", "product"),
  ]);
});

// API key of a project (ADR-0133 п. 1): belongs to its project, issued by an account.
test("project_api_key refers to its project and to the account that issued it", () => {
  expect(references(projectApiKey)).toEqual([
    "created_by -> user.id",
    "tenant_id,project_id -> project.tenant_id,id",
  ]);
});
