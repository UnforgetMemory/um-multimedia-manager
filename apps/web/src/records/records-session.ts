/**
 * Session-scoped records view store (ADR-094).
 *
 * RecordsView is mounted with `v-if`, so component-local refs used to reset the
 * store, filters, page, search and open detail on every records → movies → records
 * trip. This store deliberately lives for the SPA session; only the view's DOM and
 * global `/` listener mount/unmount. A long-lived effect scope keeps the query
 * watchers alive while the view is away.
 *
 * Shape note: the template reads `state.*` / `records.*` (reactive properties), not
 * destructured refs — `<script setup>` only auto-unwraps bindings the compiler can
 * prove are refs, and destructured refs silently stay refs inside templates.
 */
import { effectScope, reactive, toRef } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import type { ListRecordsQuery, ListRecordsResponse, StoreSummary } from '@umm/contracts/api';
import { api } from '../api';
import { describeError } from '../error-text';
import { useI18n } from '../i18n';
import { createRecordsData } from '../records-view';
import { useRecordsQuery, type RecordsQuery } from '../use-records-query';

export interface RecordsSessionDeps {
  fetchStores: () => Promise<{ stores: StoreSummary[] }>;
  fetchRecords: (query: ListRecordsQuery) => Promise<ListRecordsResponse>;
  describe: (error: unknown) => string;
}

/** A records query whose refs/computeds are read as plain values (reactive proxy). */
type RecordsQueryView = {
  [K in keyof RecordsQuery]: RecordsQuery[K] extends Ref<infer V>
    ? V
    : RecordsQuery[K] extends ComputedRef<infer V>
      ? V
      : RecordsQuery[K];
};

type RecordEntry = ListRecordsResponse['entries'][number];

function defaultDeps(): RecordsSessionDeps {
  const { t } = useI18n();
  return {
    fetchStores: () => api.fetchStores(),
    fetchRecords: (query) => api.fetchRecords(query),
    describe: (error) => describeError(error, t),
  };
}

export function createRecordsSession(deps: RecordsSessionDeps) {
  const state = reactive({
    stores: [] as StoreSummary[],
    activeStore: '',
    error: '',
    selected: null as RecordEntry | null,
    exporting: false,
  });

  const query = useRecordsQuery({
    activeStore: toRef(state, 'activeStore'),
    stores: toRef(state, 'stores'),
    error: toRef(state, 'error'),
    fetchRecords: deps.fetchRecords,
    describe: deps.describe,
  });

  const { loadRecordsData } = createRecordsData({
    stores: toRef(state, 'stores'),
    activeStore: toRef(state, 'activeStore'),
    fetchStores: deps.fetchStores,
    refreshRecords: query.refresh,
    clearError: () => {
      state.error = '';
    },
    onFailure: (failure) => {
      state.error = deps.describe(failure);
    },
  });

  return {
    state,
    records: reactive(query) as unknown as RecordsQueryView,
    loadRecordsData,
  };
}

export type RecordsSession = ReturnType<typeof createRecordsSession>;

let singleton: { scope: ReturnType<typeof effectScope>; session: RecordsSession } | null = null;

/** One session per SPA. Calling it again returns the same store, not fresh state. */
export function useRecordsSession(deps?: RecordsSessionDeps): RecordsSession {
  if (!singleton) {
    const scope = effectScope();
    const session = scope.run(() => createRecordsSession(deps ?? defaultDeps()))!;
    singleton = { scope, session };
  }
  return singleton.session;
}

/** Tests only: stop the long-lived scope and drop the singleton. */
export function resetRecordsSessionForTests(): void {
  singleton?.scope.stop();
  singleton = null;
}
