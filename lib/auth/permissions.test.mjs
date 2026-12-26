import assert from "node:assert/strict";
import { test } from "node:test";
import { canTestEquipment, hasPermission, normalizeMembershipRole } from "./permissions.ts";

test("members cannot view community analytics", () => {
  assert.equal(hasPermission("member", "view_analytics"), false);
  assert.equal(hasPermission("moderator", "view_analytics"), false);
  assert.equal(hasPermission("admin", "view_analytics"), true);
});

test("moderators can issue community actions without account administration access", () => {
  assert.equal(hasPermission("moderator", "review_reports"), true);
  assert.equal(hasPermission("moderator", "moderate_community_members"), true);
  assert.equal(hasPermission("moderator", "manage_users"), false);
  assert.equal(hasPermission("moderator", "manage_memberships"), false);
  assert.equal(hasPermission("moderator", "assign_roles"), false);
  assert.equal(hasPermission("moderator", "view_analytics"), false);
});

test("moderators can view the roadmap without managing it", () => {
  assert.equal(hasPermission("moderator", "view_roadmap"), true);
  assert.equal(hasPermission("moderator", "manage_users"), false);
  assert.equal(hasPermission("admin", "view_roadmap"), true);
  assert.equal(hasPermission("developer", "view_roadmap"), true);
  assert.equal(hasPermission("member", "view_roadmap"), false);
});

test("unknown membership values do not grant admin permissions", () => {
  const role = normalizeMembershipRole("unexpected");

  assert.equal(role, "member");
  assert.equal(hasPermission(role, "view_analytics"), false);
  assert.equal(normalizeMembershipRole("unexpected"), "member");
});

test("developers have administrative permissions without losing developer identity", () => {
  const role = normalizeMembershipRole("developer");

  assert.equal(role, "developer");
  assert.equal(hasPermission(role, "manage_users"), true);
  assert.equal(hasPermission(role, "view_analytics"), true);
});

test("legacy owner values retain Developer access until the role migration runs", () => {
  const role = normalizeMembershipRole("owner");

  assert.equal(role, "developer");
  assert.equal(hasPermission(role, "manage_users"), true);
});

test("only developers and moderators test new equipment in Connect", () => {
  for (const role of ["developer", "owner", "moderator"]) assert.equal(canTestEquipment(role), true, role);
  for (const role of ["admin", "sponsor", "member", null, undefined]) assert.equal(canTestEquipment(role), false, String(role));
});
