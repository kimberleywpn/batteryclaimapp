import assert from "node:assert/strict";
import test from "node:test";
import { groupClaimsByCompanyBranch } from "./claimGrouping.js";

test("groups matching company and branch across the full list, oldest claim first", () => {
  const claims = [
    { id: "new", customer: "BERMAZ", branchName: "PRIMA", claimDate: "2026-12-19", serial: "B" },
    { id: "other", customer: "BERMAZ", branchName: "RHINO", claimDate: "2026-12-12", serial: "C" },
    { id: "old", customer: " Bermaz ", branchName: "prima", claimDate: "2026-12-01", serial: "A" },
  ];
  const groups = groupClaimsByCompanyBranch(claims);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.find((group) => group.branch.toUpperCase() === "PRIMA").claims.map((claim) => claim.id), ["old", "new"]);
});

test("orders groups and their cases consistently, including undated claims", () => {
  const cases = [
    { customer: "Alpha", claimDate: "2026-02-01" },
    { customer: "Beta", claimDate: "2026-01-01" },
    { customer: "Beta", claimDate: "2026-03-01" },
    { customer: "Beta" },
  ];
  const groups = sort => groupClaimsByCompanyBranch(cases, sort);
  assert.deepEqual(groups("desc")[0].claims, [cases[2], cases[1], cases[3]]);
  assert.deepEqual(groups("asc")[0].claims, [cases[1], cases[2], cases[3]]);
  for (const sort of ["az", "fewest"]) assert.equal(groups(sort)[0].company, "Alpha");
  for (const sort of ["za", "most"]) assert.equal(groups(sort)[0].company, "Beta");
  assert.equal(groups("most")[0].branch, "");
});
