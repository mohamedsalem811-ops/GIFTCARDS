import type { Q } from './db.js';

/** Positive is debit, negative is credit. Zero lines are dropped. */
export interface Line {
  account: string;
  ccy: 'LYD' | 'USD';
  minor: bigint;
}

export const acc = {
  ezone: 'asset:ezone',
  stock: 'asset:stock',
  supplier: (code: string) => `asset:supplier:${code}`,
  orders: 'liability:orders',
  refunds: 'liability:refunds',
  balance: (customerId: string) => `liability:balance:${customerId}`,
  sales: 'revenue:sales',
  fees: 'expense:gateway',
  cost: 'expense:cards',
  fx: 'fx:position',
};

/** Records an event once. Returns false when the same event was already recorded. */
export async function post(q: Q, eventKey: string, lines: Line[]): Promise<boolean> {
  const tx = await q.one<{ id: string }>('INSERT INTO ledger_tx(event_key) VALUES($1) ON CONFLICT DO NOTHING RETURNING id', [eventKey]);
  if (!tx) return false;
  // A fixed order, so that two transactions creating accounts cannot deadlock.
  const sorted = lines.filter(l => l.minor !== 0n).sort((a, b) => (a.account + a.ccy < b.account + b.ccy ? -1 : 1));
  for (const l of sorted) {
    await q.query('INSERT INTO ledger_accounts(code, ccy) VALUES($1,$2) ON CONFLICT DO NOTHING', [l.account, l.ccy]);
    await q.query(
      'INSERT INTO ledger_entries(tx_id, account_id, minor) SELECT $1, id, $4 FROM ledger_accounts WHERE code=$2 AND ccy=$3',
      [tx.id, l.account, l.ccy, l.minor],
    );
  }
  return true;
}

export async function balanceOf(q: Q, account: string, ccy: 'LYD' | 'USD' = 'LYD'): Promise<bigint> {
  const r = await q.one<{ s: string }>(
    'SELECT coalesce(sum(e.minor),0)::text s FROM ledger_entries e JOIN ledger_accounts a ON a.id=e.account_id WHERE a.code=$1 AND a.ccy=$2',
    [account, ccy],
  );
  return BigInt(r!.s);
}
