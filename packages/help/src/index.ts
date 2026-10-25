// @sfa/help: the articles of the admin help (`docs/help/`, ADR-0084) for the admin and the API
// (the assistant, ADR-0122 п. 4). No dependencies: the admin keeps its texts and session, the API
// reads the files.
export {
  ASSISTANT_ID,
  articleForRoute,
  COMMON_ARTICLE_IDS,
  FAQ_ID,
  frontmatterOf,
  HELP_ROLES,
  HELP_SECTION_DIRS,
  type HelpArticle,
  type HelpMembership,
  type HelpRole,
  type HelpSectionDir,
  helpRoles,
  linkedArticle,
  parseArticle,
  visibleArticles,
} from "./article.ts";
export { NOT_SCREENS, ROUTE_ROLES, screenPath } from "./routes.ts";
