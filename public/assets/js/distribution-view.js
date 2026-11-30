// Read-only display math for fund distribution. Transfer confirmation is a separate status.
export function bankAllocationBreakdown(accounts, distributions, budget) {
  const byAccount=new Map();
  for(const item of distributions){if(!byAccount.has(item.account_id))byAccount.set(item.account_id,[]);byAccount.get(item.account_id).push(item);}
  const rows = accounts.map(account => {
    const entries = byAccount.get(account.id)||[];
    const total = entries.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const transferred = entries.filter(item => item.transferred_on).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    return { id: account.id, name: account.name, total, transferred, pending: total - transferred, entries };
  }).filter(row => row.total > 0).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "id"));
  const allocated = rows.reduce((sum, row) => sum + row.total, 0);
  return {
    rows: rows.map(row => ({ ...row, percentage: allocated > 0 ? row.total / allocated * 100 : 0, transferPercentage: row.total > 0 ? row.transferred / row.total * 100 : 0 })),
    allocated,
    budget,
    unallocated: Math.max(0, budget - allocated),
    allocationPercentage: budget > 0 ? allocated / budget * 100 : 0
  };
}

export function bankDonutSegments(rows) {
  const colors = ["#173b70", "#3879b5", "#60a5cb", "#147d88", "#6682b7", "#a28cc5", "#d99a6d", "#8297ad"];
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  let offset = 0;
  return rows.map((row, index) => {
    const start = offset;
    const fraction = total ? row.total / total : 0;
    offset += fraction;
    return { ...row, color: colors[index % colors.length], fraction, start };
  });
}
