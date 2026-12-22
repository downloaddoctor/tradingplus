// Test lab flag (?demo=true). A leaf so chart/ and sync/ can read it without depending on dev/.
export const LAB =
  typeof window !== 'undefined' && /[?&]demo=true(?:&|$)/.test(window.location.search)
