const normalize = (value) => String(value || "").trim().replace(/\s+/g, " ").toLocaleUpperCase();
const compareText = (a, b) => String(a || "").localeCompare(String(b || ""), undefined, { sensitivity: "base" });

export function groupKeyForClaim(claim) {
  return `${company(claim)}\u0000${normalize(claim.branchName)}`;
}

export const claimSortOptions = [
  { value: "desc", label: "Newest First" },
  { value: "asc", label: "Oldest First" },
  { value: "az", label: "Company A–Z" },
  { value: "za", label: "Company Z–A" },
];
export const groupSortOptions = [
  ...claimSortOptions,
  { value: "most", label: "Most Cases First" },
  { value: "fewest", label: "Fewest Cases First" },
];

const company = c => normalize(c.customer) || normalize(c.dealerName);
const byName = (a, b) => compareText(company(a), company(b)) ||
  compareText(normalize(a.branchName), normalize(b.branchName));

export function sortClaims(claims, sort) {
  return [...claims].sort((a, b) => {
    if (sort === "az" || sort === "za") {
      const name = byName(a, b);
      if (name) return sort === "az" ? name : -name;
    }
    if (!!a.claimDate !== !!b.claimDate) return a.claimDate ? -1 : 1;
    const date = compareText(a.claimDate, b.claimDate);
    return (sort === "asc" ? date : -date) || compareText(a.serial, b.serial);
  });
}

export function groupClaimsByCompanyBranch(claims, sort = "asc") {
  const groups = new Map();
  for (const claim of sortClaims(claims, sort)) {
    const key = groupKeyForClaim(claim);
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        company: claim.customer?.trim() || claim.dealerName?.trim() || "Customer Not Recorded",
        branch: claim.branchName?.trim() || "",
        claims: [],
      });
    }
    groups.get(key).claims.push(claim);
  }
  const result = [...groups.values()];
  if (sort === "most" || sort === "fewest") {
    result.sort((a, b) => (a.claims.length - b.claims.length) * (sort === "most" ? -1 : 1) ||
      byName(a.claims[0], b.claims[0]));
  }
  return result;
}
