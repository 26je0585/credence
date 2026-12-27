// In-memory stand-in for the few Drizzle calls used by the login routes.
import { getTableName } from "drizzle-orm";

export const state = { accounts: {}, limits: new Map(), sessions: [], failWith: null };

const param = (condition) =>
  condition.queryChunks.find((chunk) => chunk?.constructor?.name === "Param").value;

function check() {
  if (state.failWith) throw state.failWith;
}

export const db = {
  select: () => ({
    from: (table) => ({
      where: (condition) => ({
        limit: async () => {
          check();
          const name = getTableName(table);
          const key = param(condition);
          const row = name === "auth_rate_limits"
            ? state.limits.get(key)
            : state.accounts[name]?.[key];
          return row ? [{ ...row }] : [];
        },
      }),
    }),
  }),
  insert: (table) => ({
    values: (values) => {
      check();
      if (getTableName(table) !== "auth_rate_limits") {
        state.sessions.push(values);
        return { onConflictDoUpdate: async () => {}, then: (done) => done() };
      }
      return {
        onConflictDoUpdate: () => ({
          returning: async () => {
            const row = state.limits.get(values.key);
            if (row) row.attempts += 1;
            else state.limits.set(values.key, { ...values });
            return [{ ...state.limits.get(values.key) }];
          },
        }),
      };
    },
  }),
  delete: () => ({
    where: async (condition) => {
      state.limits.delete(param(condition));
    },
  }),
};
