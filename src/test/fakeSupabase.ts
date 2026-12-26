/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Minimal fake Supabase client for tests: chainable query builder over
 * in-memory tables, RPC recording, and a scriptable auth stub.
 * No network, no credentials.
 */

export interface FakeSupabaseOptions {
  tables: Record<string, any[]>;
  authUserId?: string;
  /** When set, getSession() reports an existing signed-in session for this user id. */
  initialAuthUserId?: string;
  validPassword?: string;
  rpcErrors?: Record<string, string>;
  /** Optional per-table SELECT error messages (for load-failure tests). */
  tableErrors?: Record<string, string>;
  /** Optional RPC result handler; when absent, RPCs return { data: null }. */
  rpcHandlers?: Record<string, (args: any) => any>;
}

export function makeFakeSupabase(options: FakeSupabaseOptions) {
  const tables: Record<string, any[]> = JSON.parse(JSON.stringify(options.tables));
  const calls: any[] = [];
  const authCalls: any[] = [];

  class Builder implements PromiseLike<any> {
    op = 'select';
    filters: Array<[string, any]> = [];
    singleMode = false;
    updateObj: any = null;

    constructor(private readonly table: string) {}

    select() { return this; }
    eq(column: string, value: any) { this.filters.push([column, value]); return this; }
    order(column: string) {
      calls.push({ table: this.table, orderBy: column });
      return this;
    }
    update(obj: any) { this.op = 'update'; this.updateObj = obj; return this; }
    single() { this.singleMode = true; return this; }

    private execute(): any {
      const tableError = options.tableErrors?.[this.table];
      if (tableError) return { data: null, error: { message: tableError } };
      let rows = [...(tables[this.table] ?? [])];
      for (const [column, value] of this.filters) {
        rows = rows.filter((r) => r[column] === value);
      }
      if (this.op === 'update') {
        for (const row of rows) Object.assign(row, this.updateObj);
        return { data: rows, error: null };
      }
      if (this.singleMode) {
        return rows.length > 0
          ? { data: rows[0], error: null }
          : { data: null, error: { message: 'Row not found' } };
      }
      return { data: rows, error: null };
    }

    then(onFulfilled?: any, onRejected?: any) {
      return Promise.resolve().then(() => this.execute()).then(onFulfilled, onRejected);
    }
  }

  const client: any = {
    from(table: string) {
      calls.push({ table });
      return new Builder(table);
    },
    rpc: async (name: string, args: any) => {
      calls.push({ rpc: name, args });
      const message = options.rpcErrors?.[name];
      if (message) return { data: null, error: { message } };
      const result = options.rpcHandlers?.[name] ? options.rpcHandlers[name](args) : null;
      if (result && typeof result === 'object' && 'data' in result && 'error' in result) return result;
      return { data: result, error: null };
    },
    auth: {
      getSession: async () => ({
        data: {
          session: options.initialAuthUserId
            ? { user: { id: options.initialAuthUserId }, access_token: 'fake' }
            : null,
        },
        error: null,
      }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() { /* noop */ } } } }),
      signInWithPassword: async ({ email, password }: any) => {
        authCalls.push({ method: 'signInWithPassword', email, password });
        if (password === options.validPassword) {
          return {
            data: { user: { id: options.authUserId }, session: { access_token: 'fake' } },
            error: null,
          };
        }
        return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
      },
      signOut: async () => {
        authCalls.push({ method: 'signOut' });
        return { error: null };
      },
    },
  };

  return { client, calls, authCalls, tables };
}
