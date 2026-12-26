import "server-only";
import { TeamView } from "@lms/shared";
import { cache } from "react";
import { get } from "./api";
import { TEAM } from "./cookies";

export const TEAM_LOGIN = { login: TEAM, page: "/topsolves/login" };
/** Asked once for each page, also when the frame and the page both need it. */
export const team = cache(() => get(TeamView, "/topsolves/service", TEAM_LOGIN));
