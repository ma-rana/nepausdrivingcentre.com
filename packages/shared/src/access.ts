// Roles, permissions and portals. The API checks every one: hiding a button protects nothing.

export type SchoolRole = "STUDENT" | "INSTRUCTOR" | "OWNER"; // later: OFFICE (bookings, no money or prices)

/** OWN = their own record, ASSIGNED = their students or the lessons they taught, ALL = the school. */
export type Scope = "NONE" | "OWN" | "ASSIGNED" | "ALL";

export const PERMISSIONS = {
  "students.view": { STUDENT: "OWN", INSTRUCTOR: "ASSIGNED", OWNER: "ALL" },
  "students.manage": { STUDENT: "NONE", INSTRUCTOR: "NONE", OWNER: "ALL" }, // add, approve, assign
  "addresses.change": { STUDENT: "OWN", INSTRUCTOR: "NONE", OWNER: "ALL" },
  "instructors.view": { STUDENT: "NONE", INSTRUCTOR: "OWN", OWNER: "ALL" },
  "instructors.manage": { STUDENT: "NONE", INSTRUCTOR: "NONE", OWNER: "ALL" }, // and their cars
  "branches.manage": { STUDENT: "NONE", INSTRUCTOR: "NONE", OWNER: "ALL" },
  "licence.check": { STUDENT: "NONE", INSTRUCTOR: "ASSIGNED", OWNER: "ALL" },
  "bookings.view": { STUDENT: "OWN", INSTRUCTOR: "ASSIGNED", OWNER: "ALL" },
  "lessons.finish": { STUDENT: "NONE", INSTRUCTOR: "ASSIGNED", OWNER: "ALL" }, // completed, no-show
  "products.view": { STUDENT: "OWN", INSTRUCTOR: "NONE", OWNER: "ALL" },
  "credits.view": { STUDENT: "OWN", INSTRUCTOR: "NONE", OWNER: "ALL" },
  "bookings.change": { STUDENT: "OWN", INSTRUCTOR: "ASSIGNED", OWNER: "ALL" }, // instructor needs a reason
  "bookings.approve": { STUDENT: "NONE", INSTRUCTOR: "NONE", OWNER: "ALL" },
  "policy.override": { STUDENT: "NONE", INSTRUCTOR: "NONE", OWNER: "ALL" },
  "availability.set": { STUDENT: "NONE", INSTRUCTOR: "OWN", OWNER: "ALL" },
  "progress.write": { STUDENT: "NONE", INSTRUCTOR: "ASSIGNED", OWNER: "ALL" },
  "cards.view": { STUDENT: "OWN", INSTRUCTOR: "OWN", OWNER: "ALL" }, // their own state; students only what is published
  "cards.manage": { STUDENT: "NONE", INSTRUCTOR: "NONE", OWNER: "ALL" },
  "cards.check": { STUDENT: "NONE", INSTRUCTOR: "OWN", OWNER: "NONE" }, // a licensed instructor of that state, nobody else
  "cards.read": { STUDENT: "OWN", INSTRUCTOR: "NONE", OWNER: "NONE" },
  "quiz.answer": { STUDENT: "OWN", INSTRUCTOR: "NONE", OWNER: "NONE" },
  "packages.buy": { STUDENT: "OWN", INSTRUCTOR: "NONE", OWNER: "NONE" },
  "payments.record": { STUDENT: "NONE", INSTRUCTOR: "NONE", OWNER: "ALL" }, // cash, bank transfer
  "credits.adjust": { STUDENT: "NONE", INSTRUCTOR: "NONE", OWNER: "ALL" }, // reason required
  "revenue.view": { STUDENT: "NONE", INSTRUCTOR: "NONE", OWNER: "ALL" },
  "audit.view": { STUDENT: "NONE", INSTRUCTOR: "NONE", OWNER: "ALL" },
  "settings.change": { STUDENT: "NONE", INSTRUCTOR: "NONE", OWNER: "ALL" }, // prices and policies
} as const satisfies Record<string, Record<SchoolRole, Scope>>;

export type Permission = keyof typeof PERMISSIONS;

export function scopeFor(role: SchoolRole, permission: Permission): Scope {
  return PERMISSIONS[permission][role];
}

/** Each portal has its own login. An account for one can never open another. */
export type Audience = "SCHOOL_APP" | "OWNER_PORTAL" | "ADMIN_PORTAL";

/** Names no school may take as its Top Solves subdomain. */
export const RESERVED_SUBDOMAINS: ReadonlySet<string> = new Set([
  "www", "admin", "api", "portal", "mail", "status",
  "monitor", "security", "audits",
  "driving", "cleaning", "restaurants", "hotels",
]);

/** The first values of a plan. After that the database counts, so a price can change for new schools only. */
export const PLANS = {
  SOLO: { name: "Solo", monthlyCents: 3900, maxInstructors: 1, maxActiveStudents: 30, maxBranches: 1 },
  SCHOOL: { name: "School", monthlyCents: 6900, maxInstructors: 5, maxActiveStudents: 150, maxBranches: 3 },
  LARGE: { name: "Large", monthlyCents: 11900, maxInstructors: 20, maxActiveStudents: 600, maxBranches: 10 },
} as const;
